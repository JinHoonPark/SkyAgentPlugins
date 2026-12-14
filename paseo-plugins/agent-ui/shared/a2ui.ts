import { z } from "zod";

import { interpolatePieces } from "./interpolation.ts";

export const catalogId = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";
export const messageNames = ["createSurface", "updateComponents", "updateDataModel", "deleteSurface"] as const;
export const agentUiCatalogId = "urn:agent-ui:catalog:1";
export const agentUiComponentNames = ["ApprovalCard", "VerdictList", "ComparisonTable", "ResultStatusList", "Diagram", "Chart", "StatTiles", "Steps", "MessageDigest"] as const;
export const componentNames = ["Column", "Row", "Card", "Text", "Divider", "Button", "ChoicePicker", "CheckBox", ...agentUiComponentNames] as const;
const catalogs = z.enum([catalogId, agentUiCatalogId]);
const json = z.json();
export type Json = z.infer<typeof json>;
const model = z.record(z.string(), json);
const binding = z.strictObject({ "@path": z.string() });
type ReturnTypeName = "string" | "boolean" | "validationResult";
export type Call = { "@call": string; catalogId?: string; args: Record<string, Json> };

const unsupportedFunction = "이 속성에서 지원하는 함수가 아니다";

export function unsupportedFunctionIssues(issues: readonly z.ZodIssue[]): z.ZodIssue[] {
  return issues.flatMap(issue => {
    if (issue.code === "invalid_union") {
      return unsupportedFunctionIssues(issue.errors.flat()).map(inner => ({
        ...inner, path: [...issue.path, ...inner.path],
      }));
    }
    return issue.code === "custom" && issue.path.at(-1) === "@call" && issue.message === unsupportedFunction ? [issue] : [];
  });
}

function calls(...returns: ReturnTypeName[]): z.ZodType<Call> {
  return z.lazy(() => z.strictObject({
    "@call": z.string(), catalogId: z.literal(catalogId).optional(), args: model,
  }).superRefine((call, ctx) => {
    const definition = functionCatalog.get(call["@call"]);
    if (!definition || (returns.length && !returns.includes(definition.returns))) {
      ctx.addIssue({ code: "custom", path: ["@call"], message: unsupportedFunction });
      return;
    }
    const result = definition.args.safeParse(call.args);
    for (const issue of result.error?.issues ?? []) ctx.addIssue({ ...issue, path: ["args", ...issue.path] });
  }));
}

export function templateCallError(call: Call): string | undefined {
  const parsed = calls().safeParse(call);
  if (parsed.success) return;
  return unsupportedFunctionIssues(parsed.error.issues)[0]?.message ?? "보간 표현식의 함수나 인자가 올바르지 않다.";
}

const string = z.union([z.string(), binding, calls("string")]);
const requiredText = string.refine(value => typeof value !== "string" || value.trim().length > 0,
  { message: "비어 있지 않은 문구가 필요하다." });
const number = z.union([z.number(), binding]);
const bool = z.union([z.boolean(), binding, calls("boolean", "validationResult")]);
const strings = z.union([z.array(z.string()), binding]);
const dynamic = z.union([
  z.string(), z.number(), z.boolean(), z.array(json), binding, calls(),
  model.refine(value => !Object.keys(value).some(key => /^@([^@]|$)/.test(key))),
]);
const anyValue = z.union([dynamic, z.null()]);
const optionalString = string.optional();
const bounds = (value: z.ZodType, bound: z.ZodType) => z.strictObject({
  value, min: bound.optional(), max: bound.optional(),
}).refine(args => args.min !== undefined || args.max !== undefined, { message: "min 또는 max가 필요하다" });

