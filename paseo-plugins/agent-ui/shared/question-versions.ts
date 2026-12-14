import { isQuestion, type Json } from "./a2ui.ts";
import { evaluateExpression, type Scope } from "./evaluate.ts";
import { surfaceTree, walkTree, type SurfaceNode } from "./surface-tree.ts";
import type { SurfaceChange } from "./validate.ts";

function startsWithPath(path: readonly string[], prefix: readonly string[]) {
  return prefix.length <= path.length && prefix.every((key, index) => key === path[index]);
}

function readsUpdatedPath(value: Json | undefined, data: Json, scope: Scope, matches: (path: readonly string[]) => boolean): boolean {
  if (!value || typeof value !== "object") return false;
  if (!Array.isArray(value) && ("@path" in value || "@call" in value)) {
    let matched = false;
    evaluateExpression(value, data, scope, 0, path => { matched ||= matches(path); });
    return matched;
  }
  return Object.values(value).some(field => readsUpdatedPath(field, data, scope, matches));
}

function affectedQuestions(change: SurfaceChange): (node: SurfaceNode) => boolean {
  if ("componentIds" in change) {
    const ids = new Set(change.componentIds);
    return ({ part }) => ids.has(part.id);
  }

  const { path, removedArrayItem, surface } = change;
  const parent = path.slice(0, -1);
  const index = Number(path.at(-1));
  // Deleting an array item changes the source of every later index.
  const shifted = (binding: readonly string[]) => removedArrayItem && binding.length > parent.length &&
    startsWithPath(binding, parent) && Number(binding[parent.length]) >= index;
  const matches = (binding: readonly string[]) =>
    startsWithPath(binding, path) || startsWithPath(path, binding) || shifted(binding);
  return ({ part, scope }) => {
    if (scope.length > 0 && (startsWithPath(scope, path) || shifted(scope))) return true;
    return Object.entries(part).some(([field, value]) =>
      field !== "@metadata" && readsUpdatedPath(value, surface.data, scope, matches));
  };
}

export function applyQuestionChanges(previous: ReadonlyMap<string, string> | undefined,
  changes: readonly SurfaceChange[], blockKey: string) {
  let versions = previous ?? new Map<string, string>();
  for (const change of changes) {
    const next = new Map<string, string>();
    const root = surfaceTree(change.surface);
    if (root) {
      const affected = affectedQuestions(change);
      for (const node of walkTree(root)) {
        if (!isQuestion(node.part) && node.part.component !== "CheckBox") continue;
        const old = versions.get(node.key);
        // A selectable card's content is part of the choice the user saw.
        const changed = node.cardGroup ? [...walkTree(node)].some(affected) : affected(node);
        next.set(node.key, old && !changed ? old : blockKey);
      }
    }
    versions = next;
  }
  return versions;
}
