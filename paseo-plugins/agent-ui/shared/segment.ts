import { messageNames } from "./a2ui.ts";

export type Segment =
  | { kind: "text"; text: string }
  | { kind: "block"; ordinal: number; raw: string; body: string; closed: boolean };

const messageKey = new RegExp('"(?:' + messageNames.join("|") + ')"\\s*:');

/**
 * A ```ui fence is shared with other renderers (genui and similar). Claim it only when its body is
 * an A2UI message array: it opens with `[{` and names an A2UI message. Malformed JSON that still
 * names a message stays a block so the repair path can fix it; a parsed array must hold a message.
 */
export function isA2uiBody(body: string) {
  const trimmed = body.trim();
  if (!/^\[\s*\{/.test(trimmed) || !messageKey.test(trimmed)) return false;
  let value: unknown;
  try { value = JSON.parse(trimmed); } catch { return true; }
  return Array.isArray(value) && value.some(message => !!message && typeof message === "object" &&
    !Array.isArray(message) && messageNames.some(name => Object.hasOwn(message, name)));
}

type OpenFence = { marker: string; open: number; content: number; language: "a2ui" | "ui" | undefined };

export function segmentAnswer(text: string): Segment[] {
  const segments: Segment[] = [];
  let fence: OpenFence | undefined;
  let offset = 0;
  let proseStart = 0;
  let ordinal = 0;
  const claims = (open: OpenFence, body: string) =>
    open.language === "a2ui" || (open.language === "ui" && isA2uiBody(body));
  const pushBlock = (open: OpenFence, end: number, body: string, closed: boolean) => {
    if (open.open > proseStart) segments.push({ kind: "text", text: text.slice(proseStart, open.open) });
    segments.push({ kind: "block", ordinal: ++ordinal, closed, raw: text.slice(open.open, end), body });
    proseStart = end;
  };
  for (const line of text.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
    const end = offset + line.length;
    const match = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)/.exec(line);
    if (fence && match && match[1][0] === fence.marker[0] &&
        match[1].length >= fence.marker.length && !match[2].trim()) {
      const body = text.slice(fence.content, offset);
      if (claims(fence, body)) pushBlock(fence, end, body, true);
      fence = undefined;
    } else if (!fence && match) {
      const info = match[2].trim();
      const language = match[1][0] === "`" && (info === "a2ui" || info === "ui") ? info : undefined;
      fence = { marker: match[1], open: offset, content: end, language };
    }
    offset = end;
  }
  if (fence && claims(fence, text.slice(fence.content))) {
    pushBlock(fence, text.length, text.slice(fence.content), false);
  } else if (proseStart < text.length) {
    segments.push({ kind: "text", text: text.slice(proseStart) });
  }
  return segments;
}

export type AnswerBlock = Extract<Segment, { kind: "block" }>;
