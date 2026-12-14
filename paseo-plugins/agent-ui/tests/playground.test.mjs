import assert from "node:assert/strict";
import test from "node:test";
import { validateBlock, formatBlockError } from "../shared/validate.ts";
import { newSurfaceOnly, validatePreview } from "../shared/preview.ts";
import { clientRenderer, label } from "./fixtures/client-renderer.mjs";

test("Playground updates the card and preserves every validation diagnostic", () => {
  const app = clientRenderer("client/playground.tsx");
  let body = "";
  const show = () => app.render(app.Playground, { body, onChangeBody: next => { body = next; }, colors: {} });
  const edit = value => {
    const input = label(show(), "Express 문장");
    assert.equal(input.props.multiline, true);
    input.props.onChangeText(value);
    return show();
  };
  const alerts = nodes => nodes.filter(node => node?.props?.accessibilityRole === "alert");
  assert.ok(show().includes("Express 문장을 입력하세요."));
  assert.equal(alerts(show()).length, 0);
  assert.ok(edit('surface("p1")\nroot = Text("안녕")').includes("안녕"));
  for (const [source, path, expectedPaths, restricted] of [
    ['surface("p1")\nroot = Text(', /^줄 \d+:\d+ — /],
    ['surface("p1")\nroot = ApprovalCard()', /^root\.question — /],
    ['surface("p1")\nchild = ApprovalCard(question="q", operation="a", target="b", reversible="wrong", count=-1)',
      /^child\.reversible — /, ["child.reversible", "child.count"], true],
    ['surface("p1")\nroot = ApprovalCard(question="q", operation="a", target="b", reversible="wrong", count=-1)' +
      '\nsurface("p1", update=true)\n$/value = 1',
      /^root\.reversible — /, ["root.reversible", "root.count", "updateDataModel"], true],
    ['surface("p1")\nroot = Column(children=["a","b"])', /^root\.children\[0\] — /],
  ]) {
    const validation = validateBlock({ body: source, format: "express", closed: true, ordinal: 1 }, new Map());
    assert.equal(validation.kind, "error");
    if (expectedPaths) assert.deepEqual(validation.errors.map(error => error.path), expectedPaths);
    const errors = restricted ? [...validation.errors, { ordinal: 1, path: "$", reason: newSurfaceOnly }] : validation.errors;
    const diagnostics = errors.map(formatBlockError);
    assert.match(diagnostics[0], path);
    assert.deepEqual(validatePreview(source).errors, errors);
    const nodes = edit(source);
    assert.ok(!nodes.includes("안녕"));
    assert.deepEqual(alerts(nodes)[0].props.children.map(child => child.props.children), diagnostics);
  }
  for (const source of ['surface("p1", update=true)', 'deleteSurface("p1")',
    'surface("p1", update=true)\ndeleteSurface("p1")',
    'surface("p1")\nroot = Text("first")\nsurface("p1", update=true)\nroot = Text("updated")',
    'surface("p1")\nroot = Text("first")\nsurface("p1", update=true)\n$/value = "updated"',
    'surface("p1")\nroot = Column(children=["child"])\nchild = Text("first")\nsurface("p1")\nchild = Text("updated")',
    'surface("p1")\n$/value = "first"\nroot = Text($/value)\nsurface("p1")\n$/value = "updated"',
    'surface("p1")\nroot = Text("first")\nsurface("p1")',
    'surface("p1")\nroot = Text("first")\ndeleteSurface("p1")',
    'surface("p1")\nroot = Text("first")\nsurface("p2")\nroot = Text("updated")']) {
    const validation = validateBlock({ body: source, format: "express", closed: true, ordinal: 1 }, new Map());
    const errors = validation.kind === "error" ? validation.errors : [];
    const nodes = edit(source);
    assert.ok(!nodes.includes("first") && !nodes.includes("updated"), source);
    assert.deepEqual(alerts(nodes)[0].props.children.map(child => child.props.children),
      [...errors.map(formatBlockError), "$ — " + newSurfaceOnly], source);
  }
  assert.ok(edit('surface("p1")\n$/value = "first"\nroot = Text($/value)').includes("first"));
  assert.ok(edit("").includes("Express 문장을 입력하세요."));
  assert.equal(alerts(show()).length, 0);
});
