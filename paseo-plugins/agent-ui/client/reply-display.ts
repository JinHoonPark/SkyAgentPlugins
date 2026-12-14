import { answerArrow, answerSeparator, buttonPrefix, composeAnswer, readOtherAnswer, splitAnswerLines, unselected,
  type AnswerRow, type ReplyLayout, type SentReplyRow } from "../shared/answer.ts";

function readChoices(text: string, lengths: readonly number[]) {
  const choices: string[] = [];
  let offset = 0;
  for (const [index, length] of lengths.entries()) {
    const end = offset + length;
    if (end > text.length) return;
    choices.push(text.slice(offset, end));
    offset = end;
    if (index + 1 < lengths.length) {
      if (!text.startsWith(answerSeparator, offset)) return;
      offset += answerSeparator.length;
    }
  }
  return offset === text.length ? choices : undefined;
}

export function sentReplyRows(text: string, surfaceId: string, layout: ReplyLayout): SentReplyRow[] | undefined {
  // The send RPC trims the body. Restore only the whitespace recorded by the sender.
  if (!text || text.trim() !== text) return;
  const original = (layout.leading ?? "") + text + (layout.trailing ?? "");
  const lines = splitAnswerLines(original);
  if (lines.length !== layout.rows.length + Number(layout.button)) return;
  const rows: AnswerRow[] = [];
  for (const [index, shape] of layout.rows.entries()) {
    const line = lines[index];
    if (shape === null) {
      if (line.includes("\t")) return;
      rows.push({ heading: line });
      continue;
    }
    const [labelLength, lengths, hasOther] = shape;
    const other = hasOther ? readOtherAnswer(line) : undefined;
    if (hasOther && (!other?.text || other.surfaceId !== surfaceId || other.row !== index + 1)) return;
    const plain = other?.answer ?? line;
    if (plain.includes("\t") || !plain.startsWith(answerArrow, labelLength)) return;
    const value = plain.slice(labelLength + answerArrow.length);
    const answers = lengths.length ? readChoices(value, lengths) : value === (other ? "" : unselected) ? [] : undefined;
    if (!answers) return;
    rows.push({ label: plain.slice(0, labelLength), answers, ...(other ? { other: other.text } : {}) });
  }
  const buttonLine = layout.button ? lines.at(-1) : undefined;
  if (buttonLine !== undefined && (!buttonLine.startsWith(buttonPrefix) || buttonLine.includes("\t"))) return;
  const button = buttonLine?.slice(buttonPrefix.length);
  // A complete round trip checks the actual separators, including the one before Other.
  if (composeAnswer(rows, button, surfaceId) !== original) return;
  const display: SentReplyRow[] = rows.filter(row => !("heading" in row) || row.heading)
    .map(row => "other" in row && row.other ? { ...row, other: row.other.replace(/\t/g, " ") } : row);
  if (button) display.push({ button });
  return display.length ? display : undefined;
}