export const functionCatalog = new Map<string, { returns: ReturnTypeName; args: z.ZodType }>([
  ["required", { returns: "validationResult", args: z.strictObject({ value: anyValue }) }],
  ["length", { returns: "validationResult", args: bounds(string, z.int().nonnegative()) }],
  ["numeric", { returns: "validationResult", args: bounds(number, z.number()) }],
  ["email", { returns: "validationResult", args: z.strictObject({ value: string }) }],
  ["formatString", { returns: "string", args: z.strictObject({ value: string }).superRefine(({ value }, ctx) => {
    if (typeof value !== "string") return;
    try {
      for (const piece of interpolatePieces(value)) {
        if (typeof piece === "string" || !("call" in piece)) continue;
        const reason = templateCallError(piece.call);
        if (reason) ctx.addIssue({ code: "custom", path: ["value"], message: reason });
      }
    } catch (error) {
      ctx.addIssue({ code: "custom", path: ["value"], message: String(error) });
    }
  }) }],
  ["formatNumber", { returns: "string", args: z.strictObject({ value: number, decimals: number.optional(), grouping: bool.optional() }) }],
  ["formatCurrency", { returns: "string", args: z.strictObject({ value: number, currency: string, decimals: number.optional(), grouping: bool.optional() }) }],
  ["formatDate", { returns: "string", args: z.strictObject({ value: dynamic, format: string }) }],
  ["pluralize", { returns: "string", args: z.strictObject({
    value: number, zero: optionalString, one: optionalString, two: optionalString,
    few: optionalString, many: optionalString, other: string,
  }) }],
  ["and", { returns: "boolean", args: z.strictObject({ values: z.array(bool).min(2) }) }],
  ["or", { returns: "boolean", args: z.strictObject({ values: z.array(bool).min(2) }) }],
  ["not", { returns: "boolean", args: z.strictObject({ value: bool }) }],
]);

const checks = {
  "@checks": z.array(z.strictObject({
    condition: z.union([binding, calls("boolean", "validationResult")]), message: z.string().optional(),
  })).optional(),
};
const base = {
  id: z.string().min(1), weight: z.number().optional(), "@catalogId": catalogs.optional(),
  "@accessibility": z.strictObject({
    label: string.optional(), description: string.optional(), hidden: bool.optional(),
    live: z.enum(["off", "polite", "assertive"]).optional(),
  }).optional(),
  "@metadata": z.strictObject({ extensions: model.optional() }).optional(),
};
const layout = {
  ...base,
  children: z.union([z.array(z.string()), z.strictObject({ componentId: z.string(), path: z.string() })]),
  justify: z.enum(["start", "center", "end", "spaceBetween", "spaceAround", "spaceEvenly", "stretch"]).optional(),
  align: z.enum(["start", "center", "end", "stretch"]).optional(),
};
export const choiceHintsKey = "agentUiChoiceHints";
const choiceHints = z.record(z.string(), z.strictObject({
  description: z.string().min(1).optional(),
  recommended: z.boolean().optional(),
}));
const chartCategory = z.string().refine(value => value.trim().length > 0, { message: "비어 있지 않은 분류명이 필요하다." });
const chartPoint = z.strictObject({ x: chartCategory, y: z.number() });
const chartSeries = z.strictObject({ label: requiredText, points: z.array(chartPoint).min(1) });
const statusKind = z.enum(["success", "warning", "failure", "info"]);
const digestUrl = z.string().refine(value => {
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}, { message: "http 또는 https 주소 문자열이 필요하다." });
const digestSender = { from: requiredText, where: requiredText.optional(), url: digestUrl.optional() };

