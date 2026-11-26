export type AnswerRow = { label: string; answers: string[] } | { heading: string };

const unselected = "(미선택)";

export function composeAnswer(rows: readonly AnswerRow[], button?: string) {
  const lines = rows.map(row => "heading" in row ? row.heading :
    row.label + " → " + (row.answers.length ? row.answers.join(", ") : unselected));
  if (button) lines.push("버튼 → " + button);
  return lines.join("\n");
}
