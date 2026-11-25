import { z } from "zod";

export const catalogId = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";
const json = z.json();
const modelSchema = z.record(z.string(), json);
const binding = z.strictObject({ "@path": z.string() });
const string = z.union([z.string(), binding]);
const bool = z.union([z.boolean(), binding]);
const strings = z.union([z.array(z.string()), binding]);
const required = z.strictObject({
  "@call": z.literal("required"),
  args: z.strictObject({ value: json }),
  returnType: z.literal("validationResult").optional(),
});
const checks = z.array(z.strictObject({ condition: z.union([binding, required]), message: z.string().optional() })).optional();
const base = { id: z.string().min(1), weight: z.number().optional() };
const layout = {
  ...base,
  children: z.union([z.array(z.string()), z.strictObject({ componentId: z.string(), path: z.string() })]),
  justify: z.enum(["start", "center", "end", "spaceBetween", "spaceAround", "spaceEvenly", "stretch"]).optional(),
  align: z.enum(["start", "center", "end", "stretch"]).optional(),
};
const input = { ...base, label: string, "@checks": checks };
const action = z.strictObject({
  event: z.strictObject({ name: z.string(), userMessage: string.optional(), context: modelSchema.optional() }),
});
const componentSchema = z.discriminatedUnion("component", [
  z.strictObject({ ...layout, component: z.literal("Column") }),
  z.strictObject({ ...layout, component: z.literal("Row") }),
  z.strictObject({ ...base, component: z.literal("Card"), child: z.string() }),
  z.strictObject({ ...base, component: z.literal("Text"), text: string, variant: z.enum(["body", "caption"]).optional() }),
  z.strictObject({ ...base, component: z.literal("Divider"), axis: z.enum(["horizontal", "vertical"]).optional() }),
  z.strictObject({ ...base, component: z.literal("Button"), child: z.string(), action, variant: z.enum(["default", "primary", "borderless"]).optional() }),
  z.strictObject({
    ...input, component: z.literal("ChoicePicker"), value: strings,
    options: z.array(z.strictObject({ label: string, value: z.string() })),
    variant: z.enum(["mutuallyExclusive", "multipleSelection"]).optional(),
    displayStyle: z.enum(["checkbox", "chips"]).optional(), filterable: z.boolean().optional(),
  }),
  z.strictObject({ ...input, component: z.literal("CheckBox"), value: bool }),
  z.strictObject({ ...input, component: z.literal("TextField"), value: string, placeholder: string.optional(), variant: z.enum(["shortText", "longText"]).optional() }),
]);

const message = { version: z.literal("1.0") };
const key = { surfaceId: z.string().min(1) };
const parts = { ...key, components: z.array(componentSchema) };
const create = z.strictObject({ ...parts, catalogId: z.literal(catalogId), dataModel: modelSchema });
const messageSchema = z.union([
  z.strictObject({ ...message, createSurface: create }),
  z.strictObject({ ...message, updateComponents: z.strictObject(parts) }),
  z.strictObject({ ...message, updateDataModel: z.strictObject({ ...key, path: z.string().optional(), value: json }) }),
  z.strictObject({ ...message, deleteSurface: z.strictObject(key) }),
]);
export const a2uiStrictSchema = z.strictObject({ messages: z.array(messageSchema).min(1) });
export const a2uiLooseSchema = z.looseObject({ messages: z.array(z.unknown()) });
export const rendererRow = z.object({ callId: z.string(), surfaceId: z.string(), create });
export type A2uiInput = z.infer<typeof a2uiStrictSchema>;
export type Message = z.infer<typeof messageSchema>;
export type Create = z.infer<typeof create>;
export type Component = z.infer<typeof componentSchema>;
export type Json = z.infer<typeof json>;

export function surfaceIdOf(item: Message) {
  if ("createSurface" in item) return item.createSurface.surfaceId;
  if ("updateComponents" in item) return item.updateComponents.surfaceId;
  if ("updateDataModel" in item) return item.updateDataModel.surfaceId;
  return item.deleteSurface.surfaceId;
}

export function pathParts(path: string): string[] {
  if (path === "/" || path === "") return [];
  return path.replace(/^\//, "").split("/").map((part) => part.replace(/~1/g, "/").replace(/~0/g, "~"));
}

export function display(value: z.infer<typeof string>, data: Json): string {
  if (typeof value === "string") return value;
  let read = data;
  for (const key of pathParts(value["@path"])) {
    if (read === null || typeof read !== "object" || !Object.hasOwn(read, key)) return "";
    read = (read as Record<string, Json>)[key];
  }
  return typeof read === "string" ? read : "";
}

export const exampleInput: A2uiInput = {
  messages: [{ version: "1.0", createSurface: {
    surfaceId: "retry-choice", catalogId, dataModel: { recommended: { question: "jitter" } },
    components: [
      { id: "root", component: "Column", children: ["question", "question2"] },
      { id: "question", component: "ChoicePicker", label: "어떤 설정을 적용할까요?", value: [],
        variant: "mutuallyExclusive", options: [{ label: "기존 설정", value: "fixed" }, { label: "지터 추가", value: "jitter" }] },
      { id: "question2", component: "ChoicePicker", label: "언제 적용할까요?", value: [], options: [{ label: "지금", value: "now" }, { label: "나중에", value: "later" }] },
    ],
  } }],
};

export function isA2uiRenderTool(name: string): boolean {
  return name === "mcp__paseo__a2ui_render" || name === "paseo.a2ui_render";
}
