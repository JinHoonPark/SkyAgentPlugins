import type { Json, VerdictList } from "../shared/a2ui.ts";
import { answerArrow, answerSeparator, buttonPrefix, readOtherAnswer, splitAnswerLines, unselected, type AnswerRow } from "../shared/answer.ts";
import { display } from "./functions.ts";
import { approvalOptions, approvalValue, inputValue, isInput, otherValue, setApproval, setInput, setVerdict, verdictValues, type Edits, type InputNode } from "./input-state.ts";
import { answerNodes, walkTree, type SurfaceNode } from "../shared/surface-tree.ts";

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
  for (const node of answerNodes(root)) {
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
      const answers = part.options.filter(option => answered && value.includes(option.value))
        .map(option => oneLine(display(option.label, data, scope)) || oneLine(option.value));
      const other = otherValue(edits, node)?.trim();
      rows.push(other ? { label, answers, other } : { label, answers });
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

function rowAnswer(row: AnswerRow, line: string) {
  if (!("label" in row)) return;
  const prefix = row.label + answerArrow;
  if (line.startsWith(prefix)) return line.slice(prefix.length);
}

function submittedChoices(node: InputNode, data: Json, edits: Edits, row: AnswerRow, answer: string) {
  if (answer === unselected) return [];
  const values = choiceValues(node, data, answer);
  if (values) return values;
  // A duplicate label can confirm an existing, version-matched selection.
  const edit = edits.get(node.key);
  if (edit && edit.version === node.questionVersion && Array.isArray(edit.value) &&
      "label" in row && row.answers.length && row.answers.join(answerSeparator) === answer) return edit.value;
}

function verdictOptions(part: VerdictList, data: Json, scope: SurfaceNode["scope"]) {
  return part.options.map(({ id, label }) => ({ id, label: oneLine(display(label, data, scope)) }));
}

function matchesPlainBlock(root: SurfaceNode, data: Json, edits: Edits, rows: readonly AnswerRow[], lines: string[], start: number) {
  let index = 0;
  function read() {
    const row = rows[index];
    return rowAnswer(row, lines[start + index++]);
  }
  for (const node of answerNodes(root)) {
    const { part, scope } = node;
    if (part.component === "ApprovalCard") {
      const answer = read();
      if (answer !== unselected && !uniqueOption(approvalOptions, answer ?? "")) return false;
    } else if (part.component === "VerdictList") {
      const heading = rows[index];
      if (!("heading" in heading) || lines[start + index++] !== heading.heading) return false;
      const options = verdictOptions(part, data, scope);
      if (!part.items.every(() => {
        const answer = read();
        return answer === unselected || (!!answer && !!uniqueOption(options, answer));
      })) return false;
    } else if (isInput(node)) {
      const row = rows[index];
      const answer = read();
      if (answer === undefined) return false;
      if (part.component === "CheckBox") {
        if (answer !== unselected && answer !== yes && answer !== no) return false;
      } else if (!submittedChoices(node, data, edits, row, answer)) return false;
    }
  }
  return true;
}

export function restoreAnswers(root: SurfaceNode, data: Json, edits: Edits, message: string, surfaceId = ""): Edits {
  const { rows } = collectAnswers(root, data, edits);
  if (!rows.length) return edits;
  const lines = splitAnswerLines(message);
  const otherAnswers = lines.map(readOtherAnswer);
  const startsBlock = (start: number) => start === 0 || (start > 0 && !lines[start - 1].trim());
  const matchesScope = (start: number) => otherAnswers.slice(start, start + rows.length).every((other, index) =>
    !other || (other.surfaceId === surfaceId && other.row === index + 1));
  const scopedStarts = otherAnswers.flatMap((other, index) => {
    if (!other || other.surfaceId !== surfaceId || other.row > rows.length) return [];
    const start = index - other.row + 1;
    const row = rows[other.row - 1];
    return startsBlock(start) && start + rows.length <= lines.length && matchesScope(start) && "label" in row &&
      other.answer.startsWith(row.label + answerArrow) ? [start] : [];
  });
  const isButtonAnswer = (line: string | undefined) => line?.startsWith(buttonPrefix) && [...walkTree(root)].some(node =>
    node.part.component === "Button" && line === buttonPrefix + buttonLabel(node, data));
  const starts = [lines.length - rows.length];
  if (lines.length > rows.length && isButtonAnswer(lines.at(-1))) {
    starts.push(starts[0] - 1);
  }
  // A draft can precede the serialized answer, separated by a blank line.
  let candidates = starts.filter(start => startsBlock(start) && matchesScope(start));
  const scopedStart = scopedStarts.at(-1);
  if (scopedStart !== undefined) {
    // Only a later draft that can be read entirely as this surface's answers can replace a scoped answer.
    const latestPlain = lines.findLastIndex((_, start) => {
      const end = start + rows.length;
      if (start <= scopedStart || end > lines.length || !startsBlock(start)) return false;
      const after = end + (isButtonAnswer(lines[end]) ? 1 : 0);
      if (after < lines.length && lines[after].trim()) return false;
      return !otherAnswers.slice(start, end).some(Boolean) && matchesPlainBlock(root, data, edits, rows, lines, start);
    });
    candidates = [latestPlain < 0 ? scopedStart : latestPlain];
  } else if (candidates.length > 1) {
    const first = rows[0];
    candidates = candidates.filter(start => "heading" in first
      ? lines[start] === first.heading
      : lines[start].startsWith(first.label + answerArrow));
  }
  const restored = new Map(edits);
  for (const [key, { version, value, other }] of edits) {
    if (other !== undefined) restored.set(key, { version, value });
  }
  if (candidates.length !== 1) return restored;
  const [start] = candidates;
  let index = 0;
  function readAnswer() {
    const row = rows[index];
    return rowAnswer(row, lines[start + index++]);
  }

  for (const node of answerNodes(root)) {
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
      const options = verdictOptions(part, data, scope);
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
      const other = otherAnswers[start + index];
      const row = rows[index];
      const rowNumber = index + 1;
      let answer = readAnswer();
      const local = edits.get(node.key);
      if (answer === undefined) continue;
      let otherText: string | undefined;
      if (other && node.cardChoice) continue;
      if (other && part.component === "ChoicePicker") {
        if (other.surfaceId !== surfaceId || other.row !== rowNumber) continue;
        if (!("label" in row)) continue;
        answer = other.answer.slice(row.label.length + answerArrow.length);
        otherText = other.text;
      }
      const scopedChoice = part.component === "ChoicePicker" && scopedStart !== undefined;
      if (!scopedChoice && local && local.version === node.questionVersion && local.other === undefined) continue;
      if (part.component === "CheckBox") {
        if (answer === yes || answer === no) setInput(restored, node, answer === yes);
      } else {
        const values = other && !answer ? [] : submittedChoices(node, data, edits, row, answer);
        if (values || otherText !== undefined) setInput(restored, node, values ?? [], otherText);
      }
    }
  }
  return restored;
}

export function buttonLabel(node: SurfaceNode, data: Json) {
  return [...walkTree(node)].flatMap(({ part, scope }) => part.component === "Text" ?
    [oneLine(display(part.text, data, scope))] : []).filter(Boolean).join(" ");
}
