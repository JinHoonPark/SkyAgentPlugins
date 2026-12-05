import type { PluginAgentSnapshot, PluginProjectSnapshot, PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import type { PluginHostSummary } from "@getpaseo/plugin/client";
import type { Agent, Host, HostedIdentity, Project, Workspace } from "../../shared/model/types.ts";

export function hostedSnapshotKey({ hostId, id }: HostedIdentity): string {
  return JSON.stringify([hostId, id]);
}

export function hostFromSnapshot({ serverId, label, status }: PluginHostSummary): Host {
  return { id: serverId, name: label, status };
}

export function projectFromSnapshot({ ref, hostId, displayName }: PluginProjectSnapshot): Project {
  return { id: ref.id, hostId, name: displayName };
}

export function workspaceFromSnapshot(snapshot: PluginWorkspaceSnapshot): Workspace {
  const { id, hostId, projectId, title, name, lastPromptAt } = snapshot;
  return { id, hostId, projectId, name: title ?? name, lastPromptAt };
}

export function agentFromSnapshot(snapshot: PluginAgentSnapshot): Agent {
  const { id, hostId, workspaceId, lastActivityAt, status, attentionReason, requiresAttention, provider } = snapshot;
  return { id, hostId, workspaceId, lastActivityAt, status, attentionReason, requiresAttention, provider };
}
