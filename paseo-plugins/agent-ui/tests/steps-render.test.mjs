import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import ts from "typescript";
import * as functions from "../client/functions.ts";

const source = readFileSync(new URL("../client/steps.tsx", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  fileName: "steps.tsx",
  compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
});
const loadSteps = new Function("require", "exports", outputText);
const View = "View";
const Text = "Text";

const colors = { surface1: "surface1", accent: "accent", border: "border", foreground: "foreground",
  foregroundMuted: "foregroundMuted", statusSuccess: "statusSuccess", statusDanger: "statusDanger" };
const items = [{ label: "검증", status: "done" }, { label: "게시", status: "current", detail: "진행 중" },
  { label: "완료 확인", status: "pending" }];

function renderAtWidth(width) {
  const modules = {
    react: { ...React, useState: () => [width, () => {}] },
    "react-native": { View, Text },
    "./functions.ts": functions,
  };
  const exports = {};
  loadSteps(name => modules[name], exports);
  return exports.StepsView({ part: { items }, colors, data: {}, scope: [] }).props.children;
}

test("uses the same centered column for every horizontal marker, label and detail", () => {
  const row = renderAtWidth(600);
  assert.equal(row.props.style.flexDirection, "row");
  const layers = React.Children.toArray(row.props.children);
  const columns = layers.filter(entry => entry.props.style.flex === 1);
  assert.equal(columns.length, items.length);
  columns.forEach((column, index) => {
    assert.equal(column.props.style.alignItems, "center");
    const [marker, label, detail] = React.Children.toArray(column.props.children);
    assert.equal(marker.type, View);
    assert.equal(marker.props.style.width, 24);
    assert.equal(marker.props.style.backgroundColor, items[index].status === "current" ? colors.accent : colors.surface1);
    assert.equal(label.type, Text);
    assert.equal(label.props.children, items[index].label);
    assert.equal(detail?.props.children, items[index].detail);
  });
  const connectors = layers.slice(0, -columns.length);
  assert.equal(connectors.length, items.length - 1);
  connectors.forEach(({ props }, index) => {
    const { position, left, width, top, height } = props.style;
    assert.equal(position, "absolute");
    assert.ok(Math.abs(parseFloat(left) - (index + 0.5) * 100 / items.length) < 1e-9);
    assert.ok(Math.abs(parseFloat(width) - 100 / items.length) < 1e-9);
    assert.equal(top + height / 2, 12);
  });
});

test("keeps vertical markers and connectors to the left of their labels", () => {
  const list = renderAtWidth(200);
  assert.equal(list.props.style.flexDirection, "column");
  const [first, middle, last] = React.Children.toArray(list.props.children);
  for (const [index, item] of [first, middle, last].entries()) {
    assert.equal(item.props.style.flexDirection, "row");
    const [rail, text] = React.Children.toArray(item.props.children);
    const [marker, connector] = React.Children.toArray(rail.props.children);
    assert.equal(marker.props.style.backgroundColor, index === 1 ? colors.accent : undefined);
    assert.equal(connector?.props.style.width, index < 2 ? 1 : undefined);
    const [label] = React.Children.toArray(text.props.children);
    assert.equal(label.props.style.textAlign, "left");
  }
});
