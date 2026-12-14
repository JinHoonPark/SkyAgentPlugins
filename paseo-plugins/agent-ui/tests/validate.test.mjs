import assert from "node:assert/strict";
import test from "node:test";
import { block, components, create, data, remove, text } from "./fixtures/a2ui.mjs";
import { validateBlock } from "../shared/validate.ts";
import { agentUiCatalogId } from "../shared/a2ui.ts";
import { expressBlock } from "./fixtures/express.mjs";

const check = (value, known = new Map()) => validateBlock({ ...block(value), ordinal: 2 }, known);
const valid = check([create()]).surface;
const existing = new Map([["surface", valid]]);

test("MessageDigest validates evaluated text on create and rejects invalid data updates in both formats", () => {
  const binding = { "@path": "/label" };
  const message = create("digest", [{ id: "root", component: "MessageDigest",
    items: [{ from: binding, status: "확인", kind: "info", due: binding }],
    references: [{ from: "운영팀", summary: binding }], footer: binding,
  }], { label: "안내" });
  message.createSurface.catalogId = agentUiCatalogId;
  const source = 'surface("digest")\n$/label = "안내"\n' +
    'root = MessageDigest(items=[{from: $/label, status: "확인", kind: "info", due: $/label}], ' +
    'references=[{from: "운영팀", summary: $/label}], footer=$/label)';
  for (const [created, invalid, update, correction] of [
    [check([message]), check([{ ...message, createSurface: { ...message.createSurface, dataModel: {} } }]),
      block([data("digest", " ", "/label")]), block([data("digest", "변경", "/label")])],
    [validateBlock(expressBlock(source), new Map()),
      validateBlock(expressBlock(source.replace('$/label = "안내"\n', "")), new Map()),
      expressBlock('surface("digest", update=true)\n$/label = " "'),
      expressBlock('surface("digest", update=true)\n$/label = "변경"')],
  ]) {
    assert.equal(created.kind, "create", JSON.stringify(created.errors));
    assert.equal(invalid.kind, "error");
    assert.equal(invalid.errors.length, 4);
    const known = new Map([["digest", created.surface]]);
    assert.equal(validateBlock(update, known).kind, "error");
    assert.deepEqual(known.get("digest").data, { label: "안내" });
    assert.equal(validateBlock(correction, known).kind, "update");
  }
});

test("MessageDigest rejects nonliteral links and unreachable parts in A2UI messages", () => {
  const item = { from: "인사팀", status: "안내", kind: "info" };
  const reference = { from: "운영팀", summary: "참고" };
  const digest = props => ({ id: "root", component: "MessageDigest", "@catalogId": agentUiCatalogId, ...props });
  for (const [field, entry] of [["items", item], ["references", reference]]) {
    for (const url of [{ "@path": "/url" }, { "@call": "formatString", args: { value: "https://example.com/a" } }]) {
      assert.equal(check([create("digest", [digest({ [field]: [{ ...entry, url }] })])]).kind, "error");
    }
  }
  const original = check([create("digest", [digest({ items: [item] })])]);
  assert.equal(original.kind, "create");
  const known = new Map([["digest", original.surface]]);
  assert.equal(check([components("digest", [text("별도 항목", "extra")])], known).kind, "error");
});
test("accepts the eight catalog components and dynamic properties", () => {
  assert.equal(check([create("all", [
    { id: "root", component: "Column", children: ["row", "divider", "card", "button", "check"] },
    { id: "row", component: "Row", children: ["single", "multiple"] },
    { id: "card", component: "Card", child: "caption" },
    { id: "divider", component: "Divider", axis: "vertical" },
    { ...text({ "@call": "formatString", args: { value: "안녕 ${/name}" } }, "caption"), variant: "caption" },
    { id: "single", component: "ChoicePicker", label: { "@path": "/name" }, options: [], value: [], variant: "mutuallyExclusive" },
    { id: "multiple", component: "ChoicePicker", label: "복수?", options: [], value: [], variant: "multipleSelection" },
    { id: "check", component: "CheckBox", label: "확인", value: { "@call": "not", args: { value: false } } },
    { id: "button", component: "Button", child: "caption", action: { event: { name: "choose" } } },
  ])]).kind, "create");
});

