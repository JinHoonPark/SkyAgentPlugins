import type { z } from "zod";
import { surfaceIdOf, pathParts, type A2uiInput, type Component, type Json, type Message } from "../shared/a2ui.ts";

export type Surface = { components: Component[]; data: Json };
function applyMessage(surface: Surface | null | undefined, message: Message): Surface | null | undefined {
  if ("createSurface" in message) return { components: message.createSurface.components, data: message.createSurface.dataModel };
  if ("deleteSurface" in message || !surface) return null;
  if ("updateComponents" in message) {
    const parts = new Map(surface.components.map(part => [part.id, part]));
    for (const part of message.updateComponents.components) parts.set(part.id, part);
    return { ...surface, components: [...parts.values()] };
  }
  const { path, value } = message.updateDataModel;
  const keys = pathParts(path ?? "");
  const set = (node: Json, index: number): Json | undefined => {
    if (index >= keys.length) return value;
    const key = keys[index];
    if (Array.isArray(node)) {
      if (!/^(0|[1-9]\d*)$/.test(key)) return undefined;
      if (Number(key) > node.length) return value === null ? node : undefined;
    }
    const copy = Array.isArray(node) ? node.slice() : node !== null && typeof node === "object" ? { ...node } : {};
    const fields = copy as Record<string, Json>;
    const existing = Object.hasOwn(fields, key);
    if (value === null && !existing) return node;
    if (value === null && index === keys.length - 1) {
      if (Array.isArray(copy)) copy[Number(key)] = null;
      else delete fields[key];
    } else {
      const child = set(existing ? fields[key] : null, index + 1);
      if (child === undefined) return undefined;
      if (value === null && child === fields[key]) return node;
      Object.defineProperty(copy, key, { value: child, enumerable: true, writable: true, configurable: true });
    }
    return copy;
  };
  const data = set(surface.data, 0);
  return data === undefined ? undefined : { ...surface, data };
}

export function schemaErrors(raw: unknown, issues: z.ZodIssue[]): string[] {
  function valueAt(keys: PropertyKey[]) {
    return keys.reduce<unknown>((value, key) => typeof value === "object" && value !== null && Object.hasOwn(value, key)
      ? (value as Record<PropertyKey, unknown>)[key] : undefined, raw);
  }
  function describe(issue: z.ZodIssue, outer: PropertyKey[] = []): string[] {
    const keys = [...outer, ...issue.path];
    const path = keys.map((key, index) => typeof key === "number" ? "[" + key + "]" : (index ? "." : "") + String(key)).join("") || "messages";
    const value = valueAt(keys);
    if (value === undefined && (issue.code === "invalid_type" || issue.code === "invalid_union")) {
      const parent = keys.at(-2) === "action" && keys.at(-1) === "event" ? valueAt(keys.slice(0, -1)) : null;
      if (parent && typeof parent === "object" && (Object.hasOwn(parent, "url") || Object.hasOwn(parent, "functionCall"))) return [];
      return [path + ": 필수 속성이 없다"];
    }
    if (issue.code === "invalid_union") {
      if (value && typeof value === "object" && Object.hasOwn(value, "@call")) {
        if (keys.at(-1) === "condition" && valueAt([...keys, "@call"]) === "required") {
          return issue.errors[1].flatMap(inner => describe(inner, keys));
        }
        return [path + ".@call: 함수 required만 허용한다"];
      }
      if (value && typeof value === "object" && Object.hasOwn(value, "path") &&
          issue.errors.some(branch => branch.some(inner => inner.path[0] === "@path"))) {
        return [path + ": 경로 바인딩에는 @path가 필요하다"];
      }
      if (keys.at(-1) === "component") return [path + ": 지원하지 않는 부품 " + JSON.stringify(value)];
      const messageNames = ["createSurface", "updateComponents", "updateDataModel", "deleteSurface"];
      if (keys.length === 2 && keys[0] === "messages" && value && typeof value === "object") {
        const choice = messageNames.findIndex((key) => Object.hasOwn(value, key));
        if (choice >= 0 && issue.errors[choice]?.length) return issue.errors[choice].flatMap((inner) => describe(inner, keys));
        return Object.keys(value).filter(key => key !== "version").map(key =>
          path + "." + key + ": 지원하지 않는 메시지 종류다"
        ).concat(Object.keys(value).every(key => key === "version") ? [path + ": 지원하는 메시지 키가 필요하다"] : []);
      }
    }
    if (issue.code === "unrecognized_keys") return issue.keys.map(key => {
      if (keys.at(-1) === "action" && key === "url") return path + ".url: URL 열기는 지원하지 않는다";
      if (keys.at(-1) === "action" && key === "functionCall") {
        const name = valueAt([...keys, key, "@call"]);
        if (name === "openUrl") return path + ".functionCall.@call: URL 열기는 지원하지 않는다";
        if (typeof name === "string") return path + ".functionCall.@call: 버튼 안의 함수 호출은 지원하지 않는다";
      }
      return path + "." + key + ": 지원하지 않는 속성이다";
    });
    if (issue.code === "invalid_value") return [path + ": 허용값 " + issue.values.join(", ") + " 중 하나가 필요하다 (" + JSON.stringify(value) + ")"];
    return [path + ": " + issue.message];
  }
  return issues.flatMap((issue) => describe(issue));
}

