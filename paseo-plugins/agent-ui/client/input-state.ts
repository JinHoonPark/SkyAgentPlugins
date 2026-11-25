import { display, pathParts, type Component, type Json } from "../shared/a2ui.ts";
import { updateData, type Surface } from "../shared/timeline.ts";

export type InputPart = Extract<Component, { component: "ChoicePicker" | "CheckBox" | "TextField" }>;
type Binding = { "@path": string };
type InputValue = string | boolean | string[];
type Location = { key: string; scope: string[]; part: InputPart };
type Edit = { path?: string; parentDepth?: number; base: Json | undefined; value: InputValue };
type Edits = ReadonlyMap<string, Edit>;
const emptyEdits: Edits = new Map();
type Delivery = {
  seqEnd: number;
  status: "sending" | "sent" | "pending" | "uncertain" | "answered";
  message?: string;
};
type Draft = { edits: Edits; delivery?: Delivery };
const emptyDraft: Draft = { edits: emptyEdits };

export function resolvePath(path: string, scope: string[]) {
  return path.startsWith("/") ? pathParts(path) : [...scope, ...pathParts(path)];
}

function pointer(keys: string[]) {
  return "/" + keys.map(key => key.replace(/~/g, "~0").replace(/\//g, "~1")).join("/");
}

export function readValue(data: Json, keys: string[]): Json | undefined {
  let node = data;
  for (const key of keys) {
    if (node === null || typeof node !== "object" || !Object.hasOwn(node, key)) return undefined;
    node = (node as Record<string, Json>)[key];
  }
  return node ?? undefined;
}

export function boundText(value: string | Binding, data: Json, scope: string[]) {
  return display(typeof value === "string" ? value : { "@path": pointer(resolvePath(value["@path"], scope)) }, data);
}

export function isInput(part: Component): part is InputPart {
  return part.component === "ChoicePicker" || part.component === "TextField" || part.component === "CheckBox";
}

function inputPath(location: Location) {
  const { value } = location.part;
  return value && typeof value === "object" && "@path" in value ? pointer(resolvePath(value["@path"], location.scope)) : undefined;
}

function sameValue(a: Json | undefined, b: Json | undefined) {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

function parentDepth(data: Json, keys: string[]) {
  let depth = 0;
  let node = data;
  for (const key of keys.slice(0, -1)) {
    if (node === null || typeof node !== "object" || !Object.hasOwn(node, key)) break;
    node = (node as Record<string, Json>)[key];
    if (node == null) break;
    depth++;
  }
  return depth;
}

function bindingMatches(edit: Edit, data: Json, keys: string[]) {
  return edit.parentDepth === parentDepth(data, keys) && sameValue(edit.base, readValue(data, keys));
}

export function editValue(edits: Edits, surface: Surface, location: Location, value: InputValue): Edits {
  const path = inputPath(location);
  const key = path === undefined ? location.key : path;
  const keys = path === undefined ? undefined : pathParts(path);
  const base = keys ? readValue(surface.data, keys) : location.part.value;
  return new Map(edits).set(key, { path, base, value, parentDepth: keys ? parentDepth(surface.data, keys) : undefined });
}

export function mergeBindings(surface: Surface, edits: Edits): Surface {
  let merged = surface;
  for (const edit of edits.values()) {
    if (edit.path === undefined || !bindingMatches(edit, surface.data, pathParts(edit.path))) continue;
    const data = updateData(merged.data, edit.path, edit.value);
    if (data !== undefined) merged = { ...merged, data };
  }
  return merged;
}

export function readInput(location: Location, surface: Surface, data: Json, edits: Edits) {
  const path = inputPath(location);
  const edit = edits.get(path ?? location.key);
  if (path !== undefined) {
    const keys = pathParts(path);
    return { value: readValue(data, keys), edited: !!edit && bindingMatches(edit, surface.data, keys) };
  }
  const edited = !!edit && sameValue(edit.base, location.part.value);
  const value = edited ? edit.value : location.part.value;
  return { value, edited };
}

export function createInputStore() {
  const drafts = new Map<string, Draft>();
  const listeners = new Map<string, Set<() => void>>();
  return {
    read: (key: string) => drafts.get(key) ?? emptyDraft,
    write(key: string, draft: Draft) {
      drafts.set(key, draft);
      for (const notify of listeners.get(key) ?? []) notify();
    },
    subscribe(key: string, notify: () => void) {
      const group = listeners.get(key) ?? new Set();
      group.add(notify);
      listeners.set(key, group);
      return () => {
        group.delete(notify);
        if (!group.size) listeners.delete(key);
      };
    },
    remove(key: string) {
      if (drafts.delete(key)) for (const notify of listeners.get(key) ?? []) notify();
    },
    close() {
      drafts.clear();
      listeners.clear();
    },
  };
}

export type { Edits, InputValue };
