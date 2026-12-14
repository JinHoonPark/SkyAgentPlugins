import { isQuestion } from "../shared/a2ui.ts";
import { walkTree, type SurfaceNode } from "../shared/surface-tree.ts";

const pageSize = 3;

export function paginate(root: SurfaceNode) {
  const nodes = [...walkTree(root)];
  const indexes = new Map(nodes.map((node, index) => [node.key, index]));
  const isDecision = (node: SurfaceNode) => isQuestion(node.part) &&
    (!node.cardGroup || node.cardGroup.input.key === node.key);
  let remaining = nodes.filter(isDecision).length;
  let groupEnd = -1;
  const pageByKey = new Map<string, number>();
  const questionNumbers = new Map<string, number>();
  let page = 0;
  let used = 0;
  let hasContent = false;
  for (const node of nodes) {
    if (isDecision(node) || node.part.component === "CheckBox") questionNumbers.set(node.key, questionNumbers.size + 1);
  }

  function assign(node: SurfaceNode) {
    const grouped = node.part.component === "Row" || node.part.component === "Card";
    const unit = grouped ? [...walkTree(node)] : [node];
    const questions = unit.filter(isDecision).length;
    if (indexes.get(node.key)! > groupEnd && (used > pageSize || (used === pageSize && remaining > 0) ||
      (hasContent && used + questions > pageSize))) {
      page++;
      used = 0;
      hasContent = false;
    }
    for (const entry of unit) {
      pageByKey.set(entry.key, page);
      if (entry.cardGroup) groupEnd = Math.max(groupEnd, indexes.get(entry.cardGroup.members.at(-1)!.key)!);
    }
    used += questions;
    remaining -= questions;
    // A splittable ancestor does not occupy space on its own page.
    if (grouped || !node.children.length) hasContent = true;
    if (!grouped) node.children.forEach(assign);
  }
  assign(root);

  function project(node: SurfaceNode, page: number): SurfaceNode | undefined {
    if (node.part.component === "Row" || node.part.component === "Card") {
      return pageByKey.get(node.key) === page ? node : undefined;
    }
    if (!node.children.length) return pageByKey.get(node.key) === page ? node : undefined;
    const children = node.children.flatMap(child => project(child, page) ?? []);
    return children.length ? { ...node, children } : undefined;
  }

  const pages = page === 0 ? [root] : Array.from({ length: page + 1 }, (_, index) => project(root, index)!);
  for (let index = 0; index < pages.length; index++) {
    for (const node of walkTree(pages[index])) {
      if (node.part.component === "Button") pageByKey.set(node.key, index);
    }
  }
  return { pages, pageByKey, questionNumbers, questionCount: questionNumbers.size };
}