export function validate(input: A2uiInput, previous: Map<string, Surface | null>) {
  const surfaceId = surfaceIdOf(input.messages[0]);
  const errors: string[] = [];
  let surface = previous.get(surfaceId);
  let created = false;
  if (Buffer.byteLength(JSON.stringify(input)) > 65536) errors.push("messages: 직렬화가 64 KiB를 넘는다");
  for (const [index, message] of input.messages.entries()) {
    const prefix = "messages[" + index + "].";
    const kind = "createSurface" in message ? "createSurface" : "updateComponents" in message ? "updateComponents" : "updateDataModel" in message ? "updateDataModel" : "deleteSurface";
    if (surfaceIdOf(message) !== surfaceId) {
      errors.push(prefix + kind + ".surfaceId: 한 호출에 같은 ID만 사용한다");
      continue;
    }
    if ("createSurface" in message) {
      if (created || previous.has(surfaceId)) errors.push(prefix + "createSurface.surfaceId: 이미 만든 UI ID다");
      created = true;
    } else if (!surface) {
      errors.push(prefix + kind + ".surfaceId: 아직 생성되지 않았거나 삭제된 UI다");
    }
    const partChange = "createSurface" in message ? "createSurface" : "updateComponents" in message ? "updateComponents" : null;
    const modified = "createSurface" in message ? message.createSurface.components : "updateComponents" in message ? message.updateComponents.components : [];
    const partIds = new Set<string>();
    for (const [partIndex, part] of modified.entries()) {
      const field = prefix + partChange + ".components[" + partIndex + "]";
      if (partIds.has(part.id)) errors.push(field + ".id: 부품 ID가 중복된다");
      partIds.add(part.id);
      const inspect = (value: unknown, path: string) => {
        if (!value || typeof value !== "object") return;
        for (const [key, nested] of Object.entries(value)) {
          const next = Array.isArray(value) ? path + "[" + key + "]" : path + "." + key;
          if (key === "@call" && nested !== "required") errors.push(next + ": 함수 required만 허용한다");
          inspect(nested, next);
        }
      };
      inspect(part, field);
      if (part.component === "Button" && part.action.event.name === "openUrl") errors.push(field + ".action.event.name: URL 열기는 지원하지 않는다");
    }
    const updated = applyMessage(surface, message);
    if (updated === undefined) {
      errors.push(prefix + "updateDataModel.path: 배열의 유효한 원소 위치가 필요하다");
      continue;
    }
    surface = updated;
    if (surface && partChange) {
      const existing = new Set(surface.components.map((part) => part.id));
      if (!existing.has("root")) errors.push(prefix + partChange + ".components: root 부품이 없다");
      for (const [partIndex, part] of modified.entries()) {
        const field = prefix + partChange + ".components[" + partIndex + "]";
        if ("child" in part && !existing.has(part.child)) errors.push(field + ".child: 존재하지 않는 ID " + part.child);
        if ("children" in part) {
          const children = Array.isArray(part.children) ? part.children : [part.children.componentId];
          children.forEach((id, childIndex) => {
            const childPath = Array.isArray(part.children) ? "[" + childIndex + "]" : ".componentId";
            if (!existing.has(id)) errors.push(field + ".children" + childPath + ": 존재하지 않는 ID " + id);
          });
        }
      }
    }
    if (surface) {
      const parts = new Map(surface.components.map(part => [part.id, part]));
      const visiting = new Set<string>();
      const visited = new Set<string>();
      const visit = (id: string) => {
        if (visiting.has(id)) { errors.push(prefix + kind + ".components: 순환 참조 " + id); return; }
        if (visited.has(id) || !parts.has(id)) return;
        visiting.add(id);
        const part = parts.get(id)!;
        const children = "child" in part ? [part.child] : "children" in part ? Array.isArray(part.children) ? part.children : [part.children.componentId] : [];
        for (const child of children) visit(child);
        visiting.delete(id); visited.add(id);
      };
      if (partChange) for (const id of parts.keys()) visit(id);
      const data = surface.data;
      if (data && typeof data === "object" && !Array.isArray(data) && Object.hasOwn(data, "recommended")) {
        const field = (id?: string, property = "options") => {
          const suffix = id === undefined ? "" : "." + id;
          if ("createSurface" in message) return prefix + "createSurface.dataModel.recommended" + suffix;
          if ("updateDataModel" in message) {
            const keys = pathParts(message.updateDataModel.path ?? "");
            const base = prefix + "updateDataModel.value";
            if (keys.length === 0) return base + ".recommended" + suffix;
            return keys.length === 1 && keys[0] === "recommended" ? base + suffix : base;
          }
          const index = modified.findIndex(part => part.id === id);
          const base = prefix + "updateComponents.components";
          return index < 0 ? base : base + "[" + index + "]." + property;
        };
        const recommended = data.recommended;
        if (!recommended || typeof recommended !== "object" || Array.isArray(recommended)) errors.push(field() + ": 객체가 필요하다");
        else for (const [id, value] of Object.entries(recommended)) {
          const part = parts.get(id);
          if (!part || part.component !== "ChoicePicker") errors.push(field(id, "component") + ": ChoicePicker가 없다");
          else if (!part.options.some(option => option.value === value)) errors.push(field(id) + ": 선택지 값이 아니다");
        }
      }
    }
  }
  return { surfaceId, surface: errors.length ? previous.get(surfaceId) : surface, errors };
}

export function cardErrors(input: A2uiInput): string[] { return validate(input, new Map()).errors; }
