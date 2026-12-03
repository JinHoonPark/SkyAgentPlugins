import assert from "node:assert/strict";
import test from "node:test";
import { functionCatalog, messageSchemas, agentUiCatalogId } from "../shared/a2ui.ts";
import { expressCatalog } from "../shared/express-catalog.ts";
import { Catalog, ExpressCompiler } from "../shared/vendor/a2ui-express.js";
import { compileExpressBlock, validateBlock } from "../shared/validate.ts";
import { block, create, text } from "./fixtures/a2ui.mjs";
import { expressBlock } from "./fixtures/express.mjs";

test("Express catalog exposes the Zod component properties and required fields", () => {
  const schemas = messageSchemas.createSurface.shape.createSurface.shape.components.element.options;
  assert.deepEqual(new Set(Object.keys(expressCatalog.components)), new Set(schemas.map(schema => schema.shape.component.value)));
  for (const { shape } of schemas) {
    const name = shape.component.value;
    const { properties, required, allOf } = expressCatalog.components[name];
    const wireNames = [
      "component",
      ...Object.keys(properties).map(key => key === "checks" ? "@checks" : key),
      ...allOf.flatMap(fragment => Object.keys(fragment.properties)),
    ];
    assert.deepEqual(new Set(wireNames), new Set(Object.keys(shape)), name);
    assert.deepEqual(new Set(["id", "component", ...required]),
      new Set(Object.keys(shape).filter(key => !shape[key].isOptional())), name);
  }
  assert.deepEqual(new Set(Object.keys(expressCatalog.functions)), new Set(functionCatalog.keys()));
});

test("positional values and required check compile into one catalog", () => {
  const catalog = Catalog.fromJson(expressCatalog, "v1.0", agentUiCatalogId);
  const compiler = new ExpressCompiler(catalog, "v1.0");
  const [{ createSurface }] = compiler.compile(`surface("c1")
$/scope = []
root = ChoicePicker("항목", [{label: "시험", value: "trial"}], $/scope, ?required("선택하세요"))`);
  assert.equal(createSurface.catalogId, agentUiCatalogId);
  assert.deepEqual(createSurface.components, [{
    id: "root", component: "ChoicePicker", label: "항목", options: [{ label: "시험", value: "trial" }],
    value: { "@path": "/scope" },
    "@checks": [{ condition: { "@call": "required", args: { value: { "@path": "/scope" } } }, message: "선택하세요" }],
  }]);
});

test("keeps positional weight in display cards when a title is supplied", () => {
  const [{ createSurface }] = compileExpressBlock('surface("diagram")\nroot = Diagram("flowchart TD", 2, title="절차")');
  assert.deepEqual(createSurface.components, [
    { id: "root", component: "Diagram", source: "flowchart TD", weight: 2, title: "절차" },
  ]);
});

test("MessageDigest positional values compile in items, references, title, footer order", () => {
  const [{ createSurface }] = compileExpressBlock(`surface("digest")
root = MessageDigest([{from: "인사팀", status: "확인", kind: "info"}], [{from: "운영팀", summary: "참고"}], "새 알림", "감시 중")`);
  assert.deepEqual(createSurface.components, [{
    id: "root", component: "MessageDigest", title: "새 알림", footer: "감시 중",
    items: [{ from: "인사팀", status: "확인", kind: "info" }],
    references: [{ from: "운영팀", summary: "참고" }],
  }]);
});

test("rejects per-component catalog declarations in Express and preserves JSON compatibility", () => {
  const explicit = 'catalogId="' + agentUiCatalogId + '"';
  const header = 'surface("review")\n';
  const surfaceCatalog = 'surface("review", ' + explicit + ')\nroot = Text("ok")';
  const [{ createSurface }] = compileExpressBlock(surfaceCatalog);
  assert.equal(createSurface.catalogId, agentUiCatalogId);
  assert.ok(createSurface.components.every(part => !Object.hasOwn(part, "@catalogId")));
  const original = validateBlock(expressBlock(surfaceCatalog), new Map());
  assert.equal(original.kind, "create");

  const cases = [
    [header + 'root = Text("ok", ' + explicit + ')', new Map()],
    [header + 'root = Card(Text("ok", ' + explicit + '))', new Map()],
    ['surface("review", update=true)\nroot = Text("ok", ' + explicit + ')',
      new Map([["review", original.surface]])],
  ];
  for (const [source, known] of cases) {
    const result = validateBlock(expressBlock(source), known);
    assert.equal(result.kind, "error", source);
    assert.match(result.errors[0].path, /\.catalogId$/);
    assert.match(result.errors[0].reason, /부품별 catalogId/);
    assert.throws(() => compileExpressBlock(expressBlock(source).body), /부품별 catalogId/);
  }

  const legacy = { ...text("ok"), "@catalogId": agentUiCatalogId };
  const result = validateBlock(block([create("legacy", [legacy])]), new Map());
  assert.equal(result.kind, "create");
  assert.deepEqual(result.surface.components, [legacy]);
});
