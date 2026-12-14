import { z } from "zod";

export type AnswerRow = { label: string; answers: string[]; other?: string } | { heading: string };
export type SentReplyRow = AnswerRow | { button: string };

export const unselected = "(미선택)";
export const answerArrow = " → ";
export const answerSeparator = ", ";
export const buttonPrefix = "버튼" + answerArrow;
export const otherLabel = "기타";
// Authored labels serialized by the renderer contain no tabs.
const otherPrefix = `\t${otherLabel} `;
const otherContinuation = "\t\t";
const replyIdPrefix = "agent-ui.reply:";

const length = z.int().nonnegative();
const whitespace = z.string().regex(/^\s*$/);
export const replyLayoutSchema = z.strictObject({
  rows: z.array(z.union([z.null(), z.tuple([length, z.array(length), z.boolean()])])),
  button: z.boolean(),
  leading: whitespace.optional(),
  trailing: whitespace.optional(),
});
export type ReplyLayout = z.infer<typeof replyLayoutSchema>;
const replyIdData = z.tuple([z.string().min(1), replyLayoutSchema]);

export function replyLayout(rows: readonly AnswerRow[], button: string | undefined, text: string): ReplyLayout {
  const leading = text.match(/^\s+/)?.[0];
  const trailing = text.match(/\s+$/)?.[0];
  return { rows: rows.map(row => "heading" in row ? null : [row.label.length, row.answers.map(answer => answer.length), !!row.other]),
    button: !!button, ...(leading ? { leading } : {}), ...(trailing ? { trailing } : {}) };
}

export function replyMessageId(surfaceId: string, nonce: string, display: ReplyLayout) {
  return replyIdPrefix + nonce + ":" + encodeURIComponent(JSON.stringify([surfaceId, display]));
}

export function readReplyMessageId(id: string | undefined) {
  if (!id?.startsWith(replyIdPrefix)) return;
  const separator = id.indexOf(":", replyIdPrefix.length);
  if (separator <= replyIdPrefix.length) return;
  try {
    const result = replyIdData.safeParse(JSON.parse(decodeURIComponent(id.slice(separator + 1))));
    if (result.success) return { surfaceId: result.data[0], layout: result.data[1] };
  } catch { /* An invalid ID has no reply provenance. */ }
}

export function composeAnswer(rows: readonly AnswerRow[], button?: string, surfaceId = "") {
  const lines = rows.map((row, index) => {
    if ("heading" in row) return row.heading;
    const selected = row.answers.join(answerSeparator);
    const other = row.other ? otherPrefix + JSON.stringify([surfaceId, index + 1]) + "\t" + row.other.replace(/\n/g, "\n" + otherContinuation) : "";
    const answer = other ? selected + (row.answers.length ? answerSeparator : "") + other :
      row.answers.length ? selected : unselected;
    return row.label + answerArrow + answer;
  });
  if (button) lines.push(buttonPrefix + button);
  return lines.join("\n");
}

export function readOtherAnswer(line: string) {
  const start = line.indexOf(otherPrefix);
  if (start < 0) return;
  const suffix = line.slice(start + otherPrefix.length);
  const separator = suffix.indexOf("\t");
  try {
    const scope = JSON.parse(separator < 0 ? suffix.trimEnd() : suffix.slice(0, separator));
    if (!Array.isArray(scope) || scope.length !== 2) return;
    const [surfaceId, row] = scope;
    if (typeof surfaceId !== "string" || typeof row !== "number" || !Number.isSafeInteger(row) || row < 1) return;
    const answer = line.slice(0, start);
    return { surfaceId, row, answer: answer.endsWith(answerSeparator) ? answer.slice(0, -answerSeparator.length) : answer,
      text: separator < 0 ? "" : suffix.slice(separator + 1).trim() };
  } catch {
    return;
  }
}

// Indented continuation lines belong to the preceding scoped Other, not another answer row.
export function splitAnswerLines(text: string) {
  const lines: string[] = [];
  let continuing = false;
  for (const line of text.split(/\r?\n/)) {
    if (continuing && line.startsWith(otherContinuation)) {
      lines[lines.length - 1] += "\n" + line.slice(otherContinuation.length);
    } else {
      lines.push(line);
      continuing = !!readOtherAnswer(line);
    }
  }
  return lines;
}