import type { z } from "zod";
import { childIds, isQuestion, messageNames, messageSchemas, pathParts, unsupportedFunctionIssues, agentUiCatalogId, agentUiComponentNames, type Component, type Json, type Surface } from "./a2ui.ts";
import { evaluateExpression, readValue, resolvePath, TemplateEvaluationError, type Scope } from "./evaluate.ts";
import type { AnswerBlock } from "./segment.ts";
import { surfaceTree, walkTree } from "./surface-tree.ts";
import { parseFlowchart } from "./flowchart.ts";
import { expressCatalog } from "./express-catalog.ts";
import { Catalog, ExpressCompiler, ExpressSyntaxError, ExpressValidationError } from "./vendor/a2ui-express.js";

export type BlockError = { ordinal: number; path: string; reason: string };
export const formatBlockError = ({ path, reason }: BlockError) => path + " — " + reason;
export type BlockResult =
  | { kind: "error"; errors: BlockError[] }
  | { kind: "create" | "update"; id: string; surface: Surface | null };

export type SurfaceChange = { surface: Surface } & (
  { componentIds: readonly string[] } | { path: readonly string[]; removedArrayItem: boolean }
);

function updateData(data: Json, keys: readonly string[], value: Json): Json | undefined {
  function set(node: Json, index: number): Json | undefined {
    if (index === keys.length) return value;
    const key = keys[index];
    if (Array.isArray(node) && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) > node.length)) return;
    const fields = node !== null && typeof node === "object" ? node as Record<string, Json> : {};
    const exists = Object.hasOwn(fields, key);
    if (value === null && !exists) return node;
    if (Array.isArray(node)) {
      const copy = node.slice();
      if (value === null && index === keys.length - 1) copy.splice(Number(key), 1);
      else {
        const child = set(exists ? fields[key] : null, index + 1);
        if (child === undefined) return;
        copy[Number(key)] = child;
      }
      return copy;
    }
    const copy = { ...fields };
    if (value === null && index === keys.length - 1) delete copy[key];
    else {
      const child = set(exists ? fields[key] : null, index + 1);
      if (child === undefined) return;
      return { ...copy, [key]: child };
    }
    return copy;
  }
  return set(data, 0);
}

function utf8Size(text: string) {
  let size = 0;
  for (let index = 0; index < text.length; index++) {
    const code = text.codePointAt(index)!;
    size += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    if (code >= 0x10000) index++;
  }
  return size;
}

function issuePath(keys: PropertyKey[]) {
  return keys.map(key => typeof key === "number" ? "[" + key + "]" : "." + String(key)).join("");
}

class ExpressBlockRuleError extends Error {
  readonly path: string;
  constructor(message: string, path = "$") {
    super(message);
    this.path = path;
  }
}

class BlockCompiler extends ExpressCompiler {
  buildSourceUnits(...args: Parameters<ExpressCompiler["buildUnits"]>) {
    return super.buildUnits(...args);
  }

  override buildUnits(...args: Parameters<ExpressCompiler["buildUnits"]>) {
    const units = this.buildSourceUnits(...args);
    const ids = new Set<string>();
    for (const unit of units) {
      if ((unit.kind === "scope" && !unit.scope.hasSurfaceDirective) || (unit.kind === "call" && !unit.scope)) {
        throw new ExpressBlockRuleError("Express 블록에 surface 선언이 필요하다.");
      }
      if (unit.kind === "scope") ids.add(unit.scope.surfaceId);
      if (unit.kind === "delete") ids.add(unit.surfaceId);
    }
    if (!ids.size) throw new ExpressBlockRuleError("Express 블록에 surface 선언이 필요하다.");
    if (ids.size > 1) throw new ExpressBlockRuleError("한 블록에서 같은 UI 식별자만 사용한다.");
    const [header, deletion] = units;
    if (units.length === 2 && header.kind === "scope" && deletion.kind === "delete" &&
        header.scope.update && header.scope.rawExtensions === undefined &&
        !Object.keys(header.scope.rawSymbols).length && !Object.keys(header.scope.dataPathAssignments).length) {
      // A ui fence needs a surface header even for a standalone deletion.
      return [deletion];
    }
    return units;
  }
}

const compiler = new BlockCompiler(Catalog.fromJson(expressCatalog, "v1.0", agentUiCatalogId), "v1.0");

