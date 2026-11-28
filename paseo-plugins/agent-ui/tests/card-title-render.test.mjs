import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import ts from "typescript";
import * as cardHeader from "../client/card-header.ts";
import * as functions from "../client/functions.ts";
import * as steps from "../client/steps-state.ts";
import { agentUiCatalogId } from "../shared/a2ui.ts";
import { surfaceTree } from "../shared/surface-tree.ts";
import { validateBlock } from "../shared/validate.ts";
import { block, create, data } from "./fixtures/a2ui.mjs";
import { expressBlock } from "./fixtures/express.mjs";

const modules = {
  react: React,
  "react-native": { View: "View", Text: "Text" },
  "./card-header.ts": cardHeader,
  "./functions.ts": functions,
  "./steps-state.ts": steps,
  "./result-status-list.tsx": { ResultStatusListView: "ResultStatusListView" },
  "./diagram.tsx": { DiagramView: "DiagramView" },
  "./chart.tsx": { ChartView: "ChartView" },
  "./stat-tiles.tsx": { StatTilesView: "StatTilesView" },
  "./steps.tsx": { StepsView: "StepsView" },
};

function loadClient(file, suffix = "") {
  const source = readFileSync(new URL("../client/" + file, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source + suffix, {
    fileName: file,
    compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  });
  const exports = {};
  new Function("require", "exports", outputText)(name => modules[name] ?? {}, exports);
  return exports;
}

modules["./surface-card.tsx"] = loadClient("surface-card.tsx");
const { Tree } = loadClient("render.tsx", "\nexport { Tree };");

function cardHeaderTexts(surface) {
  const view = { data: surface.data, colors: {} };
  const card = Tree({ node: surfaceTree(surface), view }).props.children;
  const [header] = React.Children.toArray(card.type(card.props).props.children);
  const [title, status] = React.Children.toArray(header.props.children);
  return [title.props.children[1].props.children, status?.props.children];
}

function jsonBlock(component, props, dataModel = { heading: "작업 제목" }) {
  const message = create("card", [{ id: "root", component, ...props }], dataModel);
  message.createSurface.catalogId = agentUiCatalogId;
  return block([message]);
}

function checked(input) {
  const result = validateBlock(input, new Map());
  assert.equal(result.kind, "create", JSON.stringify(result.errors));
  return result.surface;
}

test("renders Chart title and unit in the card header for JSON and Express", () => {
  const series = [{ label: "처리량", points: [{ x: "변경 후", y: 2 }] }];
  const json = jsonBlock("Chart", { type: "bar", title: "처리 시간", series, unit: "초" });
  const express = expressBlock('surface("card")\nroot = Chart("bar", "처리 시간", [{label: "처리량", points: [{x: "변경 후", y: 2}]}], unit="초")');
  for (const input of [json, express]) {
    assert.deepEqual(cardHeaderTexts(checked(input)), ["처리 시간", "단위: 초"]);
  }
});

const optionalTitles = [
  ["ResultStatusList", { items: [{ label: "검사", status: "통과", kind: "success" }] },
    'items=[{label: "검사", status: "통과", kind: "success"}]', "결과", "1건"],
  ["Diagram", { source: "flowchart TD\nA --> B" }, 'source="""flowchart TD\nA --> B"""', "다이어그램"],
  ["StatTiles", { items: [{ value: "3초", label: "단축 시간" }] }, 'items=[{value: "3초", label: "단축 시간"}]', "요약"],
  ["Steps", { items: [{ label: "검증", status: "done" }] }, 'items=[{label: "검증", status: "done"}]', "진행", "1/1"],
];

for (const [component, props, args, fallback, status] of optionalTitles) {
  test(`${component} accepts optional and bound card titles in JSON and Express`, () => {
    const cases = [
      [undefined, "", fallback],
      ["카드 제목", ', title="카드 제목"', "카드 제목"],
      ["", ', title=""', fallback],
      ["   ", ', title="   "', fallback],
      [{ "@path": "/heading" }, ", title=$/heading", "작업 제목"],
      [{ "@path": "/missing" }, ", title=$/missing", fallback],
    ];
    for (const [title, expressTitle, expected] of cases) {
      const json = jsonBlock(component, { ...props, title });
      const express = expressBlock(`surface("card")\n$/heading = "작업 제목"\nroot = ${component}(${args}${expressTitle})`);
      for (const input of [json, express]) {
        assert.deepEqual(cardHeaderTexts(checked(input)), [expected, status]);
      }
    }
  });


  test(component + " validates bound title templates on create and data updates in JSON and Express", () => {
    const title = { "@call": "formatString", args: { value: { "@path": "/template" } } };
    const validTemplate = "제목: ${/heading}";
    const invalidTemplate = "${/broken";
    const json = template => jsonBlock(component, { ...props, title }, { heading: "작업 제목", template });
    const express = template => expressBlock('surface("card")\n$/heading = "작업 제목"\n$/template = ' +
      JSON.stringify(template) + "\nroot = " + component + "(" + args + ", title=formatString(value=$/template))");
    const cases = [
      [json, block([data("card", invalidTemplate, "/template")])],
      [express, expressBlock('surface("card", update=true)\n$/template = ' + JSON.stringify(invalidTemplate))],
    ];
    for (const [makeBlock, update] of cases) {
      const invalid = validateBlock(makeBlock(invalidTemplate), new Map());
      assert.equal(invalid.kind, "error");
      assert.match(invalid.errors[0].path, /\.title\.args\.value$/);
      assert.match(invalid.errors[0].reason, /보간 표현식이 닫히지 않았다/);

      const surface = checked(makeBlock(validTemplate));
      const known = new Map([["card", surface]]);
      const rejected = validateBlock(update, known);
      assert.equal(rejected.kind, "error");
      assert.equal(rejected.errors[0].path, update.format === "express" ? "$/template" : "$[0].updateDataModel.value");
      assert.match(rejected.errors[0].reason, /보간 표현식이 닫히지 않았다/);
      assert.deepEqual(cardHeaderTexts(known.get("card")), ["제목: 작업 제목", status]);
      assert.deepEqual(cardHeaderTexts(checked(makeBlock(""))), [fallback, status]);
    }
  });

  test(`${component} rejects non-text card titles in JSON and Express`, () => {
    const json = jsonBlock(component, { ...props, title: 42 });
    const express = expressBlock(`surface("card")\nroot = ${component}(${args}, title=42)`);
    for (const input of [json, express]) {
      const result = validateBlock(input, new Map());
      assert.equal(result.kind, "error");
      assert.match(result.errors[0].path + " " + result.errors[0].reason, /title/);
    }
  });
}
