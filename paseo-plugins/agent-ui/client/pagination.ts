import { isQuestion } from "../shared/a2ui.ts";
import { walkTree, type SurfaceNode } from "../shared/surface-tree.ts";

const pageSize = 3;

export function paginate(root: SurfaceNode) {
  const nodes = [...walkTree(root)];
  const count = nodes.filter(({ part }) => isQuestion(part)).length;
  const total = Math.max(1, Math.ceil(count / pageSize));
  const pageByKey = new Map<string, number>();
  const questionNumbers = new Map<string, number>();
  let question = 0;
  for (const node of nodes) {
    pageByKey.set(node.key, Math.min(total - 1, Math.floor(question / pageSize)));
    if (isQuestion(node.part)) question++;
    if (isQuestion(node.part) || node.part.component === "CheckBox") questionNumbers.set(node.key, questionNumbers.size + 1);
  }

  function project(node: SurfaceNode, page: number): SurfaceNode | undefined {
    if (!node.children.length) return pageByKey.get(node.key) === page ? node : undefined;
    const children = node.children.flatMap(child => project(child, page) ?? []);
    return children.length ? { ...node, children } : undefined;
  }

  const pages = total === 1 ? [root] : Array.from({ length: total }, (_, index) => project(root, index)!);
  for (let index = 0; index < pages.length; index++) {
    for (const node of walkTree(pages[index])) {
      if (node.part.component === "Button") pageByKey.set(node.key, index);
    }
  }
  return { pages, pageByKey, questionNumbers, questionCount: questionNumbers.size };
}