const component = z.discriminatedUnion("component", [
  z.strictObject({ ...layout, component: z.literal("Column") }),
  z.strictObject({ ...layout, component: z.literal("Row") }),
  z.strictObject({ ...base, ...checks, component: z.literal("Card"), child: z.string(),
    value: binding.refine(value => value["@path"].startsWith("/") && value["@path"].length > 1).optional(),
    option: z.string().trim().min(1).optional(), label: z.string().trim().min(1).optional(),
  }).superRefine((part, ctx) => {
    if (!part.value && part.option === undefined && part.label === undefined && !part["@checks"]) return;
    for (const field of ["value", "option", "label"] as const) {
      if (part[field] === undefined) ctx.addIssue({ code: "custom", path: [field], message: "선택 카드에는 value, option, label이 모두 필요하다." });
    }
  }),
  z.strictObject({ ...base, component: z.literal("Text"), text: string, variant: z.enum(["body", "caption"]).optional() }),
  z.strictObject({ ...base, component: z.literal("Divider"), axis: z.enum(["horizontal", "vertical"]).optional() }),
  z.strictObject({ ...base, ...checks, component: z.literal("Button"), child: z.string(),
    action: z.strictObject({ event: z.strictObject({
      name: z.string(), userMessage: optionalString, context: z.record(z.string(), dynamic).optional(),
    }) }),
    variant: z.enum(["default", "primary", "borderless"]).optional() }),
  z.strictObject({ ...base, ...checks, component: z.literal("ChoicePicker"), label: string, value: strings,
    options: z.array(z.strictObject({ label: string, value: z.string() })),
    variant: z.enum(["mutuallyExclusive", "multipleSelection"]).optional(),
    displayStyle: z.enum(["checkbox", "chips"]).optional(), filterable: z.boolean().optional(),
  }).superRefine((part, ctx) => {
    const hints = part["@metadata"]?.extensions?.[choiceHintsKey];
    if (hints === undefined) return;
    const path = ["@metadata", "extensions", choiceHintsKey];
    const parsed = choiceHints.safeParse(hints);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) ctx.addIssue({ ...issue, path: [...path, ...issue.path] });
      return;
    }
    for (const value of Object.keys(parsed.data)) {
      if (!part.options.some(option => option.value === value)) {
        ctx.addIssue({ code: "custom", path: [...path, value], message: "존재하지 않는 선택지 값이다." });
      }
    }
  }),
  z.strictObject({ ...base, ...checks, component: z.literal("CheckBox"), label: string, value: bool }),
  z.strictObject({ ...base, component: z.literal("ApprovalCard"), question: requiredText,
    operation: requiredText, target: requiredText, reversible: z.union([z.boolean(), binding]),
    count: z.int().nonnegative().optional(), scale: requiredText.optional() }),
  z.strictObject({ ...base, component: z.literal("VerdictList"), question: requiredText,
    options: z.array(z.strictObject({ id: z.string().min(1), label: requiredText })).min(1),
    items: z.array(z.strictObject({ id: z.string().min(1), label: requiredText, description: requiredText.optional() })).min(1),
  }).superRefine(({ options, items }, ctx) => {
    for (const [key, values] of [["options", options], ["items", items]] as const) {
      const seen = new Set<string>();
      values.forEach(({ id }, index) => {
        if (seen.has(id)) ctx.addIssue({ code: "custom", path: [key, index, "id"], message: "식별자가 중복된다." });
        seen.add(id);
      });
    }
  }),
  z.strictObject({ ...base, component: z.literal("ComparisonTable"), targets: z.array(requiredText).min(1),
    rows: z.array(z.strictObject({ criterion: requiredText, cells: z.array(string) })).min(1),
  }).superRefine(({ targets, rows }, ctx) => {
    rows.forEach(({ cells }, index) => {
      if (cells.length !== targets.length) ctx.addIssue({ code: "custom", path: ["rows", index, "cells"],
        message: "비교 대상 수와 같은 수의 셀이 필요하다." });
    });
  }),
  z.strictObject({ ...base, component: z.literal("ResultStatusList"), title: string.optional(), items: z.array(z.strictObject({
    label: requiredText, status: requiredText, kind: statusKind, detail: requiredText.optional(),
  })).min(1) }),
  z.strictObject({ ...base, component: z.literal("Diagram"), source: requiredText, title: string.optional() }),
  z.strictObject({ ...base, component: z.literal("Chart"), type: z.enum(["bar", "line"]), title: requiredText,
    unit: requiredText.optional(), highlight: chartCategory.optional(), series: z.array(chartSeries).min(1).max(3),
  }).superRefine(({ type, series }, ctx) => {
    if (type === "bar") {
      if (series.length !== 1) ctx.addIssue({ code: "custom", path: ["series"], message: "막대 차트의 계열은 하나여야 한다." });
      series[0]?.points.forEach(({ y }, index) => {
        if (y < 0) ctx.addIssue({ code: "custom", path: ["series", 0, "points", index, "y"], message: "막대 값은 0 이상이어야 한다." });
      });
    } else {
      const points = series[0]?.points;
      series.slice(1).forEach((entry, index) => {
        if (entry.points.length !== points?.length || entry.points.some(({ x }, i) => x !== points[i].x)) {
          ctx.addIssue({ code: "custom", path: ["series", index + 1, "points"], message: "모든 계열의 x 순서가 같아야 한다." });
        }
      });
    }
  }),
  z.strictObject({ ...base, component: z.literal("StatTiles"), title: string.optional(), items: z.array(z.strictObject({
    value: requiredText, label: requiredText, delta: requiredText.optional(),
    kind: statusKind.optional(),
  })).min(1).max(6) }),
  z.strictObject({ ...base, component: z.literal("Steps"), title: string.optional(), items: z.array(z.strictObject({
    label: requiredText, detail: requiredText.optional(), status: z.enum(["done", "current", "pending", "failed"]),
  })).min(1) }),
  z.strictObject({ ...base, component: z.literal("MessageDigest"), title: string.optional(),
    items: z.array(z.strictObject({
      ...digestSender, status: requiredText, kind: statusKind, due: requiredText.optional(),
      sent: requiredText.optional(), attachment: requiredText.optional(), context: requiredText.optional(), summary: requiredText.optional(),
    })).optional(),
    references: z.array(z.strictObject({ ...digestSender, summary: requiredText })).optional(),
    footer: requiredText.optional(),
  }).refine(({ items, references }) => (items?.length ?? 0) + (references?.length ?? 0) > 0,
    { message: "항목과 참고를 합쳐 한 건 이상 필요하다." }),
]);
const version = z.literal("1.0");
const target = { surfaceId: z.string().min(1) };
const parts = { ...target, components: z.array(component).min(1) };
const payloads = {
  createSurface: z.strictObject({ ...parts, catalogId: catalogs, dataModel: model }),
  updateComponents: z.strictObject(parts),
  updateDataModel: z.strictObject({ ...target, path: z.string().optional(), value: json }),
  deleteSurface: z.strictObject(target),
};

