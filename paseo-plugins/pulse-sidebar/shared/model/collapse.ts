import type { ActivityGroup, CollapseDocument, SettingsState } from "./types.ts";

export type CollapseTarget = { readonly hostId: string } & (
  | { readonly kind: "host" }
  | { readonly kind: "group"; readonly group: ActivityGroup }
  | { readonly kind: "project"; readonly projectId: string }
);

export interface CollapseState {
  readonly collapseKey: string;
  readonly collapsed: boolean;
}

export function getCollapseState(settings: SettingsState, target: CollapseTarget): CollapseState {
  const keyParts = [target.kind, target.hostId];
  if (target.kind === "group") keyParts.push(target.group);
  if (target.kind === "project") keyParts.push(target.projectId);

  const collapseKey = JSON.stringify(keyParts);
  const defaultCollapsed = target.kind === "group" && target.group === "inactive";
  const collapsed = settings.status === "ready"
    ? settings.values[collapseKey] ?? defaultCollapsed
    : defaultCollapsed;
  return { collapseKey, collapsed };
}

export function getCollapseSaveArgs(
  settings: SettingsState,
  collapseKey: string,
  collapsed: boolean,
): [values: CollapseDocument, revision: string] | null {
  if (settings.status !== "ready") return null;
  return [{ ...settings.values, [collapseKey]: collapsed }, settings.revision];
}
