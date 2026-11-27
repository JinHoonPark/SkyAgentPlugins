import type { Component, Surface } from "./a2ui.ts";
import { readValue, resolvePath, type Scope } from "./evaluate.ts";

export type SurfaceNode = { key: string; part: Component; scope: Scope; children: SurfaceNode[]; insideCard: boolean; questionVersion?: string };

export function surfaceTree(surface: Surface, questionVersions?: ReadonlyMap<string, string>): SurfaceNode | undefined {
  const parts = new Map(surface.components.map(part => [part.id, part]));

  function build(id: string, scope: Scope, parent: string, occurrence: number, insideCard: boolean): SurfaceNode | undefined {
    const part = parts.get(id);
    if (!part) return;
    const key = parent + "/" + JSON.stringify([id, scope, occurrence]);
    const children: SurfaceNode[] = [];
    const seen = new Map<string, number>();
    const childInsideCard = insideCard || part.component === "Card";
    function add(childId: string, childScope = scope) {
      const identity = JSON.stringify([childId, childScope]);
      const index = seen.get(identity) ?? 0;
      seen.set(identity, index + 1);
      const child = build(childId, childScope, key, index, childInsideCard);
      if (child) children.push(child);
    }

    if ("child" in part) add(part.child);
    if ("children" in part) {
      if (Array.isArray(part.children)) part.children.forEach(id => add(id));
      else {
        const path = resolvePath(part.children.path, scope);
        const items = readValue(surface.data, path);
        const childId = part.children.componentId;
        if (Array.isArray(items)) items.forEach((_, index) => add(childId, [...path, String(index)]));
      }
    }
    return { key, part, scope, children, insideCard, questionVersion: questionVersions?.get(key) };
  }
  return build("root", [], "", 0, false);
}

export function* walkTree(node: SurfaceNode): Generator<SurfaceNode> {
  yield node;
  for (const child of node.children) yield* walkTree(child);
}
