import type { Component, Json } from "../shared/a2ui.ts";
import { readValue, resolvePath } from "./input-state.ts";

export type RenderNode = {
  part: Component;
  key: string;
  scope: string[];
  children: RenderNode[];
};

export function buildTree(components: Component[], data: Json): RenderNode | undefined {
  const byId = new Map(components.map(part => [part.id, part]));
  function visit(id: string, scope: string[], ancestry: (string | number)[]): RenderNode | undefined {
    const part = byId.get(id);
    if (!part) return;
    const children: RenderNode[] = [];
    const child = (id: string, scope: string[], slot: string | number) => {
      const node = visit(id, scope, [...ancestry, slot, id]);
      if (node) children.push(node);
    };
    if ("child" in part) child(part.child, scope, 0);
    if ("children" in part) {
      if (Array.isArray(part.children)) {
        const occurrences = new Map<string, number>();
        for (const id of part.children) {
          const count = occurrences.get(id) ?? 0;
          occurrences.set(id, count + 1);
          child(id, scope, count);
        }
      } else {
        const { componentId, path } = part.children;
        const keys = resolvePath(path, scope);
        const items = readValue(data, keys);
        if (Array.isArray(items)) items.forEach((item, index) => {
          if (item != null) child(componentId, [...keys, String(index)], JSON.stringify([...keys, index]));
        });
      }
    }
    return { part, key: JSON.stringify(ancestry), scope, children };
  }
  return visit("root", [], ["root"]);
}

export function flatten(node: RenderNode): RenderNode[] {
  const nodes: RenderNode[] = [];
  const visit = (child: RenderNode) => {
    nodes.push(child);
    for (const next of child.children) visit(next);
  };
  visit(node);
  return nodes;
}

export function paginate(root: RenderNode) {
  const pages = new Map<string, number>();
  let questionCount = 0;
  const visit = (node: RenderNode) => {
    if (node.part.component === "ChoicePicker") questionCount++;
    pages.set(node.key, Math.floor(Math.max(0, questionCount - 1) / 3));
    for (const child of node.children) visit(child);
  };
  visit(root);
  const count = Math.max(1, Math.ceil(questionCount / 3));
  function project(node: RenderNode, page: number): RenderNode | undefined {
    const children = node.children.flatMap(child => {
      const visible = project(child, page);
      return visible ? [visible] : [];
    });
    if (node.part.component === "Row" || node.part.component === "Column" ||
        node.part.component === "Card" || node.part.component === "Button") {
      return children.length ? { ...node, children } : undefined;
    }
    return pages.get(node.key) === page ? node : undefined;
  }
  return { count, pageOf: (key: string) => pages.get(key) ?? 0, page: (index: number) => project(root, Math.min(index, count - 1)) };
}
