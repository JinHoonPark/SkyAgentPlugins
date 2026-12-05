import type { Project, Workspace } from "./types.ts";

function compareNames(left: string, right: string): number {
  return left.localeCompare(right, "ko", { sensitivity: "base" });
}

export function compareProjects(left: Project, right: Project): number {
  return compareNames(left.name, right.name);
}

export function compareWorkspaces(left: Workspace, right: Workspace): number {
  const leftAt = left.lastPromptAt === null ? -Infinity : Date.parse(left.lastPromptAt);
  const rightAt = right.lastPromptAt === null ? -Infinity : Date.parse(right.lastPromptAt);
  return leftAt === rightAt ? compareNames(left.name, right.name) : rightAt - leftAt;
}