function compileMessages(body: string) {
  return compiler.compile(body).map(message => {
    const payload = "createSurface" in message ? message.createSurface
      : "updateComponents" in message ? message.updateComponents : undefined;
    for (const part of payload?.components ?? []) {
      if (Object.hasOwn(part, "@catalogId")) {
        throw new ExpressBlockRuleError("부품별 catalogId는 지원하지 않는다. 화면의 통합 카탈로그를 사용한다.", part.id + ".catalogId");
      }
    }
    if ("createSurface" in message && !Object.hasOwn(message.createSurface, "dataModel")) {
      return { ...message, createSurface: { ...message.createSurface, dataModel: {} } };
    }
    return message;
  });
}

type Compilation =
  | { messages: ReturnType<typeof compileMessages>; messageBytes: number }
  | { path: string; reason: string };

const maxCachedBlocks = 1_000;
const maxCachedSourceBytes = 8 * 1024 * 1024;
const compiledBlocks = new Map<string, { compilation: Compilation; sourceBytes: number }>();
let cachedSourceBytes = 0;

function freezeTree(value: unknown): void {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const child of Object.values(value)) freezeTree(child);
  }
}

function readCompilation(body: string): Compilation {
  const cached = compiledBlocks.get(body);
  if (cached) {
    compiledBlocks.delete(body);
    compiledBlocks.set(body, cached);
    return cached.compilation;
  }

  let compilation: Compilation;
  try {
    const messages = compileMessages(body);
    const messageBytes = utf8Size(JSON.stringify(messages));
    // The validator reads these messages and Zod creates independent values for the result.
    freezeTree(messages);
    compilation = { messages, messageBytes };
  } catch (error) {
    if (error instanceof ExpressBlockRuleError) {
      compilation = { path: error.path, reason: error.message };
    } else {
      const diagnostic = error instanceof Error && error.cause instanceof ExpressSyntaxError ? error.cause : error;
      const reason = diagnostic instanceof ExpressSyntaxError ? "Express 문법이 올바르지 않다."
        : error instanceof ExpressValidationError ? "Express 부품 또는 속성을 검증할 수 없다." : "Express 블록을 컴파일할 수 없다.";
      compilation = { path: compilerErrorPath(body, diagnostic),
        reason: reason + " " + (error instanceof Error ? error.message : String(error)) };
    }
  }

  const sourceBytes = utf8Size(body);
  if (sourceBytes > maxCachedSourceBytes) return compilation;
  while (compiledBlocks.size >= maxCachedBlocks || cachedSourceBytes + sourceBytes > maxCachedSourceBytes) {
    const [oldest, entry] = compiledBlocks.entries().next().value!;
    compiledBlocks.delete(oldest);
    cachedSourceBytes -= entry.sourceBytes;
  }
  compiledBlocks.set(body, { compilation, sourceBytes });
  cachedSourceBytes += sourceBytes;
  return compilation;
}

export function isSingleExpressCreation(body: string): boolean | undefined {
  const compilation = readCompilation(body);
  if ("messages" in compilation) {
    const [message] = compilation.messages;
    return compilation.messages.length === 1 && "createSurface" in message;
  }

  // Compilation can fail before emitting messages. Inspect the parsed units
  // so an invalid creation cannot hide an additional declaration or operation.
  try {
    const statements = compiler.parseStatements(body, true);
    const units = compiler.buildSourceUnits(statements, "default_surface", [1, 0]);
    const [unit] = units;
    return units.length === 1 && unit.kind === "scope" && unit.scope.hasSurfaceDirective && !unit.scope.update;
  } catch {
    // If the structure cannot be read, keep the validator's diagnostics.
    return undefined;
  }
}

export function compileExpressBlock(body: string) {
  const compilation = readCompilation(body);
  if ("reason" in compilation) throw new Error(compilation.reason);
  return compilation.messages;
}

