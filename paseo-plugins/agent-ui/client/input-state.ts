import type { Component, Json, VerdictList } from "../shared/a2ui.ts";
import { asBoolean, evaluate, readValue, resolvePath } from "./functions.ts";
import { answerNodes, walkTree, type SurfaceNode } from "../shared/surface-tree.ts";

export type InputPart = Extract<Component, { component: "ChoicePicker" | "CheckBox" }>;
export type InputNode = SurfaceNode & { part: InputPart };
type InputValue = string[] | boolean;
type Edit = { version: string | undefined; value: InputValue; other?: string };
export type Edits = Map<string, Edit>;

export const approvalOptions = [{ id: "approve", label: "승인" }, { id: "hold", label: "보류" }] as const;

function approvalKey(node: SurfaceNode) {
  return JSON.stringify([node.key, "ApprovalCard"]);
}

export function approvalValue(edits: Edits, node: SurfaceNode) {
  if (node.part.component !== "ApprovalCard") return;
  const edit = edits.get(approvalKey(node));
  if (!edit || edit.version !== node.questionVersion || !Array.isArray(edit.value)) return;
  const [selected] = edit.value;
  return approvalOptions.find(option => option.id === selected);
}

export function setApproval(edits: Edits, node: SurfaceNode, option: string) {
  if (node.part.component !== "ApprovalCard" || !approvalOptions.some(({ id }) => id === option)) return;
  edits.set(approvalKey(node), { version: node.questionVersion, value: [option] });
}

function verdictKey(node: SurfaceNode, item: string) {
  return JSON.stringify([node.key, "VerdictList", item]);
}

export function verdictValues(edits: Edits, node: SurfaceNode) {
  const values = new Map<string, VerdictList["options"][number]>();
  if (node.part.component !== "VerdictList") return values;
  const { part } = node;
  const options = new Map(part.options.map(option => [option.id, option]));
  for (const { id } of part.items) {
    const edit = edits.get(verdictKey(node, id));
    if (!edit || edit.version !== node.questionVersion || !Array.isArray(edit.value)) continue;
    const option = options.get(edit.value[0]);
    if (option) values.set(id, option);
  }
  return values;
}

export function setVerdict(edits: Edits, node: SurfaceNode, item: string, option: string) {
  const part = node.part;
  if (part.component !== "VerdictList" || !part.items.some(candidate => candidate.id === item) ||
      !part.options.some(candidate => candidate.id === option)) return;
  edits.set(verdictKey(node, item), { version: node.questionVersion, value: [option] });
}

export function isInput(node: SurfaceNode): node is InputNode {
  return node.part.component === "ChoicePicker" || node.part.component === "CheckBox";
}

function binding({ part, scope }: Pick<InputNode, "part" | "scope">) {
  const { value } = part;
  return value && typeof value === "object" && !Array.isArray(value) && "@path" in value ?
    resolvePath(value["@path"], scope) : undefined;
}

function allowed(part: InputPart, value: InputValue | Json | undefined): InputValue {
  if (part.component === "CheckBox") return asBoolean(value);
  const known = new Set(part.options.map(option => option.value));
  const values: Json[] = Array.isArray(value) ? value : [];
  const selected = [...new Set(values.filter((item): item is string => typeof item === "string" && known.has(item)))];
  return part.variant === "multipleSelection" ? selected : selected.slice(0, 1);
}

export function inputValue(node: InputNode, data: Json, edits: Edits, useDefault = true) {
  const edit = edits.get(node.key);
  const edited = !!edit && edit.version === node.questionVersion;
  const value = allowed(node.part, edited ? edit.value : useDefault ? evaluate(node.part.value, data, node.scope) : undefined);
  const other = edited ? edit.other : undefined;
  const answered = other !== undefined ? !!other.trim() : Array.isArray(value) ? value.length > 0 : value || edited;
  return { value, answered };
}

export function otherValue(edits: Edits, node: InputNode) {
  const edit = edits.get(node.key);
  return edit?.version === node.questionVersion ? edit?.other : undefined;
}

