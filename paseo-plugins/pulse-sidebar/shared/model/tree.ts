import { getProjectActivity, getWorkspaceActivity } from "./activity.ts";
import { getCollapseState } from "./collapse.ts";
import type { CollapseState, CollapseTarget } from "./collapse.ts";
import { getProjectTileColor, getProjectTileInitial, type ProjectAvatar } from "./project-avatar.ts";
import { compileNameSearch } from "./search.ts";
import type { NameMatch, NameMatcher } from "./search.ts";
import { compareProjects, compareWorkspaces } from "./sorting.ts";
import { collectProjectStatuses, resolveWorkspaceStatus } from "./status.ts";
import type { StatusIndicator } from "./status.ts";
import type {
  ActivityGroup, Agent, Host, HostedIdentity, Project, SidebarInput, Workspace,
} from "./types.ts";

interface HostRowBase {
  readonly id: string;
  readonly name: string;
  readonly groups: readonly GroupRow[];
}

export type HostRow = HostRowBase & (
  | ({ readonly isOnline: true; readonly canCollapse: true } & CollapseState)
  | { readonly isOnline: false; readonly canCollapse: false }
);

export interface GroupRow extends CollapseState {
  readonly group: ActivityGroup;
  readonly count: number;
  readonly projects: readonly ProjectRow[];
}

export interface ProjectRow extends HostedIdentity, CollapseState {
  readonly name: string;
  readonly avatar: ProjectAvatar;
  readonly match: NameMatch | null;
  readonly isRunning: boolean;
  readonly statusCollection: readonly StatusIndicator[];
  readonly workspaces: readonly WorkspaceRow[];
}

export interface WorkspaceRow extends HostedIdentity {
  readonly name: string;
  readonly match: NameMatch | null;
  readonly isRunning: boolean;
  readonly isSelected: boolean;
  readonly hasAgents: boolean;
  readonly status: StatusIndicator | null;
}

interface TreeContext {
  readonly input: SidebarInput;
  readonly search: NameMatcher | null;
  readonly projectsByHost: ReadonlyMap<string, Project[]>;
  readonly workspacesByProject: ReadonlyMap<string, Workspace[]>;
  readonly agentsByWorkspace: ReadonlyMap<string, Agent[]>;
}

const GROUP_ORDER: readonly ActivityGroup[] = ["active", "inactive"];

function indexBy<T>(items: readonly T[], getKey: (item: T) => string): Map<string, T[]> {
  const index = new Map<string, T[]>();
  for (const item of items) {
    const key = getKey(item);
    const bucket = index.get(key);
    if (bucket) bucket.push(item);
    else index.set(key, [item]);
  }
  return index;
}

function hostedKey(hostId: string, id: string): string {
  return JSON.stringify([hostId, id]);
}

function rowCollapse(context: TreeContext, target: CollapseTarget): CollapseState {
  const state = getCollapseState(context.input.settings, target);
  return context.search ? { ...state, collapsed: false } : state;
}

function buildProject(
  project: Project,
  context: TreeContext,
): { group: ActivityGroup; row: ProjectRow } | null {
  const { hostId, id, name } = project;
  const { nowMs, active } = context.input;
  const match = context.search?.(name) ?? null;
  const workspaces = context.workspacesByProject.get(hostedKey(hostId, id)) ?? [];
  const sortedWorkspaces = [...workspaces].sort(compareWorkspaces);
  const activities = sortedWorkspaces.map((workspace) => {
    const agents = context.agentsByWorkspace.get(hostedKey(hostId, workspace.id)) ?? [];
    return { workspace, agents, activity: getWorkspaceActivity(workspace, agents, nowMs) };
  });

  const workspaceRows: WorkspaceRow[] = [];
  for (const { workspace, agents, activity } of activities) {
    const workspaceMatch = context.search?.(workspace.name) ?? null;
    if (context.search && !match && !workspaceMatch) continue;
    const isSelected = active.workspace?.hostId === hostId && active.workspace.id === workspace.id;
    workspaceRows.push({
      hostId,
      id: workspace.id,
      name: workspace.name,
      match: workspaceMatch,
      isRunning: activity.isRunning,
      isSelected,
      hasAgents: agents.length > 0,
      status: resolveWorkspaceStatus(agents, { isSelected }),
    });
  }
  if (context.search && !match && workspaceRows.length === 0) return null;

  const { group, isRunning } = getProjectActivity(activities.map(({ activity }) => activity), nowMs);
  const collapse = rowCollapse(context, { kind: "project", hostId, projectId: id });
  return {
    group,
    row: {
      hostId,
      id,
      name,
      avatar: { color: getProjectTileColor(name), initial: getProjectTileInitial(name) },
      match,
      ...collapse,
      isRunning,
      statusCollection: collapse.collapsed
        ? collectProjectStatuses(workspaceRows.map((row) => row.status))
        : [],
      workspaces: workspaceRows,
    },
  };
}

function buildHost(host: Host, context: TreeContext): HostRow | null {
  if (host.status !== "online") {
    if (context.search) return null;
    return { id: host.id, name: host.name, isOnline: false, canCollapse: false, groups: [] };
  }

  const projects = context.projectsByHost.get(host.id) ?? [];
  const projectsByGroup: Record<ActivityGroup, ProjectRow[]> = { active: [], inactive: [] };
  for (const project of [...projects].sort(compareProjects)) {
    const result = buildProject(project, context);
    if (result) projectsByGroup[result.group].push(result.row);
  }

  const groups: GroupRow[] = [];
  for (const group of GROUP_ORDER) {
    const rows = projectsByGroup[group];
    if (rows.length === 0) continue;
    groups.push({
      group,
      ...rowCollapse(context, { kind: "group", hostId: host.id, group }),
      count: rows.length,
      projects: rows,
    });
  }
  if (context.search && groups.length === 0) return null;

  return {
    id: host.id,
    name: host.name,
    isOnline: true,
    canCollapse: true,
    ...rowCollapse(context, { kind: "host", hostId: host.id }),
    groups,
  };
}

export function buildSidebarTree(input: SidebarInput): HostRow[] {
  const context: TreeContext = {
    input,
    search: compileNameSearch(input.search),
    projectsByHost: indexBy(input.projects, ({ hostId }) => hostId),
    workspacesByProject: indexBy(input.workspaces, ({ hostId, projectId }) =>
      hostedKey(hostId, projectId),
    ),
    agentsByWorkspace: indexBy(input.agents, ({ hostId, workspaceId }) =>
      hostedKey(hostId, workspaceId),
    ),
  };

  const hosts: HostRow[] = [];
  for (const host of input.hosts) {
    const row = buildHost(host, context);
    if (row) hosts.push(row);
  }
  return hosts;
}
