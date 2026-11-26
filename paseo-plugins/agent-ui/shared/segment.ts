export type Segment =
  | { kind: "text"; text: string }
  | { kind: "block"; ordinal: number; raw: string; body: string; closed: boolean };

export function segmentAnswer(text: string): Segment[] {
  const segments: Segment[] = [];
  let fence: { marker: string; open: number; content: number; a2ui: boolean } | undefined;
  let offset = 0;
  let proseStart = 0;
  let ordinal = 0;
  for (const line of text.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
    const end = offset + line.length;
    const match = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)/.exec(line);
    if (fence && match && match[1][0] === fence.marker[0] &&
        match[1].length >= fence.marker.length && !match[2].trim()) {
      if (fence.a2ui) {
        segments.push({ kind: "block", ordinal: ++ordinal, closed: true,
          raw: text.slice(fence.open, end), body: text.slice(fence.content, offset) });
        proseStart = end;
      }
      fence = undefined;
    } else if (!fence && match) {
      const a2ui = match[1][0] === "`" && match[2].trim() === "a2ui";
      fence = { marker: match[1], open: offset, content: end, a2ui };
      if (a2ui && offset > proseStart) segments.push({ kind: "text", text: text.slice(proseStart, offset) });
    }
    offset = end;
  }
  if (fence?.a2ui) {
    segments.push({ kind: "block", ordinal: ++ordinal, closed: false,
      raw: text.slice(fence.open), body: text.slice(fence.content) });
  } else if (proseStart < text.length) {
    segments.push({ kind: "text", text: text.slice(proseStart) });
  }
  return segments;
}

export type AnswerBlock = Extract<Segment, { kind: "block" }>;
