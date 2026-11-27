export type AnswerRow = { label: string; answers: string[] } | { heading: string };

export const unselected = "(미선택)";
export const answerArrow = " → ";
export const answerSeparator = ", ";
export const buttonPrefix = "버튼" + answerArrow;

export function composeAnswer(rows: readonly AnswerRow[], button?: string) {
  const lines = rows.map(row => "heading" in row ? row.heading :
    row.label + answerArrow + (row.answers.length ? row.answers.join(answerSeparator) : unselected));
  if (button) lines.push(buttonPrefix + button);
  return lines.join("\n");
}