const cases = [
  ["JSON syntax", "[", "$"],
  ["non-array", {}, "$"],
  ["unknown component", [create("s", [{ id: "root", component: "Image" }])], "components[0].component"],
  ["unknown message", [{ version: "1.0", callRendererFunction: {} }], ".callRendererFunction"],
  ["multiple message kinds", [{ ...create(), deleteSurface: { surfaceId: "surface" } }], "$[0]"],
  ["version", [{ ...create(), version: "0.9" }], ".version"],
  ["unknown function", [create("s", [text({ "@call": "openUrl", args: { url: "https://example.invalid" } })])], ".@call"],
  ["function argument", [create("s", [text({ "@call": "formatCurrency", args: { value: 1 } })])], ".args.currency"],
  ["missing child", [create("s", [{ id: "root", component: "Card", child: "missing" }])], ".child"],
  ["missing root", [create("s", [text("ok", "another")])], ".components"],
  ["cycle", [create("s", [{ id: "root", component: "Card", child: "root" }])], ".components"],
  ["enum", [create("s", [{ ...text(), variant: "heading" }])], ".variant"],
  ["missing text", [create("s", [{ id: "root", component: "Text" }])], ".text"],
  ["missing label", [create("s", [{ id: "root", component: "ChoicePicker", options: [], value: [] }])], ".label"],
  ["recreation", [create()], ".surfaceId", existing],
  ["recreation after delete", [create()], ".surfaceId", new Map([["surface", null]])],
  ["update before create", [data("surface", 1)], ".surfaceId"],
  ["update after delete", [data("surface", 1)], ".surfaceId", new Map([["surface", null]])],
  ["different IDs", [create(), remove("different")], "$[1].deleteSurface.surfaceId"],
  ["two creates", [create(), create()], "$[1].createSurface.surfaceId"],
  ["atomic update", [components("surface", [text("변경")]), remove("different")], ".surfaceId", existing],
];
for (const [name, input, path, known] of cases) {
  test(name, () => {
    const result = check(input, known);
    assert.equal(result.kind, "error");
    assert.ok(result.errors.some(error => error.ordinal === 2 && error.path.includes(path) && error.reason), JSON.stringify(result));
    assert.equal(existing.get("surface"), valid);
    assert.equal(valid.components[0].text, "합성");
  });
}

for (const prefix of ["", "한글🙂"]) {
  for (const size of [65535, 65536, 65537]) {
    test("UTF-8 " + size + " bytes " + prefix, () => {
      const make = value => [create("s", [text(value)])];
      const padding = size - Buffer.byteLength(JSON.stringify(make(prefix)));
      const input = make(prefix + "x".repeat(padding));
      assert.equal(Buffer.byteLength(JSON.stringify(input)), size);
      assert.equal(check(input).kind, size <= 65536 ? "create" : "error");
    });
  }
}

test("rejects regex calls before rendering and preserves the unsupported-call location", () => {
  const regex = { "@call": "regex", args: { value: "ab", pattern: "^ab$" } };
  const check = value => ({ id: "root", component: "CheckBox", label: "합성", value });
  const cases = [
    [check(regex), ".value.@call"],
    [check({ "@call": "not", args: { value: regex } }), ".value.args.value.@call"],
    [check({ "@call": "required", args: { value: regex } }), ".value.args.value.@call"],
    [check({ "@call": "and", args: { values: [true, regex] } }), ".value.args.values[1].@call"],
    [text({ "@call": "formatString", args: { value: "${regex(value:'ab',pattern:'^ab$')}" } }), ".text.args.value"],
    [text({ "@call": "formatString", args: { value: "${required(value:${regex(value:'ab',pattern:'^ab$')})}" } }), ".text.args.value"],
  ];
  for (const [component, path] of cases) {
    const result = validateBlock(block([create("unsupported", [component])]), new Map());
    assert.deepEqual(result, { kind: "error", errors: [{
      ordinal: 1, path: "$[0].createSurface.components[0]" + path, reason: "이 속성에서 지원하는 함수가 아니다",
    }] }, path);
  }
});

test("retains validation for required and formatString used together", () => {
  const label = { "@call": "formatString", args: { value: "합성 ${/name}" } };
  const component = { id: "root", component: "CheckBox", label,
    value: { "@call": "required", args: { value: label } } };
  const result = validateBlock(block([create("remaining", [component], { name: "값" })]), new Map());
  assert.equal(result.kind, "create");
});

