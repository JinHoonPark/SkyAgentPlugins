import type { ChoicePicker, Component, Surface } from "./a2ui.ts";
import { readValue, resolvePath, type Scope } from "./evaluate.ts";

export type SurfaceNode = { key: string; part: Component; scope: Scope; children: SurfaceNode[]; insideCard: boolean; questionVersion?: string; cardGroup?: CardGroup; cardChoice?: true };
export type CardGroup = { input: SurfaceNode & { part: ChoicePicker }; members: Pick<SurfaceNode, "key" | "part">[] };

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
  const root = build("root", [], "", 0, false);
  if (!root) return;
  const groups = new Map<string, SurfaceNode[]>();
  for (const node of walkTree(root)) {
    const { part } = node;
    if (part.component !== "Card" || !part.value) continue;
    const path = JSON.stringify(resolvePath(part.value["@path"], node.scope));
    const members = groups.get(path) ?? [];
    members.push(node);
    groups.set(path, members);
  }
  for (const members of groups.values()) {
    const first = members[0];
    if (first.part.component !== "Card" || !first.part.value) continue;
    const input: CardGroup["input"] = {
      ...first, children: [], cardChoice: true,
      questionVersion: JSON.stringify(members.map(node => [node.key, node.questionVersion])),
      part: { id: first.part.id, component: "ChoicePicker", variant: "mutuallyExclusive",
        label: first.part.label!, value: first.part.value, options: members.flatMap(({ part }) =>
          part.component === "Card" ? [{ label: part.option!, value: part.option! }] : []) },
    };
    const group = { input, members: members.map(({ key, part }) => ({ key, part })) };
    for (const member of members) member.cardGroup = group;
  }
  return root;
}

export function* walkTree(node: SurfaceNode): Generator<SurfaceNode> {
  yield node;
  for (const child of node.children) yield* walkTree(child);
}

/** A group of selectable cards is one answer, positioned at its first card. */
export function* answerNodes(root: SurfaceNode): Generator<SurfaceNode> {
  for (const node of walkTree(root)) {
    if (!node.cardGroup) yield node;
    else if (node.cardGroup.input.key === node.key) yield node.cardGroup.input;
  }
}
