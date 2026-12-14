import { catalogId, functionCatalog, agentUiCatalogId } from "./a2ui.ts";

const stringLiteral = { type: "string" };
const booleanLiteral = { type: "boolean" };
const numberLiteral = { type: "number" };
const object = (properties: Record<string, unknown>, required = Object.keys(properties)) =>
  ({ type: "object", properties, required });
const array = (items: unknown) => ({ type: "array", items });
const enumeration = (...values: string[]) => ({ type: "string", enum: values });
const path = object({ "@path": stringLiteral });
const call = object({ "@call": stringLiteral, args: object({}), catalogId: stringLiteral }, ["@call", "args"]);
const dynamic = (...types: unknown[]) => ({ anyOf: [...types, path] });
const text = dynamic(stringLiteral, call);
const boolean = dynamic(booleanLiteral, call);
const number = dynamic(numberLiteral);
const kind = enumeration("success", "warning", "failure", "info");

// Keep new trailing properties after the existing Express positional arguments, including weight.
const component = (properties: Record<string, unknown>, required: string[], trailingProperties?: Record<string, unknown>) => ({
  ...object({ ...properties, id: stringLiteral, weight: numberLiteral, ...trailingProperties }, required),
  allOf: [object({
    "@catalogId": enumeration(catalogId, agentUiCatalogId),
    "@accessibility": object({ label: text, description: text, hidden: boolean, live: enumeration("off", "polite", "assertive") }, []),
    "@metadata": object({ extensions: object({}) }, []),
  }, [])],
});
const checks = array({ $ref: "common_types.json#/$defs/CheckRule" });
const layout = component({
  children: { anyOf: [array(stringLiteral), object({ componentId: stringLiteral, path: stringLiteral })] },
  justify: enumeration("start", "center", "end", "spaceBetween", "spaceAround", "spaceEvenly", "stretch"),
  align: enumeration("start", "center", "end", "stretch"),
}, ["children"]);
const components = {
  Column: layout,
  Row: layout,
  Card: component({ child: stringLiteral }, ["child"], { value: dynamic(), option: stringLiteral, label: stringLiteral, checks }),
  Text: component({ text, variant: enumeration("body", "caption") }, ["text"]),
  Divider: component({ axis: enumeration("horizontal", "vertical") }, []),
  Button: component({
    child: stringLiteral,
    action: object({ event: object({ name: stringLiteral, userMessage: text, context: object({}) }, ["name"]) }),
    variant: enumeration("default", "primary", "borderless"),
    checks,
  }, ["child", "action"]),
  ChoicePicker: component({
    label: text,
    options: array(object({ label: text, value: stringLiteral })),
    value: dynamic(array(stringLiteral)),
    variant: enumeration("mutuallyExclusive", "multipleSelection"),
    displayStyle: enumeration("checkbox", "chips"),
    filterable: booleanLiteral,
    checks,
  }, ["label", "options", "value"]),
  CheckBox: component({ label: text, value: boolean, checks }, ["label", "value"]),
  ApprovalCard: component({
    question: text, operation: text, target: text, reversible: dynamic(booleanLiteral),
    count: { type: "integer", minimum: 0 }, scale: text,
  }, ["question", "operation", "target", "reversible"]),
  VerdictList: component({
    question: text,
    options: array(object({ id: stringLiteral, label: text })),
    items: array(object({ id: stringLiteral, label: text, description: text }, ["id", "label"])),
  }, ["question", "options", "items"]),
  ComparisonTable: component({
    targets: array(text), rows: array(object({ criterion: text, cells: array(text) })),
  }, ["targets", "rows"]),
  ResultStatusList: component({
    items: array(object({ label: text, status: text, kind, detail: text }, ["label", "status", "kind"])),
  }, ["items"], { title: text }),
  Diagram: component({ source: text }, ["source"], { title: text }),
  Chart: component({
    type: enumeration("bar", "line"), title: text,
    series: array(object({ label: text, points: array(object({ x: stringLiteral, y: numberLiteral })) })),
    unit: text, highlight: stringLiteral,
  }, ["type", "title", "series"]),
  StatTiles: component({ items: array(object({ value: text, label: text, delta: text, kind }, ["value", "label"])) }, ["items"], { title: text }),
  Steps: component({
    items: array(object({ label: text, detail: text, status: enumeration("done", "current", "pending", "failed") }, ["label", "status"])),
  }, ["items"], { title: text }),
  MessageDigest: component({
    items: array(object({
      from: text, status: text, kind, where: text, sent: text, attachment: text, context: text, summary: text, due: text, url: stringLiteral,
    }, ["from", "status", "kind"])),
    references: array(object({ from: text, summary: text, where: text, url: stringLiteral }, ["from", "summary"])),
    title: text, footer: text,
  }, []),
};

const args: Record<string, ReturnType<typeof object>> = {
  required: object({ value: {} }),
  length: object({ value: text, min: numberLiteral, max: numberLiteral }, ["value"]),
  numeric: object({ value: number, min: numberLiteral, max: numberLiteral }, ["value"]),
  email: object({ value: text }),
  formatString: object({ value: text }),
  formatNumber: object({ value: number, decimals: number, grouping: boolean }, ["value"]),
  formatCurrency: object({ value: number, currency: text, decimals: number, grouping: boolean }, ["value", "currency"]),
  formatDate: object({ value: {}, format: text }),
  pluralize: object({ value: number, zero: text, one: text, two: text, few: text, many: text, other: text }, ["value", "other"]),
  and: object({ values: array(boolean) }),
  or: object({ values: array(boolean) }),
  not: object({ value: boolean }),
};
export const expressCatalog = {
  catalogId: agentUiCatalogId,
  protocolVersion: "1.0",
  components,
  functions: Object.fromEntries([...functionCatalog].map(([name, { returns }]) =>
    [name, { type: "object", properties: { args: args[name] }, returnType: returns }])),
};
