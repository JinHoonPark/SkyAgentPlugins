import { usePaseo } from "@getpaseo/plugin/client";
import type { PluginClientContext, PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { runSidebarAction } from "./client/actions/sidebar-actions.ts";
import type { SidebarAction } from "./client/actions/sidebar-actions.ts";
import { SidebarContent } from "./client/components/sidebar-content.tsx";
import type { SidebarIntent } from "./client/components/sidebar-content.tsx";
import { mergeActiveTurns, useActiveTurnSubscriptions } from "./client/data/active-turns.ts";
import { useDeviceCollapse } from "./client/data/collapse-settings.ts";
import { useReclassificationClock } from "./client/data/reclassification-clock.ts";
import { useSnapshotSubscriptions } from "./client/data/snapshot-subscriptions.tsx";
import { hostedSnapshotKey } from "./client/data/snapshots.ts";
import { buildSidebarTree } from "./shared/model/tree.ts";
import type { Agent } from "./shared/model/types.ts";

type SnapshotModel = ReturnType<typeof useSnapshotSubscriptions>["model"];

function resolveAction(intent: SidebarIntent, model: SnapshotModel, agents: readonly Agent[]): SidebarAction | null {
  const key = hostedSnapshotKey(intent);
  const { actionId } = intent;
  if (actionId === "create-workspace" || actionId === "configure-workspace") {
    const ref = model.projectRefs.get(key);
    return ref ? { actionId, ref } : null;
  }

  const ref = model.workspaceRefs.get(key);
  if (!ref) return null;
  switch (actionId) {
    case "open-workspace":
    case "archive-workspace":
      return { actionId, ref };
    case "create-agent":
      return { actionId, ref, agents };
    case "rename-workspace":
      return { actionId, ref, title: intent.title };
  }
}

function PulseSidebar({ active, navigation, theme, layout }: PluginSidebarViewProps) {
  const paseo = usePaseo();
  const { model, subscriptions } = useSnapshotSubscriptions();
  const { turnsByHost, subscriptions: turnSubscriptions } = useActiveTurnSubscriptions(model.hosts);
  const { settings, onCollapse } = useDeviceCollapse(model.hosts);
  const nowMs = useReclassificationClock();
  const [search, setSearch] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const agents = useMemo(() => mergeActiveTurns(model.agents, turnsByHost), [model.agents, turnsByHost]);
  const workspace = active.workspace;
  const tree = useMemo(() => buildSidebarTree({
    hosts: model.hosts,
    projects: model.projects,
    workspaces: model.workspaces,
    agents,
    active: { workspace: workspace ? { hostId: workspace.hostId, id: workspace.id } : null },
    settings,
    search,
    nowMs,
  }), [model, agents, workspace, settings, search, nowMs]);

  const latest = useRef({ model, agents, paseo, navigation });
  const actionSequence = useRef(0);
  useLayoutEffect(() => {
    latest.current = { model, agents, paseo, navigation };
  }, [model, agents, paseo, navigation]);

  const onAction = useCallback(async (intent: SidebarIntent) => {
    const sequence = ++actionSequence.current;
    const current = latest.current;
    const action = resolveAction(intent, current.model, current.agents);
    if (!action) {
      setErrorMessage("대상이 더 이상 목록에 없습니다.");
      return;
    }

    const result = await runSidebarAction({ navigation: current.navigation, paseo: current.paseo }, action);
    if (sequence === actionSequence.current) setErrorMessage(result.ok ? null : result.message);
  }, []);

  return (
    <>
      {subscriptions}
      {turnSubscriptions}
      <SidebarContent
        tree={tree}
        search={search}
        theme={theme}
        layout={layout}
        errorMessage={errorMessage}
        onSearchChange={setSearch}
        onCollapse={onCollapse}
        onAction={onAction}
      />
    </>
  );
}

export default function contribute(client: PluginClientContext) {
  return client.addSidebarView({ id: "pulse-sidebar", title: "펄스 사이드바", Component: PulseSidebar });
}
