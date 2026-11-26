import type { Json } from "../shared/a2ui.ts";
import type { AnswerRow } from "../shared/answer.ts";
import { display } from "./functions.ts";
import { approvalValue, inputValue, isInput, verdictValues, type Edits } from "./input-state.ts";
import { walkTree, type SurfaceNode } from "../shared/surface-tree.ts";

function oneLine(text: string) {
  return text.replace(/\s+/g, " ").trim();
}

export function collectAnswers(root: SurfaceNode, data: Json, edits: Edits) {
  const rows: AnswerRow[] = [];
  let total = 0;
  let selected = 0;
  let hasAnswer = false;
  for (const node of walkTree(root)) {
    if (node.part.component === "ApprovalCard") {
      const choice = approvalValue(edits, node);
      total++;
      if (choice) { selected++; hasAnswer = true; }
      rows.push({ label: oneLine(display(node.part.question, data, node.scope)), answers: choice ? [choice.label] : [] });
      continue;
    }
    if (node.part.component === "VerdictList") {
      const { part, scope } = node;
      const values = verdictValues(edits, node);
      const decisions = part.items.map(item => ({ item, choice: values.get(item.id) }));
      total++;
      if (decisions.every(({ choice }) => choice !== undefined)) selected++;
      hasAnswer ||= decisions.some(({ choice }) => choice !== undefined);
      rows.push({ heading: oneLine(display(part.question, data, scope)) });
      for (const { item, choice } of decisions) {
        rows.push({ label: oneLine(display(item.label, data, scope)),
          answers: choice ? [oneLine(display(choice.label, data, scope))] : [] });
      }
      continue;
    }
    if (!isInput(node)) continue;
    const { part, scope } = node;
    const { value, answered } = inputValue(node, data, edits);
    hasAnswer ||= answered;
    const label = oneLine(display(part.label, data, scope)) || (part.component === "ChoicePicker" ? "질문" : "확인란");
    if (part.component === "ChoicePicker" && Array.isArray(value)) {
      total++;
      if (answered) selected++;
      const answers = part.options.filter(option => value.includes(option.value))
        .map(option => oneLine(display(option.label, data, scope)) || oneLine(option.value));
      rows.push({ label, answers });
    } else {
      rows.push({ label, answers: answered ? [value ? "예" : "아니요"] : [] });
    }
  }
  return { rows, total, selected, hasAnswer };
}

export function buttonLabel(node: SurfaceNode, data: Json) {
  return [...walkTree(node)].flatMap(({ part, scope }) => part.component === "Text" ?
    [oneLine(display(part.text, data, scope))] : []).filter(Boolean).join(" ");
}
