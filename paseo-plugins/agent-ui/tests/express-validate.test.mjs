import assert from "node:assert/strict";
import test from "node:test";
import { agentUiCatalogId } from "../shared/a2ui.ts";
import { expressCatalog } from "../shared/express-catalog.ts";
import { compileExpressBlock, validateBlock } from "../shared/validate.ts";
import { Catalog, ExpressCompiler } from "../shared/vendor/a2ui-express.js";
import { block } from "./fixtures/a2ui.mjs";
import { boundaryText, comparisonError, dataWithEmptyItems, displayMixSamples, expressBlock, expressSamples } from "./fixtures/express.mjs";

const validate = (body, known = new Map(), changes) => validateBlock(expressBlock(body), known, changes);

test("only adds missing createSurface.dataModel and preserves all other messages", () => {
  const vendor = new ExpressCompiler(Catalog.fromJson(expressCatalog, "v1.0", agentUiCatalogId), "v1.0");
  const before = vendor.compile(expressSamples.create);
  assert.equal(Object.hasOwn(before[0].createSurface, "dataModel"), false);
  const after = compileExpressBlock(expressSamples.create);
  assert.deepEqual(after, [{ ...before[0], createSurface: { ...before[0].createSurface, dataModel: {} } }]);
  for (const key of ["dataModel", "update", "template", "check"]) {
    assert.deepEqual(compileExpressBlock(expressSamples[key]), vendor.compile(expressSamples[key]), key);
  }
  assert.deepEqual(compileExpressBlock(expressSamples.remove), vendor.compile('deleteSurface("main")'));
});

test("requires a declared surface and retains explicit main through create, update and delete", () => {
  const known = new Map();
  const first = validate(expressSamples.create, known);
  assert.equal(first.id, "main");
  assert.equal(first.kind, "create");
  known.set(first.id, first.surface);
  let applied;
  const changed = validate(expressSamples.update, known, changes => { applied = changes; });
  assert.equal(changed.kind, "update");
  assert.deepEqual(changed.surface.data, { label: "변경" });
  assert.equal(changed.surface.components[0].text, "변경");
  assert.deepEqual(applied.map(change => change.componentIds ?? change.path), [["root"], ["label"]]);
  assert.deepEqual(validate(expressSamples.remove, known), { kind: "update", id: "main", surface: null });
  assert.deepEqual(validateBlock(expressBlock(expressSamples.remove, "ui"), known), validate(expressSamples.remove, known));
  assert.match(validate(expressSamples.undeclared).errors[0].reason, /surface 선언/);
  assert.match(validate(expressSamples.multiple).errors[0].reason, /같은 UI 식별자/);
});

test("rejects mixing display-only and interactive components in both formats, on create and update", () => {
  for (const { create: source, update, previous } of displayMixSamples()) {
    assert.match(validate(source).errors[0].reason, /같은 UI에 둘 수 없다/);
    const generated = compileExpressBlock(source);
    const json = validateBlock(block(generated), new Map()).errors[0];
    assert.equal(json.path, "$[0].createSurface.components[2].component");
    assert.deepEqual(validate(source).errors, [{ ...json, path: "display.component" }]);
    const base = validate(previous);
    assert.equal(base.kind, "create");
    const known = new Map([["main", base.surface]]);
    assert.match(validate(update, known).errors[0].reason, /같은 UI에 둘 수 없다/);
    const jsonUpdate = validateBlock(block(compileExpressBlock(update)), known).errors[0];
    assert.equal(jsonUpdate.path, "$[0].updateComponents.components[0].component");
    assert.deepEqual(validate(update, known).errors, [{ ...jsonUpdate, path: "display.component" }]);
  }
});

test("reports Express syntax, compiler, component, data and message locations", () => {
  const cases = [
    [expressSamples.syntax, "줄 3:0", /Express 문법.*Syntax error/],
    ['surface("main")\nroot = Text("한😀") @', "줄 2:18", /Express 문법.*Syntax error/],
    [expressSamples.unknownProperty, "root.extra", /Express 부품.*not a valid property/],
    [expressSamples.missingProperty, "root.text", /Express 부품.*missing required property/],
    [expressSamples.unknownComponent, "$", /Express 부품.*not defined/],
    [expressSamples.explicitId, "actual.unknown", /not a valid property/],
    [expressSamples.ambiguousComponent, "$", /missing required property/],
    [expressSamples.enumError, "root.type", /not a valid enum choice/],
    [comparisonError,
      "root.rows[0].cells", /비교 대상 수와 같은 수/],
    [expressSamples.update, "updateComponents", /아직 생성되지 않았거나/],
  ];
  for (const [body, path, reason] of cases) {
    const [error] = validate(body).errors;
    assert.equal(error.path, path, body);
    assert.match(error.reason, reason);
  }
  const base = validate(dataWithEmptyItems);
  const known = new Map([["main", base.surface]]);
  const [error] = validate(expressSamples.invalidData, known).errors;
  assert.deepEqual(error, { ordinal: 1, path: "$/items/4", reason: "유효한 데이터 경로가 필요하다." });
});

