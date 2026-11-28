export type HostStatus = "idle" | "connecting" | "online" | "offline" | "error";

export interface Host {
  readonly id: string;
  readonly name: string;
  readonly status: HostStatus;
}

export interface HostedIdentity {
  readonly hostId: string;
  readonly id: string;
}

export interface Project extends HostedIdentity {
  readonly name: string;
}

export interface Workspace extends HostedIdentity {
  readonly projectId: string;
  readonly name: string;
  readonly lastPromptAt: string | null;
}

export interface Agent extends HostedIdentity {
  readonly workspaceId: string;
  readonly lastActivityAt: string;
  readonly status: "initializing" | "idle" | "running" | "error" | "closed";
  readonly attentionReason: "finished" | "error" | "permission" | null;
  readonly requiresAttention: boolean;
  readonly provider: string;
  readonly activeTurn?: { readonly turnId: string; readonly startedAt: string | null } | null;
}

export type ActivityGroup = "active" | "inactive";
export type CollapseDocument = Readonly<Record<string, boolean>>;

export type SettingsState =
  | { readonly status: "loading" | "error" | "invalid" }
  | {
      readonly status: "ready";
      readonly values: CollapseDocument;
      readonly revision: string;
    };

export interface SidebarInput {
  readonly hosts: readonly Host[];
  readonly projects: readonly Project[];
  readonly workspaces: readonly Workspace[];
  readonly agents: readonly Agent[];
  readonly active: { readonly workspace: HostedIdentity | null };
  readonly settings: SettingsState;
  readonly search: string;
  readonly nowMs: number;
}
