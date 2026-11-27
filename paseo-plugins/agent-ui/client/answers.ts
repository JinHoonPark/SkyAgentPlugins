import type { Json } from "../shared/a2ui.ts";
import { answerArrow, answerSeparator, buttonPrefix, unselected, type AnswerRow } from "../shared/answer.ts";
import { display } from "./functions.ts";
import { approvalOptions, approvalValue, inputValue, isInput, setApproval, setInput, setVerdict, verdictValues, type Edits, type InputNode } from "./input-state.ts";
import { walkTree, type SurfaceNode } from "../shared/surface-tree.ts";

function oneLine(text: string) {
  return text.replace(/\s+/g, " ").trim();
}

const yes = "예";
const no = "아니요";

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
      rows.push({ label, answers: answered ? [value ? yes : no] : [] });
    }
  }
  return { rows, total, selected, hasAnswer };
}

function uniqueOption<T extends { label: string }>(options: readonly T[], answer: string) {
  const matches = options.filter(option => option.label === answer);
  return matches.length === 1 ? matches[0] : undefined;
}

const skip = 1;
const take = 2;
const either = skip | take;
const maxChoicePathStates = 16_384;

type ChoiceLabel = { value: string; label: string };

function answerPaths(options: readonly ChoiceLabel[], answer: string, forced: ReadonlyMap<string, number>,
  budget: { remaining: number }) {
  function consume(offset: number, label: string) {
    const prefix = (offset < 0 ? "" : answerSeparator) + label;
    const start = Math.max(0, offset);
    return answer.startsWith(prefix, start) ? start + prefix.length : undefined;
  }

  const reachable = [new Set([-1])];
  for (const [index, { value, label }] of options.entries()) {
    const mode = forced.get(value) ?? either;
    const next = new Set<number>();
    budget.remaining -= reachable[index].size;
    if (budget.remaining < 0) return;
    for (const offset of reachable[index]) {
      if (mode & skip) next.add(offset);
      const end = mode & take ? consume(offset, label) : undefined;
      if (end !== undefined) next.add(end);
    }
    if (!next.size) return;
    reachable.push(next);
  }
  if (!reachable[options.length].has(answer.length)) return;

  let ends = new Set([answer.length]);
  const possible: number[] = [];
  for (let index = options.length - 1; index >= 0; index--) {
    const { value, label } = options[index];
    const mode = forced.get(value) ?? either;
    const starts = new Set<number>();
    let choices = 0;
    budget.remaining -= reachable[index].size;
    if (budget.remaining < 0) return;
    for (const offset of reachable[index]) {
      if ((mode & skip) && ends.has(offset)) {
        choices |= skip;
        starts.add(offset);
      }
      const end = mode & take ? consume(offset, label) : undefined;
      if (end !== undefined && ends.has(end)) {
        choices |= take;
        starts.add(offset);
      }
    }
    possible[index] = choices;
    ends = starts;
  }
  return possible;
}

function matchMultipleChoices(options: readonly ChoiceLabel[], answer: string) {
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const { value } of options) {
    if (seen.has(value)) shared.add(value);
    seen.add(value);
  }

  // A shared value is one decision even when its labels occur far apart.
  // Infer decisions from complete paths first, then explore only unresolved shared values.
  const pending = [new Map<string, number>()];
  const budget = { remaining: maxChoicePathStates };
  let result: Set<string> | undefined;
  search: while (pending.length) {
    const forced = pending.pop()!;
    for (;;) {
      const possible = answerPaths(options, answer, forced, budget);
      // An earlier match is provisional until all other paths have been ruled out.
      if (budget.remaining < 0) return;
      if (!possible) continue search;
      const previousSize = forced.size;
      for (const [index, { value }] of options.entries()) {
        const mode = possible[index];
        if (!shared.has(value) || mode === either) continue;
        const known = forced.get(value);
        if (known !== undefined && known !== mode) continue search;
        forced.set(value, mode);
      }
      if (forced.size !== previousSize) continue;

      const unresolved = [...shared].find(value => !forced.has(value));
      if (unresolved !== undefined) {
        pending.push(new Map(forced).set(unresolved, skip), forced.set(unresolved, take));
        continue search;
      }
      // With shared decisions fixed, each complete path describes a different selection.
      if (result || possible.includes(either)) return;
      result = new Set(options.filter((_, index) => possible[index] === take).map(({ value }) => value));
      continue search;
    }
  }
  return result;
}

