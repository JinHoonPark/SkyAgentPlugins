import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import ts from "typescript";
import * as layout from "../client/chart-layout.ts";
import * as functions from "../client/functions.ts";

const source = readFileSync(new URL("../client/chart.tsx", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  fileName: "chart.tsx",
  compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
});
const loadChart = new Function("require", "exports", outputText);
const colors = { surface2: "surface2", accent: "accent", border: "border", foreground: "foreground", foregroundMuted: "foregroundMuted" };
const points = Array.from({ length: 5 }, (_, index) => ({ x: "좁은 화면용 긴 한글 분류명 " + (index + 1), y: 123456 }));

function chartAtWidth(type, width) {
  const modules = {
    react: { ...React, useState: () => [width, () => {}] },
    "react-native": { View: "View", Text: "Text" },
    "./chart-layout.ts": layout,
    "./functions.ts": functions,
  };
  const exports = {};
  loadChart(name => modules[name], exports);
  const part = { type, title: "회귀 확인", series: [{ label: "처리량", points }] };
  const children = React.Children.toArray(exports.ChartView({ part, colors, data: {}, scope: [] }).props.children);
  assert.equal(children.length, 1, "the chart body renders only the plot");
  const [body] = children;
  return body.type(body.props);
}

function descendants(node) {
  if (!React.isValidElement(node)) return [];
  return [node, ...React.Children.toArray(node.props.children).flatMap(descendants)];
}

function lineLabels(chart) {
  const elements = descendants(chart);
  return {
    values: elements.filter(node => node.type === "Text" && node.props.children === "123456" && node.props.style.textAlign === "center"),
    categories: elements.filter(node => node.type === "Text" && points.some(({ x }) => x === node.props.children)),
    markers: elements.filter(node => node.type === "View" && node.props.style?.width === 7),
  };
}

test("keeps a positive bar width for five long Korean labels in a 96px chart and keeps the wide row layout", () => {
  const firstRow = chart => React.Children.toArray(chart.props.children)[0];
  assert.equal(layout.shouldStackBars(96), true);
  assert.equal(layout.shouldStackBars(600), false);
  const narrow = firstRow(chartAtWidth("bar", 96));
  const track = descendants(narrow).find(node => node.props.style?.backgroundColor === colors.surface2);
  const rowWidth = narrow.props.style.flexDirection === "row" ? 96 * (1 - 0.32) - 8 - 62 : 96;
  assert.ok(rowWidth > 0, "the bar track must have positive width");
  assert.equal(track.props.children.props.style.width, "100%");
  assert.ok(descendants(narrow).some(node => node.props.children === points[0].x));
  assert.ok(descendants(narrow).some(node => node.props.children === "123456"));
  const wide = firstRow(chartAtWidth("bar", 600));
  const [label, plot] = React.Children.toArray(wide.props.children);
  assert.equal(wide.props.style.flexDirection, "row");
  assert.equal(label.props.style.width, "32%");
  assert.equal(plot.props.style.marginRight, 62);
});

test("thins overlapping line labels in a 96px plot without dropping points or changing wide plots", () => {
  const narrowLayout = layout.lineChartLayout([{ points }], 96, 168);
  const boxes = layout.lineChartLabels(narrowLayout.points[0], 96);
  assert.deepEqual(boxes.values, [{ left: 0, width: 64 }, undefined, undefined, undefined, undefined]);
  assert.deepEqual(boxes.categories, [{ left: 0, width: 48 }, undefined, undefined, undefined, { left: 48, width: 48 }]);
  const narrow = lineLabels(chartAtWidth("line", 96));
  assert.equal(narrow.markers.length, points.length);
  for (const labels of [narrow.values, narrow.categories]) {
    assert.ok(labels.length > 0 && labels.length < points.length);
    for (const [index, label] of labels.entries()) {
      const next = labels[index + 1];
      if (next) assert.ok(label.props.style.left + label.props.style.width <= next.props.style.left);
    }
  }
  const wide = lineLabels(chartAtWidth("line", 600));
  assert.deepEqual(wide.categories.map(label => label.props.children), points.map(({ x }) => x));
  assert.equal(wide.values.length, points.length);
  assert.equal(wide.markers.length, points.length);
});
