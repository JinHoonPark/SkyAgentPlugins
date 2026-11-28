import type { ActivityGroup, Agent, Workspace } from "./types.ts";

export const ACTIVE_WINDOW_MS = 72 * 60 * 60 * 1000;

export interface WorkspaceActivity {
  readonly lastActivityAtMs: number | null;
  readonly isRunning: boolean;
}

export interface ProjectActivity {
  readonly group: ActivityGroup;
  readonly isRunning: boolean;
}

export function isAgentRunning(agent: Agent): boolean {
  return agent.activeTurn === undefined ? agent.status === "running" : agent.activeTurn !== null;
}

export function getWorkspaceActivity(
  workspace: Workspace,
  agents: readonly Agent[],
  nowMs: number,
): WorkspaceActivity {
  let lastActivityAtMs = workspace.lastPromptAt === null ? null : Date.parse(workspace.lastPromptAt);
  let isRunning = false;
  for (const agent of agents) {
    const agentActivityAtMs = Date.parse(agent.lastActivityAt);
    lastActivityAtMs = Math.max(lastActivityAtMs ?? agentActivityAtMs, agentActivityAtMs);
    isRunning ||= isAgentRunning(agent);
  }
  if (isRunning) {
    lastActivityAtMs = Math.max(lastActivityAtMs ?? nowMs, nowMs);
  }
  return { lastActivityAtMs, isRunning };
}

export function getProjectActivity(
  workspaces: readonly WorkspaceActivity[],
  nowMs: number,
): ProjectActivity {
  const threshold = nowMs - ACTIVE_WINDOW_MS;
  const isActive = workspaces.some(
    ({ lastActivityAtMs }) => lastActivityAtMs !== null && lastActivityAtMs >= threshold,
  );
  return { group: isActive ? "active" : "inactive", isRunning: workspaces.some((row) => row.isRunning) };
}
