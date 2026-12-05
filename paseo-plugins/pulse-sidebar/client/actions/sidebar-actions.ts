import type {
  PluginPaseoApi, PluginSidebarViewProps, ProjectRef, WorkspaceRef,
} from "@getpaseo/plugin/client";
import type { MenuActionId } from "../../shared/model/menus.ts";
import type { Agent } from "../../shared/model/types.ts";

interface SidebarActionDependencies {
  readonly navigation: PluginSidebarViewProps["navigation"];
  readonly paseo: PluginPaseoApi;
}

export type SidebarAction =
  | { actionId: Extract<MenuActionId, "create-workspace" | "configure-workspace">; ref: ProjectRef }
  | { actionId: Extract<MenuActionId, "open-workspace" | "archive-workspace">; ref: WorkspaceRef }
  | { actionId: Extract<MenuActionId, "create-agent">; ref: WorkspaceRef; agents: readonly Agent[] }
  | { actionId: Extract<MenuActionId, "rename-workspace">; ref: WorkspaceRef; title: string };

export type SidebarActionResult = { ok: true } | { ok: false; message: string };

const errorMessages: Record<SidebarAction["actionId"], string> = {
  "open-workspace": "워크스페이스를 열지 못했습니다.",
  "configure-workspace": "워크스페이스 설정을 열지 못했습니다.",
  "create-workspace": "워크스페이스를 만들지 못했습니다.",
  "create-agent": "에이전트를 만들지 못했습니다.",
  "rename-workspace": "이름을 변경하지 못했습니다.",
  "archive-workspace": "워크스페이스를 보관하지 못했습니다.",
};

function latestAgent(ref: WorkspaceRef, agents: readonly Agent[]): Agent | undefined {
  let latest: Agent | undefined;
  let latestAt = -Infinity;
  for (const agent of agents) {
    if (agent.hostId !== ref.hostId || agent.workspaceId !== ref.id) continue;
    const activityAt = Date.parse(agent.lastActivityAt);
    if (activityAt > latestAt) {
      latest = agent;
      latestAt = activityAt;
    }
  }
  return latest;
}

function reportFailure(actionId: SidebarAction["actionId"], diagnostic: unknown): SidebarActionResult {
  console.error(`[pulse-sidebar] ${actionId}`, diagnostic);
  return { ok: false, message: errorMessages[actionId] };
}

export async function runSidebarAction(
  { navigation, paseo }: SidebarActionDependencies,
  action: SidebarAction,
): Promise<SidebarActionResult> {
  try {
    switch (action.actionId) {
      case "open-workspace":
        navigation.openWorkspace(action.ref);
        break;
      case "configure-workspace":
        navigation.openProject(action.ref);
        break;
      case "create-workspace":
        await paseo.projects.ref(action.ref).createWorkspace();
        break;
      case "create-agent": {
        const agent = latestAgent(action.ref, action.agents);
        if (!agent) return reportFailure(action.actionId, "워크스페이스에 에이전트가 없습니다.");
        await paseo.workspaces.ref(action.ref).agents.create({ config: { provider: agent.provider } });
        break;
      }
      case "rename-workspace":
        await paseo.workspaces.ref(action.ref).setTitle(action.title);
        break;
      case "archive-workspace": {
        const { error } = await paseo.workspaces.ref(action.ref).archive();
        if (error !== null) return reportFailure(action.actionId, error);
        break;
      }
    }
    return { ok: true };
  } catch (error) {
    return reportFailure(action.actionId, error);
  }
}
