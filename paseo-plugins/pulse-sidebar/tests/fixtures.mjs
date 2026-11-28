export const NOW = "2026-11-28T12:00:00.000Z";
export const NOW_MS = Date.parse(NOW);
export const OLD_PROMPT = "2026-11-18T12:00:00.000Z";

export function workspace(overrides = {}) {
  return {
    hostId: "host",
    projectId: "project",
    id: "workspace",
    name: "Main",
    lastPromptAt: null,
    ...overrides,
  };
}

export function agent(overrides = {}) {
  return {
    hostId: "host",
    workspaceId: "workspace",
    id: "agent",
    lastActivityAt: OLD_PROMPT,
    status: "idle",
    attentionReason: null,
    requiresAttention: false,
    provider: "codex",
    ...overrides,
  };
}
