import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import ts from "typescript";
import * as cardHeader from "../client/card-header.ts";
import * as functions from "../client/functions.ts";
import * as steps from "../client/steps-state.ts";
import * as statusColors from "../client/status-color.ts";
import { agentUiCatalogId } from "../shared/a2ui.ts";
import { surfaceTree } from "../shared/surface-tree.ts";
import { validateBlock } from "../shared/validate.ts";
import { block, components, create, data } from "./fixtures/a2ui.mjs";
import { expressBlock } from "./fixtures/express.mjs";

const modules = {
  react: React,
  "react-native": { View: "View", Text: "Text", Pressable: "Pressable" },
  "./card-header.ts": cardHeader,
  "./functions.ts": functions,
  "./steps-state.ts": steps,
  "./status-color.ts": statusColors,
  "@getpaseo/plugin/client/ui": { Icon: "Icon" },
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
let rowExpansion;
modules.react = { ...React, useState: initial => [rowExpansion ?? initial, update => {
  rowExpansion = update(rowExpansion ?? initial);
}] };
modules["./result-status-list.tsx"] = loadClient("result-status-list.tsx");
modules.react = React;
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

test("renders an adjacent header count, ordered progress and inline checklist answers with optional details", () => {
  const items = [
    { label: "배포 시각을 확인했나요?", status: "예", kind: "success", detail: "오전 11시 26분에 배포되었습니다." },
    { label: "충돌 시각을 확인했나요?", status: "확정 못 함", kind: "warning", detail: "로그에 시각이 없습니다." },
    { label: "표식을 제거했나요?", status: "예", kind: "success" },
    { label: "재처리했나요?", status: "실패", kind: "failure", detail: "재처리 요청에 오류가 반환됐습니다." },
    { label: "팀에 공유했나요?", status: "아직 확인 안 함", kind: "info", detail: "팀 채널 기록을 확인할 예정입니다." },
  ];
  const surface = checked(jsonBlock("ResultStatusList", { title: "확인 항목", items }));
  const colors = { foreground: "#fff", foregroundMuted: "#aaa", surface2: "#333",
    statusSuccess: "#6cb17b", statusWarning: "#c09664", statusDanger: "#d8847b" };
  const card = Tree({ node: surfaceTree(surface), view: { data: surface.data, colors } }).props.children;
  const [header, body] = React.Children.toArray(card.type(card.props).props.children);
  const [, title, count] = React.Children.toArray(header.props.children);
  assert.equal(header.props.style.alignItems, "baseline");
  assert.equal(title.props.style.flex, undefined);
  assert.equal(title.props.children[1].props.children, "확인 항목");
  assert.equal(count.props.children, "실패 1건");
  assert.equal(count.props.style.color, colors.statusDanger);

  const list = body.props.children;
  const [meter, ...rows] = React.Children.toArray(list.type(list.props).props.children);
  const [summary, segments] = React.Children.toArray(meter.props.children);
  const [completed, suffix] = React.Children.toArray(summary.props.children);
  assert.equal(completed.props.children, "5건 중 2건");
  assert.equal(suffix, " 확인 완료");
  const segmentColors = React.Children.toArray(segments.props.children).map(({ props }) =>
    props.children?.props?.style.backgroundColor ?? props.style.backgroundColor);
  const expectedColors = items.map(({ kind }) => colors[statusColors.statusColor[kind]]);
  assert.deepEqual(segmentColors, expectedColors);

  const icons = ["CircleCheck", "TriangleAlert", "CircleCheck", "CircleX", "Info"];
  const kindLabels = ["성공", "경고", "성공", "실패", "정보"];
  assert.equal(rows.length, items.length);
  rows.forEach((row, index) => {
    rowExpansion = undefined;
    const renderRow = () => row.type(row.props);
    const [divider, body] = renderRow().props.children;
    const item = items[index];
    const defaultExpanded = item.kind === "warning" || item.kind === "failure";
    assert.equal(Boolean(divider), index > 0);
    const [line, detail] = React.Children.toArray(body.props.children);
    const [icon, sentence] = line.props.children;
    assert.equal(icon.props.accessibilityLabel, kindLabels[index]);
    assert.equal(icon.props.children.props.name, icons[index]);
    const [label, arrow, result, toggle] = sentence.props.children;
    assert.equal(label, item.label);
    assert.match(arrow.props.children, /→/);
    assert.equal(result.props.style.color, expectedColors[index]);
    assert.equal(result.props.style.fontWeight, "600");
    assert.equal(result.props.children, item.status);
    if (!item.detail) {
      assert.equal(body.type, "View");
      assert.equal(body.props.onPress, undefined);
      assert.ok(!toggle);
      assert.ok(!detail);
      return;
    }
    assert.equal(body.type, "Pressable");
    assert.equal(body.props.accessibilityRole, "button");
    assert.equal(body.props.accessibilityState.expanded, defaultExpanded);
    assert.match(toggle.props.children, defaultExpanded ? /접기.*⌃/ : /자세히.*⌄/);
    assert.equal(detail?.props?.children, defaultExpanded ? item.detail : undefined);
    if (defaultExpanded) assert.equal(detail.props.numberOfLines, 3);

    body.props.onPress();
    const toggledBody = renderRow().props.children[1];
    assert.equal(toggledBody.props.accessibilityState.expanded, !defaultExpanded);
    const [toggledLine, toggledDetail] = toggledBody.props.children;
    assert.match(toggledLine.props.children[1].props.children[3].props.children,
      defaultExpanded ? /자세히.*⌄/ : /접기.*⌃/);
    assert.equal(toggledDetail?.props?.children, defaultExpanded ? undefined : item.detail);
    if (!defaultExpanded) assert.equal(toggledDetail.props.numberOfLines, 3);
    toggledBody.props.onPress();
    assert.equal(renderRow().props.children[1].props.accessibilityState.expanded, defaultExpanded);
  });
});

function renderResultRows(surface, expansionByKey) {
  const view = { data: surface.data, colors: {} };
  const card = Tree({ node: surfaceTree(surface), view }).props.children;
  const [, body] = React.Children.toArray(card.type(card.props).props.children);
  const list = body.props.children;
  const [, ...rows] = React.Children.toArray(list.type(list.props).props.children);
  assert.equal(new Set(rows.map(row => row.key)).size, rows.length);

  // Reuse each row's hook state by React key across renders of this surface.
  return rows.map(row => {
    rowExpansion = expansionByKey.get(row.key);
    const button = row.type(row.props).props.children[1];
    return {
      expanded: button.props.accessibilityState.expanded,
      detail: button.props.children[1]?.props?.children,
      toggle() {
        rowExpansion = expansionByKey.get(row.key);
        button.props.onPress();
        expansionByKey.set(row.key, rowExpansion);
      },
    };
  });
}

test("keeps an expanded result with its item when the same surface reorders rows", () => {
  const first = { label: "확인했나요?", status: "예", kind: "success", detail: "첫 로그에서 확인했습니다." };
  const second = { ...first, detail: "두 번째 로그에서 확인했습니다." };
  const surface = checked(jsonBlock("ResultStatusList", { items: [first, second, first] }));
  const expansionByKey = new Map();
  renderResultRows(surface, expansionByKey)[0].toggle();
  assert.deepEqual(renderResultRows(surface, expansionByKey).map(row => row.expanded), [true, false, false]);
  const updated = validateBlock(block([components("card", [
    { ...surface.components[0], items: [second, first, first] },
  ])]), new Map([["card", surface]]));
  assert.equal(updated.kind, "update", JSON.stringify(updated.errors));
  const rows = renderResultRows(updated.surface, expansionByKey);
  assert.deepEqual(rows.map(row => row.expanded), [false, true, false]);
  assert.equal(rows[1].detail, first.detail);
});

test("keeps an expanded result with its item when a data update reorders bound rows", () => {
  const first = { label: "확인했나요?", status: "예", detail: "첫 로그에서 확인했습니다." };
  const second = { ...first, detail: "두 번째 로그에서 확인했습니다." };
  const items = [0, 1].map(index => ({
    label: { "@path": `/rows/${index}/label` },
    status: { "@path": `/rows/${index}/status` },
    detail: { "@path": `/rows/${index}/detail` },
    kind: "success",
  }));
  const surface = checked(jsonBlock("ResultStatusList", { items }, { rows: [first, second] }));
  const expansionByKey = new Map();
  renderResultRows(surface, expansionByKey)[0].toggle();
  assert.deepEqual(renderResultRows(surface, expansionByKey).map(row => row.expanded), [true, false]);

  const updated = validateBlock(block([data("card", [second, first], "/rows")]), new Map([["card", surface]]));
  assert.equal(updated.kind, "update", JSON.stringify(updated.errors));
  assert.deepEqual(updated.surface.components, surface.components);
  const rows = renderResultRows(updated.surface, expansionByKey);
  assert.deepEqual(rows.map(row => row.expanded), [false, true]);
  assert.equal(rows[1].detail, first.detail);
});

test("ResultStatusList accepts and validates optional detail in JSON and Express", () => {
  const item = { label: "확인했나요?", status: "예", kind: "success" };
  for (const [detail, expressDetail, accepted] of [
    [undefined, "", true],
    ["로그에서 확인했습니다.", ', detail: "로그에서 확인했습니다."', true],
    [{ "@path": "/detail" }, ", detail: $/detail", true],
    ["", ', detail: ""', false],
    ["  ", ', detail: "  "', false],
    [42, ", detail: 42", false],
    [{ "@path": "/missing" }, ", detail: $/missing", false],
  ]) {
    const jsonItem = detail === undefined ? item : { ...item, detail };
    const json = jsonBlock("ResultStatusList", { items: [jsonItem] }, { detail: "로그에서 확인했습니다." });
    const express = expressBlock('surface("card")\n$/detail = "로그에서 확인했습니다."\n' +
      'root = ResultStatusList(items=[{label: "확인했나요?", status: "예", kind: "success"' + expressDetail + "}])");
    for (const input of [json, express]) {
      const result = validateBlock(input, new Map());
      if (accepted) {
        assert.equal(result.kind, "create", JSON.stringify(result.errors));
        assert.deepEqual(result.surface.components[0].items, [jsonItem]);
      } else {
        assert.equal(result.kind, "error");
        assert.match(JSON.stringify(result.errors), /detail/);
      }
    }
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