function choiceValues(node: InputNode, data: Json, answer: string) {
  const { part, scope } = node;
  if (part.component !== "ChoicePicker") return;
  const options = part.options.map(({ label, value }) => {
    const visible = oneLine(display(label, data, scope));
    return { value, label: visible || oneLine(value), visible };
  });

  if (part.variant !== "multipleSelection") {
    const groups = new Map<string, { label: string; visible: string }[]>();
    for (const option of options) {
      const group = groups.get(option.value);
      if (group) group.push(option);
      else groups.set(option.value, [option]);
    }
    const matches = [...groups].filter(([, group]) => group.map(option => option.label).join(answerSeparator) === answer);
    return matches.length === 1 && matches[0][1].every(option => option.visible) ? [matches[0][0]] : undefined;
  }

  const result = matchMultipleChoices(options, answer);
  if (result && options.every(({ value, visible }) => visible || !result.has(value))) return [...result];
}

export function restoreAnswers(root: SurfaceNode, data: Json, edits: Edits, message: string): Edits {
  const { rows } = collectAnswers(root, data, edits);
  if (!rows.length) return edits;
  const lines = message.split(/\r?\n/);
  const last = lines.at(-1);
  const starts = [lines.length - rows.length];
  if (lines.length > rows.length && last?.startsWith(buttonPrefix) && [...walkTree(root)].some(node =>
    node.part.component === "Button" && last === buttonPrefix + buttonLabel(node, data))) {
    starts.push(starts[0] - 1);
  }
  // A draft can precede the serialized answer, separated by a blank line.
  let candidates = starts.filter(start => start === 0 || (start > 0 && lines[start - 1] === ""));
  if (candidates.length > 1) {
    const first = rows[0];
    candidates = candidates.filter(start => "heading" in first
      ? lines[start] === first.heading
      : lines[start].startsWith(first.label + answerArrow));
  }
  if (candidates.length !== 1) return edits;
  const [start] = candidates;

  const restored = new Map(edits);
  let index = 0;
  function readAnswer() {
    const row = rows[index];
    const line = lines[start + index++];
    if ("heading" in row) return;
    const prefix = row.label + answerArrow;
    if (!line.startsWith(prefix)) return;
    return line.slice(prefix.length);
  }

  for (const node of walkTree(root)) {
    const { part, scope } = node;
    if (part.component === "ApprovalCard") {
      const answer = readAnswer();
      const option = uniqueOption(approvalOptions, answer ?? "");
      if (option && !approvalValue(edits, node)) setApproval(restored, node, option.id);
    } else if (part.component === "VerdictList") {
      const heading = rows[index];
      const headingMatches = "heading" in heading && lines[start + index] === heading.heading;
      index++;
      const local = verdictValues(edits, node);
      const options = part.options.map(({ id, label }) => ({ id, label: oneLine(display(label, data, scope)) }));
      const decisions = part.items.map(({ id }) => {
        const answer = readAnswer();
        const option = answer === unselected ? null : answer ? uniqueOption(options, answer) : undefined;
        return { id, option };
      });
      if (headingMatches && decisions.every(({ option }) => option !== undefined)) {
        for (const { id, option } of decisions) {
          if (option && !local.has(id)) setVerdict(restored, node, id, option.id);
        }
      }
    } else if (isInput(node)) {
      const answer = readAnswer();
      const local = edits.get(node.key);
      if (answer === undefined || (local && local.version === node.questionVersion)) continue;
      if (part.component === "CheckBox") {
        if (answer === yes || answer === no) setInput(restored, node, answer === yes);
      } else {
        const values = answer === unselected ? [] : choiceValues(node, data, answer);
        if (values) setInput(restored, node, values);
      }
    }
  }
  return restored;
}

export function buttonLabel(node: SurfaceNode, data: Json) {
  return [...walkTree(node)].flatMap(({ part, scope }) => part.component === "Text" ?
    [oneLine(display(part.text, data, scope))] : []).filter(Boolean).join(" ");
}