function compilerErrorPath(body: string, error: unknown): string {
  if (error instanceof ExpressSyntaxError) return "줄 " + error.line + ":" + error.column;
  if (!(error instanceof ExpressValidationError)) return "$";
  const enumChoice = / is not a valid enum choice for property '([^']+)' of component '([^']+)'\./.exec(error.message);
  const prop = "propName" in error && typeof error.propName === "string" ? error.propName : enumChoice?.[1];
  const component = "compName" in error && typeof error.compName === "string" ? error.compName : enumChoice?.[2];
  if (!component || !prop) return "$";
  try {
    const statements = compiler.parseStatements(body, true);
    const targets: (string | undefined)[] = [];
    const visit = (node: unknown, id?: string) => {
      if (!node || typeof node !== "object") return;
      if ("kind" in node && node.kind === "call" && "name" in node && node.name === component) {
        const kwargs = "kwargs" in node ? node.kwargs as { id?: unknown } : undefined;
        targets.push(id && (typeof kwargs?.id === "string" ? kwargs.id : id));
      }
      for (const value of Object.values(node)) visit(value);
    };
    for (const statement of statements) {
      if (statement[0] === "ASSIGN") visit(statement[2], statement[1].startsWith("$") ? undefined : statement[1]);
      else visit(statement[1]);
    }
    if (targets.length === 1 && targets[0]) return targets[0] + "." + prop;
  } catch {
    return "$";
  }
  return "$";
}

function expressErrorPath(path: string, messages: unknown[]) {
  const match = /^\$\[(\d+)\](?:\.([^.\[]+))?(.*)$/.exec(path);
  if (!match) return path;
  const [, index, key, tail] = match;
  const item = messages[Number(index)] as Partial<Record<typeof messageNames[number], {
    components?: { id?: string }[]; path?: string;
  }>>;
  const name = messageNames.find(name => name === key && item?.[name]);
  if (!name) {
    const operation = Object.keys(item ?? {}).filter(field => field !== "version");
    return operation.length === 1 ? operation[0] : "$";
  }
  const payload = item[name];
  const part = /^\.components\[(\d+)\](.*)$/.exec(tail);
  if (part) {
    const id = payload?.components?.[Number(part[1])]?.id;
    return typeof id === "string" ? id + part[2] : name;
  }
  if (name === "updateDataModel" && (tail === ".path" || tail === ".value")) {
    const pointer = payload?.path ?? "/";
    return "$" + (pointer.startsWith("/") ? pointer : "/" + pointer);
  }
  if (tail === ".dataModel") return "$/";
  return name;
}

function usesFormatString(value: Json | undefined): boolean {
  if (!value || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some(usesFormatString);
  if (value["@call"] === "formatString") return true;
  const args = value.args;
  return typeof value["@call"] === "string" && !!args && typeof args === "object" &&
    Object.values(args).some(usesFormatString);
}

function templateFields(part: Component) {
  const fields: { value: Json; path: (string | number)[]; kind?: "text" | "boolean" | "diagram" }[] = [];
  const required = (value: Json, path: (string | number)[], kind: "text" | "boolean" | "diagram" = "text") => {
    fields.push({ value, path, kind });
  };
  const check = (value: Json | undefined, ...path: (string | number)[]) => {
    if (value !== undefined && usesFormatString(value)) fields.push({ value, path });
  };

  const attrs = part["@accessibility"];
  check(attrs?.label, "@accessibility", "label");
  check(attrs?.description, "@accessibility", "description");
  check(attrs?.hidden, "@accessibility", "hidden");
  if ("@checks" in part) {
    part["@checks"]?.forEach(({ condition }, index) => check(condition, "@checks", index, "condition"));
  }
  switch (part.component) {
    case "Text":
      check(part.text, "text");
      break;
    case "CheckBox":
      check(part.label, "label");
      check(part.value, "value");
      break;
    case "ChoicePicker":
      check(part.label, "label");
      part.options.forEach(({ label }, index) => check(label, "options", index, "label"));
      break;
    case "ApprovalCard":
      required(part.question, ["question"]);
      required(part.operation, ["operation"]);
      required(part.target, ["target"]);
      required(part.reversible, ["reversible"], "boolean");
      check(part.scale, "scale");
      break;
    case "VerdictList":
      required(part.question, ["question"]);
      part.options.forEach(({ label }, i) => required(label, ["options", i, "label"]));
      part.items.forEach(({ label, description }, i) => { required(label, ["items", i, "label"]); check(description, "items", i, "description"); });
      break;
    case "ComparisonTable":
      part.targets.forEach((label, i) => required(label, ["targets", i]));
      part.rows.forEach(({ criterion, cells }, i) => {
        required(criterion, ["rows", i, "criterion"]);
        cells.forEach((cell, j) => check(cell, "rows", i, "cells", j));
      });
      break;
    case "ResultStatusList":
      check(part.title, "title");
      part.items.forEach(({ label, status, detail }, i) => {
        required(label, ["items", i, "label"]);
        required(status, ["items", i, "status"]);
        if (detail !== undefined) required(detail, ["items", i, "detail"]);
      });
      break;
    case "Diagram":
      check(part.title, "title");
      required(part.source, ["source"], "diagram");
      break;
    case "Chart":
      required(part.title, ["title"]);
      if (part.unit !== undefined) required(part.unit, ["unit"]);
      part.series.forEach(({ label }, index) => required(label, ["series", index, "label"]));
      break;
    case "StatTiles":
      check(part.title, "title");
      part.items.forEach(({ value, label, delta }, index) => {
        required(value, ["items", index, "value"]);
        required(label, ["items", index, "label"]);
        if (delta !== undefined) required(delta, ["items", index, "delta"]);
      });
      break;
    case "Steps":
      check(part.title, "title");
      part.items.forEach(({ label, detail }, index) => {
        required(label, ["items", index, "label"]);
        if (detail !== undefined) required(detail, ["items", index, "detail"]);
      });
      break;
    case "MessageDigest":
      check(part.title, "title");
      if (part.footer !== undefined) required(part.footer, ["footer"]);
      for (const [key, entries] of [["items", part.items], ["references", part.references]] as const) {
        entries?.forEach((entry, index) => {
          for (const [field, value] of Object.entries(entry)) {
            if (field !== "kind" && field !== "url" && value !== undefined) required(value, [key, index, field]);
          }
        });
      }
      break;
    case "Button":
      check(part.action.event.userMessage, "action", "event", "userMessage");
      for (const [key, value] of Object.entries(part.action.event.context ?? {})) {
        check(value, "action", "event", "context", key);
      }
      break;
  }

  return fields;
}

function isInteractive(part: Component) {
  return part.component === "Button" || part.component === "CheckBox" || isQuestion(part);
}

function inspectTemplates(surface: Surface, report: (id: string, path: (string | number)[], reason: string) => void) {
  const fieldsById = new Map<string, ReturnType<typeof templateFields>>();
  for (const part of surface.components) {
    const fields = templateFields(part);
    if (fields.length) fieldsById.set(part.id, fields);
  }
  if (!fieldsById.size) return;

  const parts = new Map(surface.components.map(part => [part.id, part]));
  const pending: { id: string; scope: Scope }[] = [{ id: "root", scope: [] }];
  const visited = new Set<string>();
  while (pending.length) {
    const { id, scope } = pending.pop()!;
    const part = parts.get(id);
    const key = JSON.stringify([id, scope]);
    if (!part || visited.has(key)) continue;
    visited.add(key);
    for (const { value, path, kind } of fieldsById.get(id) ?? []) {
      try {
        const evaluated = evaluateExpression(value, surface.data, scope);
        if ((kind === "text" || kind === "diagram") && (typeof evaluated !== "string" || !evaluated.trim())) {
          report(id, path, "비어 있지 않은 문구가 필요하다.");
        } else if (kind === "diagram" && typeof evaluated === "string") {
          try { parseFlowchart(evaluated); }
          catch (error) { report(id, path, error instanceof Error ? error.message : "순서도 구문이 올바르지 않다."); }
        }
        if (kind === "boolean" && typeof evaluated !== "boolean") report(id, path, "참 또는 거짓이 필요하다.");
      } catch (error) {
        if (!(error instanceof TemplateEvaluationError)) throw error;
        report(id, [...path, ...error.path], error.message);
      }
    }

    if ("children" in part && !Array.isArray(part.children)) {
      const { componentId, path } = part.children;
      const parent = resolvePath(path, scope);
      const items = readValue(surface.data, parent);
      if (Array.isArray(items)) {
        for (let index = items.length - 1; index >= 0; index--) {
          pending.push({ id: componentId, scope: [...parent, String(index)] });
        }
      }
    } else {
      for (const child of childIds(part).slice().reverse()) pending.push({ id: child, scope });
    }
  }
}

export function validateBlock(block: AnswerBlock, known: ReadonlyMap<string, Surface | null>,
  onChanges?: (changes: readonly SurfaceChange[]) => void): BlockResult {
  const applied: SurfaceChange[] | undefined = onChanges ? [] : undefined;
  const errors: BlockError[] = [];
  const error = (path: string, reason: string) => errors.push({ ordinal: block.ordinal, path, reason });
  const fail = (path: string, reason: string): BlockResult => {
    error(path, reason);
    return { kind: "error", errors };
  };
  if (!block.closed) return fail("$", "UI 블록 펜스가 닫히지 않았다.");
  const express = block.format === "express";
  let raw: unknown;
  let messageBytes: number | undefined;
  if (express) {
    const compilation = readCompilation(block.body);
    if ("reason" in compilation) return fail(compilation.path, compilation.reason);
    raw = compilation.messages;
    messageBytes = compilation.messageBytes;
  } else {
    try { raw = JSON.parse(block.body); } catch { return fail("$", "JSON 문법이 올바르지 않다."); }
  }
  if (!Array.isArray(raw) || !raw.length) return fail("$", express
    ? "Express 블록에 UI 메시지가 하나 이상 필요하다." : "메시지가 하나 이상 든 JSON 배열이 필요하다.");
  if ((messageBytes ?? utf8Size(JSON.stringify(raw))) > 65_536) return fail("$", "직렬화 크기가 64 KiB를 넘는다.");

  const addIssue = (issue: z.ZodIssue, prefix: string, input: unknown) => {
    const path = prefix + issuePath(issue.path);
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) error(path + "." + key, "지원하지 않는 속성이다.");
    } else if (issue.code === "invalid_union") {
      const field = issue.path.reduce<unknown>((value, key) =>
        value && typeof value === "object" && Object.hasOwn(value, key)
          ? (value as Record<PropertyKey, unknown>)[key] : undefined, input);
      const call = field && typeof field === "object" && Object.hasOwn(field, "@call");
      const unsupported = call ? unsupportedFunctionIssues(issue.errors.flat()) : [];
      const specific = unsupported.length ? unsupported : call ? issue.errors.at(-1) : undefined;
      if (specific?.length) specific.forEach(inner => addIssue(inner, path, field));
      else error(path, field === undefined ? "필수 속성이 없다." : "지원하지 않는 값 또는 형식이다.");
    } else if (issue.code === "invalid_value") {
      error(path, "허용값이 필요하다. " + issue.values.join(", "));
    } else {
      error(path, issue.code === "custom" ? issue.message : "필수 속성 또는 값의 형식이 올바르지 않다.");
    }
  };

  const checkTemplates = (candidate: Surface, locate: (id: string, path: (string | number)[]) => string) => {
    if (candidate.components.some(part => part.component === "Card" && part.value)) {
      const root = surfaceTree(candidate);
      if (root) for (const node of walkTree(root)) {
        const group = node.cardGroup;
        if (!group || group.input.key !== node.key) continue;
        const seen = new Set<string>();
        for (const member of group.members) {
          const part = member.part;
          if (part.component !== "Card") continue;
          if (seen.has(part.option!)) error(locate(part.id, ["option"]), "같은 선택 카드 그룹의 option 값이 중복된다.");
          seen.add(part.option!);
          if (part.label !== group.input.part.label) error(locate(part.id, ["label"]), "같은 선택 카드 그룹의 label은 같아야 한다.");
        }
        const value = evaluateExpression(group.input.part.value, candidate.data, node.scope);
        if (value !== undefined && (!Array.isArray(value) || value.length > 1 ||
          value.some(item => typeof item !== "string" || !seen.has(item)))) {
          error(locate(node.part.id, ["value"]), "선택 카드 value에는 빈 목록 또는 그룹의 option 하나만 필요하다.");
        }
      }
    }
    const digest = candidate.components.find(part => part.component === "MessageDigest");
    const digestControl = digest && candidate.components.find(isInteractive);
    if (!(digest && digestControl)) {
      inspectTemplates(candidate, (id, path, reason) => {
        const location = locate(id, path);
        if (!errors.some(issue => issue.path === location && issue.reason === reason)) error(location, reason);
      });
    }
    if (digest && digestControl) {
      const paths = [digest.id, digestControl.id].map(id => locate(id, ["component"]));
      error(paths.find(path => path.endsWith(".component")) ?? paths[0], "받은 메시지·알림 묶음과 버튼 또는 질문·입력 부품을 같은 UI에 둘 수 없다.");
    } else if (digest && (digest.id !== "root" || candidate.components.length !== 1)) {
      error(locate(digest.id, ["component"]), "받은 메시지·알림 묶음은 UI의 유일한 root 부품이어야 한다.");
    }
  };

  let id: string | undefined;
  let created = false;
  let surface: Surface | null | undefined;
  for (const [index, item] of raw.entries()) {
    const prefix = "$[" + index + "]";
    const keys = item && typeof item === "object" && !Array.isArray(item)
      ? Object.keys(item).filter(key => key !== "version") : [];
    const name = messageNames.find(key => keys.length === 1 && keys[0] === key);
    if (!name) {
      error(prefix + (keys.length === 1 ? "." + keys[0] : ""), "지원하는 메시지 종류 키 하나가 필요하다.");
      continue;
    }
    const parsed = messageSchemas[name].safeParse(item);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) addIssue(issue, prefix, item);
      continue;
    }
    const message = parsed.data;
    const target = message[name as keyof typeof message] as unknown as { surfaceId: string };
    const field = prefix + "." + name;
    if (id === undefined) {
      id = target.surfaceId;
      surface = known.get(id);
    }
    if (target.surfaceId !== id) {
      error(field + ".surfaceId", "한 블록에서 같은 UI 식별자만 사용한다.");
      continue;
    }
    if ("createSurface" in message) {
      if (created || known.has(id)) {
        error(field + ".surfaceId", "이미 만든 UI 식별자다.");
        continue;
      }
      created = true;
      surface = { components: [], data: message.createSurface.dataModel,
        ...(message.createSurface.catalogId === agentUiCatalogId ? { catalogId: agentUiCatalogId } : {}) };
    } else if (!surface) {
      error(field + ".surfaceId", "아직 생성되지 않았거나 삭제된 UI다.");
      continue;
    }
    if ("deleteSurface" in message) surface = null;
    if ("updateDataModel" in message) {
      const { path, value } = message.updateDataModel;
      const keys = pathParts(path ?? "");
      const before = surface!.data;
      const data = updateData(before, keys, value);
      if (data === undefined) error(field + ".path", "유효한 데이터 경로가 필요하다.");
      else {
        surface = { ...surface!, data };
        if (applied) {
          const parent = keys.length > 0 && value === null ? readValue(before, keys.slice(0, -1)) : undefined;
          const removedArrayItem = Array.isArray(parent) && Number(keys.at(-1)) < parent.length;
          applied.push({ surface, path: keys, removedArrayItem });
        }
        if (!errors.length) checkTemplates(surface, () => field + ".value");
      }
    }
    const changes = "createSurface" in message ? message.createSurface.components :
      "updateComponents" in message ? message.updateComponents.components : undefined;
    if (!changes) continue;
    const components = new Map(surface!.components.map(part => [part.id, part]));
    const changed = new Set<string>();
    for (const [partIndex, part] of changes.entries()) {
      if (changed.has(part.id)) error(field + ".components[" + partIndex + "].id", "부품 식별자가 중복된다.");
      changed.add(part.id);
      if (agentUiComponentNames.some(name => name === part.component) &&
          (part["@catalogId"] ?? surface!.catalogId) !== agentUiCatalogId) {
        error(field + ".components[" + partIndex + "].component", "agent-ui 전용 카탈로그가 필요하다.");
      }
      components.set(part.id, part);
    }
    if (!components.has("root")) error(field + ".components", "root 부품이 없다.");
    for (const [partIndex, part] of changes.entries()) {
      for (const [childIndex, child] of childIds(part).entries()) {
        if (components.has(child)) continue;
        const suffix = "child" in part ? ".child" :
          "children" in part && Array.isArray(part.children) ? ".children[" + childIndex + "]" : ".children.componentId";
        error(field + ".components[" + partIndex + "]" + suffix, "존재하지 않는 자식 식별자다. " + child);
      }
    }
    const visiting = new Set<string>();
    const visited = new Set<string>();
    function hasCycle(key: string): boolean {
      if (visiting.has(key)) return true;
      const part = components.get(key);
      if (!part || visited.has(key)) return false;
      visiting.add(key);
      const cycle = childIds(part).some(hasCycle);
      visiting.delete(key);
      visited.add(key);
      return cycle;
    }
    if ([...components.keys()].some(hasCycle)) error(field + ".components", "부품 배치에 순환 참조가 있다.");
    surface = { ...surface!, components: [...components.values()] };
    if (applied) applied.push({ surface, componentIds: [...changed] });
    if (!errors.length) checkTemplates(surface, (id, path) => {
      const index = changes.findIndex(part => part.id === id);
      return field + ".components" + (index < 0 ? "" : "[" + index + "]" + issuePath(path));
    });
  }
  if (errors.length) return { kind: "error", errors: express
    ? errors.map(issue => ({ ...issue, path: expressErrorPath(issue.path, raw) })) : errors };
  if (applied) onChanges?.(applied);
  return { kind: created ? "create" : "update", id: id!, surface: surface ?? null };
}