export function displayInputValue(node: InputNode, { data, edits, past }: { data: Json; edits: Edits; past: boolean }) {
  return inputValue(node, data, edits, !past);
}

export function setInput(edits: Edits, node: InputNode, value: InputValue, other?: string) {
  const edit = { version: node.questionVersion, value: allowed(node.part, value) };
  if (node.part.component !== "ChoicePicker" || node.cardChoice || other === undefined) {
    edits.set(node.key, edit);
    return;
  }
  edits.set(node.key, { ...edit, value: node.part.variant === "multipleSelection" ? edit.value : [], other });
}

export function setOtherText(edits: Edits, node: InputNode, text: string) {
  const edit = edits.get(node.key);
  if (edit && otherValue(edits, node) !== undefined) {
    edits.set(node.key, { ...edit, other: text.replace(/\r\n|[\r\u2028\u2029]/g, "\n") });
  }
}

export function toggleChoice(node: InputNode, data: Json, edits: Edits, option?: string) {
  if (node.part.component !== "ChoicePicker" || node.cardChoice) return;
  const { value } = inputValue(node, data, edits);
  if (!Array.isArray(value)) return;
  const other = otherValue(edits, node);
  if (option === undefined) {
    setInput(edits, node, value, other === undefined ? "" : undefined);
  } else if (node.part.variant === "multipleSelection") {
    setInput(edits, node, value.includes(option) ? value.filter(selected => selected !== option) : [...value, option], other);
  } else {
    setInput(edits, node, [option]);
  }
}

export function reconcileInputs(root: SurfaceNode, edits: Edits) {
  if (!edits.size) return;
  const retained = new Set<string>();
  for (const node of answerNodes(root)) {
    if (node.part.component === "ApprovalCard") {
      if (approvalValue(edits, node)) retained.add(approvalKey(node));
    } else if (node.part.component === "VerdictList") {
      for (const item of verdictValues(edits, node).keys()) retained.add(verdictKey(node, item));
    } else if (isInput(node)) {
      const edit = edits.get(node.key);
      if (!edit || edit.version !== node.questionVersion) continue;
      edit.value = allowed(node.part, edit.value);
      retained.add(node.key);
    }
  }
  for (const key of edits.keys()) {
    if (!retained.has(key)) edits.delete(key);
  }
}

function writeValue(model: Json, path: readonly string[], value: Json): Json {
  const [key, ...rest] = path;
  if (key === undefined) return value;
  const child = writeValue(readValue(model, [key]) ?? null, rest, value);
  return Array.isArray(model) ? model.map((item, index) => String(index) === key ? child : item) :
    { ...(model && typeof model === "object" ? model : {}), [key]: child };
}

function validationValue(node: InputNode, data: Json, edits: Edits) {
  const { value, answered } = inputValue(node, data, edits);
  if (!answered) return Array.isArray(value) ? [] : null;
  const other = otherValue(edits, node);
  return Array.isArray(value) && other !== undefined ? [...value, other.trim()] : value;
}

export function inputErrors(root: SurfaceNode, data: Json, edits: Edits) {
  const nodes = [...walkTree(root)];
  let current = data;
  for (const node of [...answerNodes(root)].filter(isInput)) {
    const path = binding(node);
    if (!path) continue;
    current = writeValue(current, path, validationValue(node, data, edits));
  }

  const errors = new Map<string, string>();
  for (const node of nodes) {
    const part = node.part;
    if (!("@checks" in part)) continue;
    const input = isInput(node) ? node : undefined;
    const ownPath = input && binding(input);
    const local = input && ownPath ? writeValue(current, ownPath, validationValue(input, data, edits)) : current;
    const first = part["@checks"]?.find(check => !asBoolean(evaluate(check.condition, local, node.scope)));
    if (first) errors.set(node.key, first.message?.trim() || "입력값을 확인해 주세요.");
  }
  return errors;
}