test("rejects unsupported calls from a nested return, initial data, and updated data", () => {
  const source = "앞 ${regex(value:'ab',pattern:'^ab$')} 뒤";
  const format = value => ({ "@call": "formatString", args: { value } });
  const bound = text(format({ "@path": "/template" }));
  const reason = "이 속성에서 지원하는 함수가 아니다";
  for (const input of [
    create("nested-template", [text(format(format(source.replace("${", "\\${"))))]),
    create("data-template", [bound], { template: source }),
  ]) {
    assert.deepEqual(validateBlock(block([input]), new Map()), {
      kind: "error", errors: [{ ordinal: 1, path: "$[0].createSurface.components[0].text.args.value", reason }],
    });
  }
  const initial = validateBlock(block([create("update-template", [bound], { template: "앞 ${name} 뒤", name: "합성" })]), new Map());
  assert.equal(initial.kind, "create");
  const known = new Map([[initial.id, initial.surface]]);
  assert.deepEqual(validateBlock(block([data(initial.id, source, "/template")]), known), {
    kind: "error", errors: [{ ordinal: 1, path: "$[0].updateDataModel.value", reason }],
  });
  assert.equal(known.get(initial.id).data.template, "앞 ${name} 뒤");
});

test("validates templates in each rendered item scope and in replacement components", () => {
  const bound = { "@call": "formatString", args: { value: { "@path": "template" } } };
  const root = { id: "root", component: "Column", children: { componentId: "item", path: "/items" } };
  const initial = validateBlock(block([
    create("scoped", [root, text(bound, "item")], { items: [{ template: "정상" }, { template: "${name}", name: "값" }] }),
  ]), new Map());
  assert.equal(initial.kind, "create");
  const known = new Map([[initial.id, initial.surface]]);
  const unsupported = "${regex(value:'ab',pattern:'^ab$')}";
  const updated = validateBlock(block([data(initial.id, unsupported, "/items/1/template")]), known);
  assert.equal(updated.kind, "error");
  assert.equal(updated.errors[0].path, "$[0].updateDataModel.value");
  const inner = { "@call": "formatString", args: { value: unsupported.replace("${", "\\${") } };
  const replacement = validateBlock(block([components(initial.id, [
    text({ "@call": "formatString", args: { value: inner } }, "item"),
  ])]), known);
  assert.deepEqual(replacement, { kind: "error", errors: [{
    ordinal: 1, path: "$[0].updateComponents.components[0].text.args.value",
    reason: "이 속성에서 지원하는 함수가 아니다",
  }] });
});

test("validates Agent UI choice hints by option value without extending option objects", () => {
  const option = { label: "선택", value: "a" };
  const picker = { id: "root", component: "ChoicePicker", label: "고를까요?", value: [], options: [option] };
  const run = part => validateBlock(block([create("choice", [part])]), new Map());
  const hints = entries => ({ ...picker, "@metadata": { extensions: { agentUiChoiceHints: entries } } });
  assert.equal(run(hints({ a: { description: "설명", recommended: true } })).kind, "create");
  assert.equal(run(picker).kind, "create");
  assert.equal(run(hints({ missing: { recommended: true } })).kind, "error");
  assert.equal(run(hints({ a: { recommended: "yes" } })).kind, "error");
  assert.equal(run({ ...picker, options: [{ ...option, recommended: true }] }).kind, "error");
});

const extensionCatalog = "urn:agent-ui:catalog:1";
const vendorCreate = (parts, dataModel = {}) => {
  const message = create("vendor", parts, dataModel);
  message.createSurface.catalogId = extensionCatalog;
  return message;
};
const approval = { id: "root", component: "ApprovalCard", question: "적용할까요?", operation: "합성 적용", target: "합성 대상", reversible: false };
const verdict = { id: "root", component: "VerdictList", question: "어떻게 판정할까요?", options: [{ id: "keep", label: "반영" }],
  items: [{ id: "one", label: "합성 항목" }] };
const comparison = { id: "root", component: "ComparisonTable", targets: ["대상 1", "대상 2"],
  rows: [{ criterion: "기준", cells: ["값", "긴 값"] }] };
const status = { id: "root", component: "ResultStatusList",
  items: ["success", "warning", "failure", "info"].map(kind => ({ label: "합성", status: "상태", kind })) };
const diagram = { id: "root", component: "Diagram", source: "flowchart TD\nA --> B" };

