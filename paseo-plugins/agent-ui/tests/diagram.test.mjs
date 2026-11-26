import assert from "node:assert/strict";
import test from "node:test";
import { parseFlowchart } from "../shared/flowchart.ts";
import { curvePoints, layoutDiagram } from "../client/diagram-layout.ts";
import { validateBlock } from "../shared/validate.ts";
import { block, components, create, data } from "./fixtures/a2ui.mjs";

test("parses both declarations, quoted Korean labels, chains and directional edge labels", () => {
  const td = parseFlowchart('flowchart TD\nA["시작; 노드"] -->|진행| B[한국어 중간 노드]-->C; C --> B');
  assert.deepEqual(td, {
    direction: "TD",
    nodes: [{ id: "A", label: "시작; 노드" }, { id: "B", label: "한국어 중간 노드" }, { id: "C", label: "C" }],
    edges: [{ from: "A", to: "B", label: "진행" }, { from: "B", to: "C" }, { from: "C", to: "B" }],
  });
  assert.deepEqual(parseFlowchart("graph LR; A-->B"), {
    direction: "LR", nodes: [{ id: "A", label: "A" }, { id: "B", label: "B" }], edges: [{ from: "A", to: "B" }],
  });
});

test("lays out edges, arrows' endpoints, labels and wrapped node text in both directions", () => {
  for (const direction of ["TD", "LR"]) {
    const label = "한국어 선행 노드를 길게 써서 모두 보이게 합니다.";
    const layout = layoutDiagram(parseFlowchart("flowchart " + direction + "\nA[" + label + "] -->|검토| B[뒤 노드]\nA --> B"));
    const [a, b] = layout.nodes;
    assert.ok(layout.width > 0 && layout.height > 0);
    assert.equal(a.text.replaceAll("\n", ""), label);
    assert.ok(a.height > b.height);
    assert.ok(direction === "TD" ? a.y < b.y : a.x < b.x);
    assert.equal(layout.edges.length, 2);
    const edge = layout.edges[0], end = edge.points.at(-1);
    assert.equal(edge.label.text, "검토");
    assert.ok(Number.isFinite(edge.label.x) && Number.isFinite(edge.label.y));
    assert.ok(edge.points.length >= 2);
    assert.ok(direction === "TD" ? end.y <= b.y - b.height / 2 + 1 : end.x <= b.x - b.width / 2 + 1);
  }
  assert.equal(layoutDiagram(parseFlowchart("graph LR\n__proto__ --> constructor")).nodes.length, 2);
});

test("rejects unsupported interactive, sequence and malformed syntax on creation and updates", () => {
  const invalid = [
    "flowchart TD\nA --> B\nclick A https://example.invalid/",
    "sequenceDiagram\nA->>B: hi",
    "flowchart BT\nA --> B",
    "flowchart TD\nA -->",
    "flowchart LR\nA -->| | B",
    "flowchart LR\nA --> B\nclassDef foo fill:red",
  ];
  const part = { id: "root", component: "Diagram", source: { "@path": "/code" } };
  const createDiagram = code => {
    const message = create("diagram", [part], { code });
    message.createSurface.catalogId = "urn:agent-ui:catalog:1";
    return validateBlock(block([message]), new Map());
  };
  const initial = createDiagram("graph LR\nA --> B");
  assert.equal(initial.kind, "create");
  const known = new Map([["diagram", initial.surface]]);
  for (const source of invalid) {
    assert.throws(() => parseFlowchart(source));
    const result = createDiagram(source);
    assert.equal(result.kind, "error");
    assert.match(result.errors[0].path, /createSurface.*\.source$/);
    const update = validateBlock(block([data("diagram", source, "/code")]), known);
    assert.equal(update.kind, "error");
    assert.equal(update.errors[0].path, "$[0].updateDataModel.value");
    const replace = validateBlock(block([components("diagram", [{ ...part, source }])]), known);
    assert.equal(replace.kind, "error");
    assert.match(replace.errors[0].path, /updateComponents.*\.source$/);
    assert.equal(known.get("diagram").data.code, "graph LR\nA --> B");
  }
});

test("smooths bent edge routes into a curve that keeps both endpoints", () => {
  const route = [{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }];
  const curve = curvePoints(route);
  assert.deepEqual(curve[0], route[0]);
  assert.deepEqual(curve.at(-1), route.at(-1));
  assert.ok(curve.length > route.length);
  assert.ok(!curve.some(point => point.x === 0 && point.y === 100), "the corner is rounded off");
  for (let i = 1; i < curve.length; i++) {
    assert.ok(Math.hypot(curve[i].x - curve[i - 1].x, curve[i].y - curve[i - 1].y) <= 16 + 1e-9);
  }
  assert.deepEqual(curvePoints(route.slice(0, 2)), route.slice(0, 2));
});
