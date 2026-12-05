import type { PluginAgentSnapshot, PluginProjectSnapshot, PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import {
  useAgent, useAgents, useHosts, useProject, useProjects, useWorkspace, useWorkspaces,
} from "@getpaseo/plugin/client";
import type { AgentRef, ProjectRef, WorkspaceRef } from "@getpaseo/plugin/client";
import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import type { HostedIdentity } from "../../shared/model/types.ts";
import {
  agentFromSnapshot, hostedSnapshotKey, hostFromSnapshot, projectFromSnapshot, workspaceFromSnapshot,
} from "./snapshots.ts";

type Publish<Snapshot> = (key: string, snapshot: Snapshot | null) => void;

function useSnapshotCache<Snapshot>() {
  const [cache, setCache] = useState<ReadonlyMap<string, Snapshot>>(() => new Map());
  const publish = useCallback<Publish<Snapshot>>((key, snapshot) => {
    setCache((previous) => {
      if (snapshot === null ? !previous.has(key) : previous.get(key) === snapshot) return previous;
      const next = new Map(previous);
      if (snapshot === null) next.delete(key);
      else next.set(key, snapshot);
      return next;
    });
  }, []);
  return { cache, publish };
}

interface SubscriptionProps<Ref, Snapshot> {
  readonly entityRef: Ref;
  readonly publish: Publish<Snapshot>;
}

function usePublishSnapshot<Snapshot>(entityRef: HostedIdentity, snapshot: Snapshot | null, publish: Publish<Snapshot>) {
  const key = hostedSnapshotKey(entityRef);
  useLayoutEffect(() => {
    publish(key, snapshot);
    return () => publish(key, null);
  }, [key, publish, snapshot]);
}

function ProjectSubscription({ entityRef, publish }: SubscriptionProps<ProjectRef, PluginProjectSnapshot>) {
  usePublishSnapshot(entityRef, useProject(entityRef), publish);
  return null;
}

function WorkspaceSubscription({ entityRef, publish }: SubscriptionProps<WorkspaceRef, PluginWorkspaceSnapshot>) {
  usePublishSnapshot(entityRef, useWorkspace(entityRef), publish);
  return null;
}

function AgentSubscription({ entityRef, publish }: SubscriptionProps<AgentRef, PluginAgentSnapshot>) {
  usePublishSnapshot(entityRef, useAgent(entityRef), publish);
  return null;
}

function publishedSnapshots<Ref extends HostedIdentity, Snapshot>(
  refs: readonly Ref[],
  cache: ReadonlyMap<string, Snapshot>,
) {
  const rows: { key: string; ref: Ref; snapshot: Snapshot }[] = [];
  for (const ref of refs) {
    const key = hostedSnapshotKey(ref);
    const snapshot = cache.get(key);
    if (snapshot !== undefined) rows.push({ key, ref, snapshot });
  }
  return rows;
}

export function useSnapshotSubscriptions() {
  const hostSnapshots = useHosts();
  const allProjects = useProjects();
  const allWorkspaces = useWorkspaces();
  const allAgents = useAgents();
  const projects = useSnapshotCache<PluginProjectSnapshot>();
  const workspaces = useSnapshotCache<PluginWorkspaceSnapshot>();
  const agents = useSnapshotCache<PluginAgentSnapshot>();

  const hosts = useMemo(() => hostSnapshots.map(hostFromSnapshot), [hostSnapshots]);
  const onlineHosts = useMemo(() => new Set(hosts.filter((host) => host.status === "online").map((host) => host.id)), [hosts]);
  const projectRefs = useMemo(() => allProjects.filter((ref) => onlineHosts.has(ref.hostId)), [allProjects, onlineHosts]);
  const workspaceRefs = useMemo(() => allWorkspaces.filter((ref) => onlineHosts.has(ref.hostId)), [allWorkspaces, onlineHosts]);
  const agentRefs = useMemo(() => allAgents.filter((ref) => onlineHosts.has(ref.hostId)), [allAgents, onlineHosts]);

  const model = useMemo(() => {
    const projectRows = publishedSnapshots(projectRefs, projects.cache);
    const workspaceRows = publishedSnapshots(workspaceRefs, workspaces.cache);
    const agentRows = publishedSnapshots(agentRefs, agents.cache);
    return {
      hosts,
      projects: projectRows.map(({ snapshot }) => projectFromSnapshot(snapshot)),
      workspaces: workspaceRows.map(({ snapshot }) => workspaceFromSnapshot(snapshot)),
      agents: agentRows.map(({ snapshot }) => agentFromSnapshot(snapshot)),
      projectRefs: new Map(projectRows.map(({ key, ref }) => [key, ref])),
      workspaceRefs: new Map(workspaceRows.map(({ key, ref }) => [key, ref])),
    };
  }, [hosts, projectRefs, workspaceRefs, agentRefs, projects.cache, workspaces.cache, agents.cache]);

  const subscriptions = (
    <>
      {projectRefs.map((ref) => <ProjectSubscription key={hostedSnapshotKey(ref)} entityRef={ref} publish={projects.publish} />)}
      {workspaceRefs.map((ref) => <WorkspaceSubscription key={hostedSnapshotKey(ref)} entityRef={ref} publish={workspaces.publish} />)}
      {agentRefs.map((ref) => <AgentSubscription key={hostedSnapshotKey(ref)} entityRef={ref} publish={agents.publish} />)}
    </>
  );
  return { model, subscriptions };
}
