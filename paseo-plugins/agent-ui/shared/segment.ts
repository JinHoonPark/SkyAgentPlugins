import { messageNames } from "./a2ui.ts";

export type Segment =
  | { kind: "text"; text: string }
  | { kind: "block"; format: BlockFormat; ordinal: number; raw: string; body: string; closed: boolean };

type BlockFormat = "json" | "express";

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

type OpenFence = { marker: string; open: number; content: number; language: "a2ui" | "a2ui-express" | "ui" | undefined };

// Express ignores these comments and whitespace between tokens. Scan only the
// first declaration so a syntax error later in the block is still repairable.
const expressTrivia = /(?:[ \t\r\n]+|(?:\/\/|#|--)[^\r\n]*|\/\*[\s\S]*?\*\/)*/y;
const expressString = /[rR]"""[\s\S]*?"""|"""(?:\\[\s\S]|[^\\])*?"""|[rR]"[^"\r\n]*"|"(?:\\[\s\S]|[^"\\\r\n])*"/y;
const namedSurfaceArgument = /(?:catalogId|sendDataModel|update|extensions)\b/y;
const expressStatementName = /(?:[\p{ID_Start}_][\p{ID_Continue}]*|\$[^\s=]+)/uy;
const closingDelimiter: Record<string, string> = { "(": ")", "[": "]", "{": "}" };

function skipExpressTrivia(body: string, offset: number) {
  expressTrivia.lastIndex = offset;
  expressTrivia.test(body);
  return expressTrivia.lastIndex;
}

function endsSurfaceDeclaration(body: string, after: number) {
  const next = skipExpressTrivia(body, after);
  if (next === body.length || body[next] === ";" || /[\r\n]/.test(body.slice(after, next))) return true;
  // Express statements may share a line. A following assignment or call is
  // recognizable even if its body is incomplete.
  expressStatementName.lastIndex = next;
  if (!expressStatementName.test(body)) return false;
  const following = body[skipExpressTrivia(body, expressStatementName.lastIndex)];
  return following === "=" || following === "(";
}

function startsWithExpressSurface(body: string) {
  let offset = /^[ \t\r\n]*/.exec(body)![0].length;
  if (!body.startsWith("surface", offset)) return false;
  offset = skipExpressTrivia(body, offset + "surface".length);
  if (body[offset] !== "(") return false;

  const delimiters = [")"];
  let expectsArgument = true;
  let hasSurfaceId = false;
  while ((offset = skipExpressTrivia(body, offset + 1)) < body.length) {
    expressString.lastIndex = offset;
    const quoted = expressString.test(body);
    const token = body[offset];
    if (expectsArgument && !hasSurfaceId && token !== ")") {
      if (quoted) hasSurfaceId = true;
      else {
        namedSurfaceArgument.lastIndex = offset;
        if (!namedSurfaceArgument.test(body) ||
            body[skipExpressTrivia(body, namedSurfaceArgument.lastIndex)] !== "=") return false;
      }
    }
    if (quoted) {
      offset = expressString.lastIndex - 1;
    } else if (closingDelimiter[token]) {
      delimiters.push(closingDelimiter[token]);
    } else if (token === delimiters.at(-1)) {
      delimiters.pop();
      if (!delimiters.length) return hasSurfaceId && endsSurfaceDeclaration(body, offset + 1);
    }
    expectsArgument = !quoted && token === "," && delimiters.length === 1;
  }
  return false;
}

function blockFormat({ language }: OpenFence, body: string): BlockFormat | undefined {
  if (language === "a2ui-express") return "express";
  if (language === "a2ui") return "json";
  if (language !== "ui") return;
  if (isA2uiBody(body)) return "json";
  if (startsWithExpressSurface(body)) return "express";
}

export function segmentAnswer(text: string): Segment[] {
  const segments: Segment[] = [];
  let fence: OpenFence | undefined;
  let offset = 0;
  let proseStart = 0;
  let ordinal = 0;
  const pushBlock = (open: OpenFence, end: number, body: string, closed: boolean, format: BlockFormat) => {
    if (open.open > proseStart) segments.push({ kind: "text", text: text.slice(proseStart, open.open) });
    segments.push({ kind: "block", format, ordinal: ++ordinal, closed, raw: text.slice(open.open, end), body });
    proseStart = end;
  };
  for (const line of text.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
    const end = offset + line.length;
    const match = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)/.exec(line);
    if (fence && match && match[1][0] === fence.marker[0] &&
        match[1].length >= fence.marker.length && !match[2].trim()) {
      const body = text.slice(fence.content, offset);
      const format = blockFormat(fence, body);
      if (format) pushBlock(fence, end, body, true, format);
      fence = undefined;
    } else if (!fence && match) {
      const info = match[2].trim();
      const language = match[1][0] === "`" && (info === "a2ui" || info === "a2ui-express" || info === "ui") ? info : undefined;
      fence = { marker: match[1], open: offset, content: end, language };
    }
    offset = end;
  }
  if (fence) {
    const body = text.slice(fence.content);
    const format = blockFormat(fence, body);
    if (format) pushBlock(fence, text.length, body, false, format);
  }
  if (proseStart < text.length) {
    segments.push({ kind: "text", text: text.slice(proseStart) });
  }
  return segments;
}

export type AnswerBlock = Extract<Segment, { kind: "block" }>;