test("validates the required fields, shape, and catalog of all extension components", () => {
  for (const [part, field] of [[approval, "operation"], [verdict, "question"], [comparison, "rows"], [status, "items"], [diagram, "source"]]) {
    assert.equal(validateBlock(block([vendorCreate([part])]), new Map()).kind, "create");
    const rejected = validateBlock(block([vendorCreate([{ ...part, [field]: undefined }])]), new Map());
    assert.equal(rejected.kind, "error");
    assert.ok(rejected.errors.some(issue => issue.path.endsWith("." + field)));
    assert.equal(validateBlock(block([create("basic", [part])]), new Map()).kind, "error");
    assert.equal(validateBlock(block([create("basic", [{ ...part, "@catalogId": extensionCatalog }])]), new Map()).kind, "create");
  }
  const rejected = [
    { ...approval, question: " " },
    { ...approval, reversible: "가짜" },
    { ...verdict, items: [verdict.items[0], verdict.items[0]] },
    { ...comparison, rows: [{ criterion: "기준", cells: ["하나"] }] },
    { ...status, items: [{ label: "상태", status: "표시", kind: "other" }] },
  ];
  for (const part of rejected) assert.equal(validateBlock(block([vendorCreate([part])]), new Map()).kind, "error");
});

test("validates composed status/action mixtures, including nested and repeated updates", () => {
  const layout = { id: "root", component: "Column", children: ["status"] };
  const stat = { ...status, id: "status" };
  const initial = validateBlock(block([vendorCreate([layout, stat])]), new Map());
  assert.equal(initial.kind, "create");
  const known = new Map([["vendor", initial.surface]]);
  const nested = { id: "nested", component: "Card", child: "action" };
  for (const action of [
    { component: "Button", child: "label", action: { event: { name: "ok" } } },
    approval, verdict, { component: "ChoicePicker", label: "무엇을 고를까요?", options: [], value: [] },
  ]) {
    const child = { ...action, id: "action" };
    const root = { ...layout, children: ["status", "nested"] };
    const parts = [root, stat, nested, child, text("표시", "label")];
    const created = validateBlock(block([vendorCreate(parts)]), new Map());
    assert.equal(created.kind, "create");
    const updated = validateBlock(block([components("vendor", parts.filter(part => part.id !== "status"))]), known);
    assert.equal(updated.kind, "update");
    assert.deepEqual(updated.surface.components.find(part => part.id === "root"), root);
    assert.deepEqual(updated.surface.components.find(part => part.id === "nested"), nested);
    assert.deepEqual(updated.surface.components.find(part => part.id === "action"), created.surface.components.find(part => part.id === "action"));
    assert.deepEqual(known.get("vendor"), initial.surface);
    assert.deepEqual(initial.surface.components.find(part => part.id === "root"), layout);
  }
  const repeated = { id: "repeated", component: "Column", children: { componentId: "action", path: "/items" } };
  const dormant = validateBlock(block([vendorCreate([{ ...layout, children: ["status", "repeated"] },
    stat, repeated, { ...approval, id: "action" }], { items: [] })]), new Map());
  assert.equal(dormant.kind, "create");
  const repeatedKnown = new Map([["vendor", dormant.surface]]);
  const active = validateBlock(block([data("vendor", [{}], "/items")]), repeatedKnown);
  assert.equal(active.kind, "update");
  assert.deepEqual(active.surface.data, { items: [{}] });
  assert.deepEqual(active.surface.components, dormant.surface.components);
  assert.deepEqual(repeatedKnown.get("vendor"), dormant.surface);
  assert.deepEqual(dormant.surface.data, { items: [] });
  assert.equal(validateBlock(block([vendorCreate([{ ...layout, children: ["table", "action"] },
    { ...comparison, id: "table" }, { ...approval, id: "action" }])]), new Map()).kind, "create");
});

test("preserves authored child order when inspecting extended questions", () => {
  const order = ["question", "summary"];
  const parts = [{ id: "root", component: "Column", children: order }, { ...approval, id: "question" }, text("합성 설명", "summary")];
  const created = validateBlock(block([vendorCreate(parts)]), new Map());
  assert.equal(created.kind, "create");
  assert.deepEqual(created.surface.components[0].children, order);
  const known = new Map([["vendor", created.surface]]);
  const updated = validateBlock(block([data("vendor", "합성", "/unused")]), known);
  assert.equal(updated.kind, "update");
  assert.deepEqual(updated.surface.components[0].children, order);
  assert.deepEqual(created.surface.components[0].children, order);
});
