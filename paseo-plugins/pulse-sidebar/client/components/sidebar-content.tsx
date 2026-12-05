import { useRef, useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { getProjectMenu, getWorkspaceMenu, type MenuActionId } from "../../shared/model/menus.ts";
import type { HostRow as HostModel, ProjectRow as ProjectModel, WorkspaceRow as WorkspaceModel } from "../../shared/model/tree.ts";
import type { HostedIdentity } from "../../shared/model/types.ts";
import { useMotionClock } from "../motion/clock.ts";
import type { SidebarColors } from "../theme.ts";
import { EmptySearch } from "./empty-search.tsx";
import { GroupRow } from "./group-row.tsx";
import { HostRow, type HostDetails } from "./host-row.tsx";
import { ProjectRow } from "./project-row.tsx";
import { RowMenu } from "./row-menu.tsx";
import { SearchInput } from "./search-input.tsx";
import { webKeyProps } from "./web-keyboard.ts";
import { WorkspaceRow } from "./workspace-row.tsx";

type ProjectAction = Extract<MenuActionId, "create-workspace" | "configure-workspace">;
type WorkspaceAction = Extract<MenuActionId, "open-workspace" | "create-agent" | "archive-workspace">;

export type SidebarIntent =
  | (HostedIdentity & { readonly actionId: ProjectAction | WorkspaceAction })
  | (HostedIdentity & { readonly actionId: "rename-workspace"; readonly title: string });

export interface SidebarContentProps {
  readonly tree: readonly HostModel[];
  readonly search: string;
  readonly theme: { readonly colors: SidebarColors };
  readonly layout: { readonly compact: boolean };
  readonly hostDetails?: ReadonlyMap<string, HostDetails>;
  readonly errorMessage?: string | null;
  readonly onSearchChange: (search: string) => void;
  readonly onCollapse: (collapseKey: string, collapsed: boolean, hostId: string) => void;
  readonly onAction: (intent: SidebarIntent) => void;
}

type MenuTarget = HostedIdentity & { kind: "project" | "workspace" };
type OpenMenu = { kind: "project"; row: ProjectModel } | { kind: "workspace"; row: WorkspaceModel };

function sameIdentity(left: HostedIdentity | null, right: HostedIdentity): boolean {
  return left?.hostId === right.hostId && left.id === right.id;
}

function findOpenMenu(tree: readonly HostModel[], target: MenuTarget | null): OpenMenu | null {
  if (!target) return null;
  const host = tree.find((row) => row.id === target.hostId);
  if (!host?.isOnline || host.collapsed) return null;
  for (const group of host.groups) {
    if (group.collapsed) continue;
    for (const project of group.projects) {
      if (target.kind === "project" && project.id === target.id) return { kind: "project", row: project };
      if (target.kind === "workspace" && !project.collapsed) {
        const workspace = project.workspaces.find((row) => row.id === target.id);
        if (workspace) return { kind: "workspace", row: workspace };
      }
    }
  }
  return null;
}

export function SidebarContent({
  tree, search, theme: { colors }, layout: { compact }, hostDetails, errorMessage,
  onSearchChange, onCollapse, onAction,
}: SidebarContentProps) {
  const clock = useMotionClock();
  const searchInput = useRef<TextInput>(null);
  const [menuTarget, setMenuTarget] = useState<MenuTarget | null>(null);
  const [editing, setEditing] = useState<HostedIdentity | null>(null);
  const menu = findOpenMenu(tree, menuTarget);

  function selectMenu(activeMenu: OpenMenu, actionId: MenuActionId) {
    setMenuTarget(null);
    const { hostId, id } = activeMenu.row;
    switch (actionId) {
      case "toggle-project":
        if (activeMenu.kind === "project") onCollapse(activeMenu.row.collapseKey, !activeMenu.row.collapsed, hostId);
        break;
      case "rename-workspace":
        setEditing({ hostId, id });
        break;
      default:
        onAction({ actionId, hostId, id });
    }
  }

  function renderWorkspace(row: WorkspaceModel) {
    const { hostId, id } = row;
    return (
      <WorkspaceRow
        key={id}
        row={row}
        colors={colors}
        clock={clock}
        compact={compact}
        menuOpen={menu?.kind === "workspace" && sameIdentity(menu.row, row)}
        onOpen={() => onAction({ actionId: "open-workspace", hostId, id })}
        onOpenMenu={() => setMenuTarget({ kind: "workspace", hostId, id })}
        rename={sameIdentity(editing, row) ? {
          onConfirm: (title) => {
            setEditing(null);
            onAction({ actionId: "rename-workspace", hostId, id, title });
          },
          onCancel: () => setEditing(null),
        } : undefined}
      />
    );
  }

  function renderProject(row: ProjectModel) {
    const { id, hostId } = row;
    return (
      <ProjectRow
        key={id}
        row={row}
        colors={colors}
        clock={clock}
        compact={compact}
        menuOpen={menu?.kind === "project" && sameIdentity(menu.row, row)}
        onToggle={() => onCollapse(row.collapseKey, !row.collapsed, hostId)}
        onCreate={() => onAction({ actionId: "create-workspace", hostId, id })}
        onOpenMenu={() => setMenuTarget({ kind: "project", hostId, id })}
      >
        {row.workspaces.map(renderWorkspace)}
      </ProjectRow>
    );
  }

  return (
    <View
      tabIndex={-1}
      style={{ flex: 1, minHeight: 0, position: "relative", backgroundColor: colors.surface0 }}
      {...webKeyProps((event) => {
        if (event.key === "/" && !menu && !event.altKey && !event.ctrlKey && !event.metaKey && !event.nativeEvent?.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          searchInput.current?.focus();
        }
      })}
    >
      <SearchInput value={search} colors={colors} onChange={onSearchChange} inputRef={searchInput} />
      {errorMessage && (
        <Text accessibilityRole="alert" style={{ fontSize: 12, color: colors.statusDanger, paddingHorizontal: 10, paddingBottom: 4 }}>
          {errorMessage}
        </Text>
      )}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ gap: 12, paddingBottom: 16 }}
        keyboardShouldPersistTaps="handled"
      >
        {tree.length === 0 && <EmptySearch query={search} colors={colors} />}
        {tree.map((row) => (
          <HostRow
            key={row.id}
            row={row}
            details={hostDetails?.get(row.id)}
            colors={colors}
            onToggle={row.canCollapse ? () => onCollapse(row.collapseKey, !row.collapsed, row.id) : undefined}
          >
            {row.groups.map((group) => (
              <GroupRow
                key={group.group}
                row={group}
                colors={colors}
                onToggle={() => onCollapse(group.collapseKey, !group.collapsed, row.id)}
              >
                {group.projects.map(renderProject)}
              </GroupRow>
            ))}
          </HostRow>
        ))}
      </ScrollView>
      {menu && (
        <RowMenu
          key={JSON.stringify([menu.kind, menu.row.hostId, menu.row.id])}
          title={menu.row.name}
          items={menu.kind === "project" ? getProjectMenu(menu.row.collapsed) : getWorkspaceMenu(menu.row.hasAgents)}
          colors={colors}
          onSelect={(actionId) => selectMenu(menu, actionId)}
          onClose={() => setMenuTarget(null)}
        />
      )}
    </View>
  );
}