test("measures the normalized JSON in UTF-8 at 65,536 bytes", () => {
  for (const prefix of ["한xxxx", "한😀"]) {
    const atLimit = boundaryText(65_536).replace("한xxxx", prefix);
    const overLimit = boundaryText(65_537).replace("한xxxx", prefix);
    assert.equal(Buffer.byteLength(JSON.stringify(compileExpressBlock(atLimit))), 65_536);
    const result = validate(atLimit);
    assert.equal(result.kind, "create");
    assert.ok(result.surface.components[0].text.startsWith(prefix));
    assert.match(validate(overLimit).errors[0].reason, /64 KiB/);
  }
});

test("compilation output is deterministic per sample and 1,000 seeded truncations never throw", () => {
  const valid = ["create", "dataModel", "update", "remove", "template", "check"].map(key => expressSamples[key]);
  for (const body of valid) {
    const expected = compileExpressBlock(body);
    for (let i = 0; i < 100; i++) {
      assert.deepEqual(compileExpressBlock(body), expected);
      assert.deepEqual(compileExpressBlock(body + "\n// repeat " + i), expected);
    }
  }
  const samples = Object.values(expressSamples);
  let seed = 0x405ad;
  for (let i = 0; i < 1000; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const sample = samples[i % samples.length];
    assert.doesNotThrow(() => validate(sample.slice(0, seed % (sample.length + 1))));
  }
});
test("MessageDigest rejects invalid entries and requires literal HTTP(S) links", () => {
  const item = 'from: "인사팀", status: "확인", kind: "info"';
  const reference = 'from: "운영팀", summary: "안내"';
  const validate = (args, prelude = "") => validateBlock(expressBlock(
    'surface("digest")\n' + prelude + "root = MessageDigest(" + args + ")"), new Map());
  for (const args of [
    "", "items=[], references=[]",
    'items=[{status: "확인", kind: "info"}]', 'items=[{from: "인사팀", kind: "info"}]',
    'items=[{from: "인사팀", status: "확인"}]', 'items=[{from: "인사팀", status: "확인", kind: "other"}]',
    'items=[{from: "  ", status: "확인", kind: "info"}]', 'items=[{from: "인사팀", status: "  ", kind: "info"}]',
    'references=[{from: "운영팀", summary: "  "}]', 'references=[{from: "운영팀"}]',
    'items=[{' + item + ', reply: "답장"}]', 'references=[{' + reference + ', reply: "답장"}]',
  ]) assert.equal(validate(args).kind, "error", args);

  for (const [field, value] of [["items", item], ["references", reference]]) {
    for (const url of ['"javascript:alert(1)"', '"file:///C:/a"', '"data:text/plain,a"', '"slack://open"', '"not a url"',
      "$/url", 'formatString(value="https://example.com/a")']) {
      assert.equal(validate(field + "=[{" + value + ", url: " + url + "}]",
        '$/url = "https://example.com/a"\n').kind, "error", field + " " + url);
    }
    for (const url of ["https://example.com/a", "http://example.com/a"]) {
      assert.equal(validate(field + "=[{" + value + ", url: " + JSON.stringify(url) + "}]").kind, "create", field + " " + url);
    }
  }
});

test("MessageDigest is the only part of an Express surface on create and update", () => {
  const start = 'surface("digest")\n';
  const digest = 'MessageDigest(items=[{from: "인사팀", status: "확인", kind: "info"}])';
  const validate = (source, known = new Map()) => validateBlock(expressBlock(source), known);
  for (const extra of [
    'Button(caption, Event("apply"))\ncaption = Text("확인")',
    'ChoicePicker("선택?", [{label: "예", value: "yes"}], [])', 'CheckBox("확인", false)',
    'ApprovalCard("승인?", "초안 작성", "문서", true)',
    'VerdictList("판정?", [{id: "yes", label: "반영"}], [{id: "draft", label: "초안"}])',
    'Text("확인")',
  ]) {
    const result = validate(start + "root = " + digest + "\nextra = " + extra);
    assert.equal(result.kind, "error", extra);
    assert.match(result.errors[0].reason, /받은 메시지·알림 묶음/, extra);
    if (!extra.startsWith("Text")) assert.match(result.errors[0].reason, /버튼 또는 질문·입력 부품/, extra);
  }
  assert.equal(validate(start + 'root = Column([digest])\ndigest = ' + digest).kind, "error");
  const original = validate(start + "root = " + digest);
  const update = validate('surface("digest", update=true)\nextra = Text("확인")', new Map([["digest", original.surface]]));
  assert.equal(update.kind, "error");
});
