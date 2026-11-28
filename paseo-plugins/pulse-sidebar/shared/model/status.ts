import type { Agent } from "./types.ts";

interface StatusContext {
  readonly isSelected: boolean;
}

export type StatusDisplay = {
  readonly colorToken: "statusWarning" | "statusDanger" | "statusSuccess";
  readonly emphasizeName?: boolean;
} & (
  | { readonly kind: "badge"; readonly label: string; readonly blinkDot: boolean }
  | { readonly kind: "icon"; readonly icon: string }
  | { readonly kind: "dot" }
);

export interface StatusIndicator {
  readonly id: string;
  readonly display: StatusDisplay;
}

export interface StatusDefinition extends StatusIndicator {
  readonly priority: number;
  readonly collectionOrder: number;
  readonly matches: (agent: Agent, context: StatusContext) => boolean;
}

export const DEFAULT_STATUS_REGISTRY: readonly StatusDefinition[] = [
  {
    id: "permission",
    priority: 0,
    collectionOrder: 0,
    matches: (agent) => agent.attentionReason === "permission",
    display: { kind: "badge", colorToken: "statusWarning", label: "권한", blinkDot: true },
  },
  {
    id: "error",
    priority: 1,
    collectionOrder: 1,
    matches: (agent) => agent.status === "error" || agent.attentionReason === "error",
    display: { kind: "icon", colorToken: "statusDanger", icon: "CircleAlert" },
  },
  {
    id: "unseen-result",
    priority: 2,
    collectionOrder: 2,
    matches: (agent, { isSelected }) =>
      !isSelected && agent.requiresAttention && agent.attentionReason === "finished",
    display: { kind: "dot", colorToken: "statusSuccess", emphasizeName: true },
  },
];

function toIndicator({ id, display }: StatusDefinition): StatusIndicator {
  return { id, display };
}

export function resolveWorkspaceStatus(
  agents: readonly Agent[],
  context: StatusContext,
  registry: readonly StatusDefinition[] = DEFAULT_STATUS_REGISTRY,
): StatusIndicator | null {
  let winner: StatusDefinition | undefined;
  for (const status of registry) {
    if (winner && winner.priority <= status.priority) continue;
    if (agents.some((agent) => status.matches(agent, context))) winner = status;
  }
  return winner ? toIndicator(winner) : null;
}

export function collectProjectStatuses(
  statuses: readonly (StatusIndicator | null)[],
  registry: readonly StatusDefinition[] = DEFAULT_STATUS_REGISTRY,
): StatusIndicator[] {
  const ids = new Set(statuses.map((status) => status?.id));
  return registry
    .filter((status) => ids.has(status.id))
    .sort((left, right) => left.collectionOrder - right.collectionOrder)
    .map(toIndicator);
}

export function getStatusDisplay(
  id: string,
  registry: readonly StatusDefinition[] = DEFAULT_STATUS_REGISTRY,
): StatusDisplay | undefined {
  return registry.find((status) => status.id === id)?.display;
}
