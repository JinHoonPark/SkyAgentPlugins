import assert from "node:assert/strict";
import test from "node:test";
import { barChartScale, chartSegment, chartValueText, lineChartLayout } from "../client/chart-layout.ts";
import { stepsSummary } from "../client/steps-state.ts";
import { cardHeaderTint } from "../client/card-header.ts";
import { agentUiCatalogId } from "../shared/a2ui.ts";
import { validateBlock } from "../shared/validate.ts";
import { block, components, create } from "./fixtures/a2ui.mjs";

const bar = { id: "speed", component: "Chart", type: "bar", title: "플러그인 설치 시간", unit: "초", highlight: "1.2.0 (번들)",
  series: [{ label: "설치", points: [{ x: "1.0.0 (npm install)", y: 50 }, { x: "1.0.1 (번들)", y: 1.7 }, { x: "1.2.0 (번들)", y: 1.6 }] }] };
const line = { id: "trend", component: "Chart", type: "line", title: "패키지 테스트 수 추이", unit: "건",
  series: [{ label: "테스트", points: [{ x: "1.0.1", y: 110 }, { x: "복원 1차", y: 118 }, { x: "카드", y: 129 }, { x: "1.2.0", y: 137 }] }] };
const stats = { id: "summary", component: "StatTiles", items: [{ value: "137", label: "테스트 통과", kind: "success" },
  { value: "1.6초", label: "설치 준비", delta: "48초 단축" }, { value: "0", label: "실패", kind: "success" }] };
const steps = { id: "progress", component: "Steps", items: [{ label: "리베이스", status: "done" }, { label: "검증", status: "done" },
  { label: "MR", status: "current", detail: "파이프라인 16166 실행 중" }, { label: "병합", status: "pending" }, { label: "게시", status: "pending" }] };

function validate(parts, vendor = true, data = {}) {
  const message = create("visuals", [
    { id: "root", component: "Column", children: parts.map(part => part.id) }, ...parts,
  ], data);
  if (vendor) message.createSurface.catalogId = agentUiCatalogId;
  return validateBlock(block([message]), new Map());
}

test("accepts the four prototype examples under the Agent UI catalog", () => {
  const result = validate([bar, line, stats, steps]);
  assert.equal(result.kind, "create", JSON.stringify(result));
  for (const part of [bar, line, stats, steps]) {
    assert.equal(validate([part], false).kind, "error");
    assert.equal(validate([{ ...part, "@catalogId": agentUiCatalogId }], false).kind, "create");
    assert.equal(cardHeaderTint(part), "surface2");
  }
  const points = line.series[0].points.map(({ x, y }) => ({ x, y: -y }));
  assert.equal(validate([{ ...line, series: [...line.series, { label: "둘째", points }, { label: "셋째", points }] }]).kind, "create");
  assert.equal(validate([{ ...steps, items: [{ label: "실패", status: "failed" }] }]).kind, "create");
  const bound = { ...bar, title: { "@path": "/title" } };
  assert.equal(validate([bound], true, { title: "검증" }).kind, "create");
  assert.equal(validate([bound], true, { title: "" }).kind, "error");
});

test("rejects invalid ranges, series, tiles and step statuses", () => {
  const negative = [{ ...bar.series[0], points: [{ x: "음수", y: -1 }] }];
  const wrongOrder = { ...line.series[0], points: line.series[0].points.toReversed() };
  const wrongLength = { ...line.series[0], points: line.series[0].points.slice(1) };
  for (const part of [
    { ...bar, series: negative }, { ...bar, series: [bar.series[0], bar.series[0]] }, { ...bar, series: [] },
    { ...line, series: Array(4).fill(line.series[0]) }, { ...line, series: [...line.series, wrongOrder] },
    { ...line, series: [...line.series, wrongLength] }, { ...line, series: [{ label: "빈 계열", points: [] }] },
    { ...stats, items: Array(7).fill(stats.items[0]) }, { ...stats, items: [] },
    { ...steps, items: [] }, { ...steps, items: [{ label: "잘못된 단계", status: "warning" }] },
  ]) assert.equal(validate([part]).kind, "error", JSON.stringify(part));
});

test("accepts all nine display-only and interactive combinations at creation", () => {
  const inputs = [
    [{ id: "choice", component: "ChoicePicker", label: "고를까요?", value: [], options: [{ label: "예", value: "yes" }] }],
    [{ id: "check", component: "CheckBox", label: "확인", value: false }],
    [{ id: "button", component: "Button", child: "caption", action: { event: { name: "send" } } },
      { id: "caption", component: "Text", text: "보내기" }],
  ];
  const verdicts = [bar, stats, steps].flatMap(part => inputs.map(([input, child]) => {
    const result = validate(child ? [part, input, child] : [part, input]);
    return [part.component, input.component, result.kind];
  }));
  assert.deepEqual(verdicts, [bar, stats, steps].flatMap(part => inputs.map(([input]) => [part.component, input.component, "create"])));
});

test("accepts adding a question to an existing chart and still allows a comparison with a question", () => {
  const choice = { id: "choice", component: "ChoicePicker", label: "고를까요?", value: [], options: [{ label: "예", value: "yes" }] };
  const comparison = { id: "comparison", component: "ComparisonTable", targets: ["안"], rows: [{ criterion: "값", cells: ["3"] }] };
  assert.equal(validate([comparison, choice]).kind, "create");
  const initial = validate([bar]);
  assert.equal(initial.kind, "create");
  const known = new Map([["visuals", initial.surface]]);
  const changed = validateBlock(block([components("visuals", [
    { id: "root", component: "Column", children: [bar.id, choice.id] }, choice,
  ])]), known);
  assert.equal(changed.kind, "update");
  assert.ok(changed.surface.components.some(part => part.id === choice.id));
  assert.deepEqual(known.get("visuals"), initial.surface);
});

test("computes proportional bars and zero-based ticks including all-zero data", () => {
  assert.deepEqual(barChartScale([50, 1.7, 1.6]), { ratios: [1, 1.7 / 50, 1.6 / 50], ticks: [0, 25, 50] });
  assert.deepEqual(barChartScale([0, 0]), { ratios: [0, 0], ticks: [0, 0, 0] });
});

test("lays out lines and segments on shared padded axes", () => {
  const { ticks, points } = lineChartLayout([{ points: [{ y: 0 }, { y: 10 }] }, { points: [{ y: 5 }, { y: 0 }] }], 140, 120);
  assert.deepEqual(ticks, [11, 5, -1]);
  assert.deepEqual(points.map(line => line.map(p => p.x)), [[20, 120], [20, 120]]);
  assert.ok(points[0][0].y > points[1][0].y && points[1][0].y > points[0][1].y);
  assert.deepEqual(chartSegment({ x: 5, y: 8 }, { x: 8, y: 12 }),
    { left: 5, top: 7, width: 5, rotation: Math.atan2(4, 3) + "rad" });
  assert.deepEqual(lineChartLayout([{ points: [{ y: 0 }] }], 140, 120).points, [[{ x: 70, y: 60 }]]);
  const extremes = lineChartLayout([{ points: [{ y: -Number.MAX_VALUE }, { y: Number.MAX_VALUE }] }], 140, 120);
  assert.ok(extremes.ticks.every(Number.isFinite));
  assert.equal(chartValueText(Number.MAX_VALUE).includes("Infinity"), false);
});

test("counts only completed steps", () => {
  assert.equal(stepsSummary(steps.items), "2/5");
  assert.equal(stepsSummary([...steps.items, { status: "failed" }]), "2/6");
});
