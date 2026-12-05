export type MenuActionId =
  | "create-workspace"
  | "configure-workspace"
  | "toggle-project"
  | "open-workspace"
  | "create-agent"
  | "rename-workspace"
  | "archive-workspace";

export type MenuItem =
  | { readonly kind: "separator" }
  | {
      readonly kind: "action";
      readonly actionId: MenuActionId;
      readonly label: string;
      readonly icon: string;
      readonly disabled: boolean;
      readonly danger: boolean;
    };

export function getProjectMenu(collapsed: boolean): readonly MenuItem[] {
  return [
    {
      kind: "action", actionId: "create-workspace", label: "새 워크스페이스",
      icon: "Plus", disabled: false, danger: false,
    },
    {
      kind: "action", actionId: "configure-workspace", label: "설정을 골라 새 워크스페이스…",
      icon: "Settings2", disabled: false, danger: false,
    },
    { kind: "separator" },
    {
      kind: "action", actionId: "toggle-project", label: collapsed ? "펼치기" : "접기",
      icon: collapsed ? "ChevronRight" : "ChevronDown", disabled: false, danger: false,
    },
  ];
}

export function getWorkspaceMenu(hasAgents: boolean): readonly MenuItem[] {
  return [
    {
      kind: "action", actionId: "open-workspace", label: "열기",
      icon: "FolderOpen", disabled: false, danger: false,
    },
    {
      kind: "action", actionId: "create-agent", label: "새 에이전트",
      icon: "Plus", disabled: !hasAgents, danger: false,
    },
    {
      kind: "action", actionId: "rename-workspace", label: "이름 변경",
      icon: "Pencil", disabled: false, danger: false,
    },
    { kind: "separator" },
    {
      kind: "action", actionId: "archive-workspace", label: "보관",
      icon: "Archive", disabled: false, danger: true,
    },
  ];
}