export const messageSchemas = {
  createSurface: z.strictObject({ version, createSurface: payloads.createSurface }),
  updateComponents: z.strictObject({ version, updateComponents: payloads.updateComponents }),
  updateDataModel: z.strictObject({ version, updateDataModel: payloads.updateDataModel }),
  deleteSurface: z.strictObject({ version, deleteSurface: payloads.deleteSurface }),
};
export type MessageName = keyof typeof messageSchemas;
export type Message = z.infer<(typeof messageSchemas)[MessageName]>;
export type Component = z.infer<typeof component>;
export type ChoicePicker = Extract<Component, { component: "ChoicePicker" }>;
export type ApprovalCard = Extract<Component, { component: "ApprovalCard" }>;
export type VerdictList = Extract<Component, { component: "VerdictList" }>;

export function choiceHint(part: ChoicePicker, value: string) {
  const hints = part["@metadata"]?.extensions?.[choiceHintsKey] as z.infer<typeof choiceHints> | undefined;
  return hints && Object.hasOwn(hints, value) ? hints[value] : undefined;
}
export type Surface = { components: Component[]; data: Json; catalogId?: typeof agentUiCatalogId };

export function isQuestion(part: Component) {
  return part.component === "ChoicePicker" || part.component === "ApprovalCard" || part.component === "VerdictList" ||
    (part.component === "Card" && part.value !== undefined);
}

export function pathParts(path: string): string[] {
  if (!path || path === "/") return [];
  return path.replace(/^\//, "").split("/").map(part => part.replace(/~1/g, "/").replace(/~0/g, "~"));
}

export function childIds(part: Component): string[] {
  if ("child" in part) return [part.child];
  if ("children" in part) return Array.isArray(part.children) ? part.children : [part.children.componentId];
  return [];
}
