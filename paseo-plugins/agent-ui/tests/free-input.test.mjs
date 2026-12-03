import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import ts from "typescript";
import * as answers from "../client/answers.ts";
import { appendToComposer } from "../client/composer.ts";
import * as inputs from "../client/input-state.ts";
import * as pagination from "../client/pagination.ts";
import * as respond from "../client/respond.ts";
import * as functions from "../client/functions.ts";
import * as transform from "../client/transform.ts";
import * as answer from "../shared/answer.ts";
import * as answerStateModule from "../shared/answer-state.ts";
import * as repairState from "../shared/repair-state.ts";
import * as surfaceTree from "../shared/surface-tree.ts";
import * as a2ui from "../shared/a2ui.ts";
import { findBlock, replayTimeline } from "../shared/timeline.ts";
import { validateBlock } from "../shared/validate.ts";
import { block, components, create, entry, fenced } from "./fixtures/a2ui.mjs";
import { expressBlock } from "./fixtures/express.mjs";

const source = readFileSync(new URL("../client/render.tsx", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source + "\nexport { SurfaceView, Choices };", {
  fileName: "render.tsx",
  compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
});
const load = new Function("require", "exports", outputText);

function renderer(surface, interaction = respond.createInteraction(), hostModules = {}) {
  const states = [];
  let cursor = 0;
  const modules = {
    react: { ...React, useState(initial) {
      const index = cursor++;
      if (index === states.length) states.push(initial);
      return [states[index], value => { states[index] = typeof value === "function" ? value(states[index]) : value; }];
    }, useMemo: compute => compute(), useEffect: effect => effect(), useSyncExternalStore: (_, get) => get() },
    "react-native": { View: "View", Text: "Text", TextInput: "TextInput", Pressable: "Pressable" },
    "./surface-card.tsx": { SurfaceCard: "SurfaceCard" },
    "./card-header.ts": { cardHeaderTint: () => "", questionHeading: () => "" },
    "./answers.ts": answers,
    "./functions.ts": functions,
    "./input-state.ts": inputs,
    "./pagination.ts": pagination,
    "./respond.ts": respond,
    "../shared/answer.ts": answer,
    "../shared/a2ui.ts": a2ui,
    "../shared/surface-tree.ts": surfaceTree,
    ...hostModules,
  };
  const exports = {};
  load(name => modules[name] ?? {}, exports);
  const sent = [];
  function render(flags = {}, answerText, historyProps = {}) {
    const readiness = { available: true, busy: false, answered: false, pending: false, ...flags };
    cursor = 0;
    return exports.SurfaceView({ surface, surfaceId: "free-input", version: "test-version", questionVersions: new Map(), colors: {}, interaction, readiness,
      lastHumanSeq: 1, epoch: "test", answerText, onAnswer: (kind, text) => sent.push({ kind, text }), ...historyProps });
  }
  return { render, sent, renderBlock(props) {
    const mounted = exports.makeRenderer();
    try {
      cursor = 0;
      mounted.Block(props);
      cursor = 0;
      const view = mounted.Block(props);
      return view.type(view.props);
    } finally {
      mounted.close();
    }
  }, choices(ui, index = 0) {
    const { node, view } = tree(ui);
    return exports.Choices({ node: node.children[index], view });
  } };
}

function descendants(node) {
  if (!React.isValidElement(node)) return [];
  return [node, ...React.Children.toArray(node.props.children).flatMap(descendants)];
}

const fields = ui => descendants(ui).filter(node => node.type === "TextInput");
const action = (ui, label) => descendants(ui).find(node => node.props.label === label).props;
const tree = ui => React.Children.toArray(ui.props.children)[0].props;
const choice = id => ({ id, component: "ChoicePicker", label: id, options: [{ label: "선택", value: "yes" }], value: [] });
const approval = { id: "approve", component: "ApprovalCard", question: "승인할까요?", operation: "저장", target: "초안", reversible: true };
const verdict = { id: "verdict", component: "VerdictList", question: "어떻게 할까요?",
  options: [{ id: "keep", label: "반영" }], items: [{ id: "title", label: "제목" }] };

function checked(block) {
  const result = validateBlock(block, new Map());
  assert.equal(result.kind, "create", JSON.stringify(result.errors));
  return result.surface;
}

function jsonSurface(parts) {
  const root = { id: "root", component: "Column", children: parts.map(({ id }) => id) };
  const message = create("free-input", [root, ...parts]);
  message.createSurface.catalogId = a2ui.agentUiCatalogId;
  return checked(block([message]));
}

function showHistory(render, history, surfaceId) {
  const { version, answered, answerText } = answerStateModule.answerState(history, surfaceId, history.creationKeys.get(surfaceId));
  return render({ answered }, answerText, {
    surface: history.surfaces.get(surfaceId), questionVersions: history.questionVersions.get(surfaceId),
    surfaceId, version,
  });
}


function choiceCard(render, ui, index = 0) {
  return render.choices(ui, index);
}

const options = card => descendants(card).filter(node => ["radio", "checkbox"].includes(node.props.accessibilityRole));
const other = card => options(card).at(-1).props;
const otherField = card => fields(card).find(node => node.props.accessibilityLabel.endsWith("기타 답변"))?.props;
const selected = card => options(card).map(node => node.props.accessibilityState.checked);

for (const [agentStatus, disabled] of [["closed", false], ["idle", false], ["running", true],
  ["initializing", true], ["error", true], [null, true]]) {
  test(`send and draft actions for a completed question when the agent is ${agentStatus}`, () => {
    const item = entry(2, "assistant_message", fenced([create("surface", [
      { ...choice("root"), value: ["yes"] },
    ])]));
    const snapshot = { ...replayTimeline([item], true), epoch: "test" };
    const [row] = transform.transformAnswer({ item: item.item, phase: "complete" }).items;
    const stage = renderer(undefined, undefined, {
      "@getpaseo/plugin/client": {
        useAgent: (_, select) => agentStatus === null ? null : select({ status: agentStatus, metadata: {} }),
        usePaseo: () => ({ agents: { ref: () => ({ timeline: {} }) } }),
        useComposers: () => [],
        useRpc: () => () => {},
      },
      "./history.ts": { observeHistory: () => ({ subscribe: () => () => {}, snapshot: () => snapshot, close() {} }) },
      "./transform.ts": transform,
      "../shared/answer-state.ts": answerStateModule,
      "../shared/repair-state.ts": repairState,
      "../shared/timeline.ts": { findBlock },
    });
    const ui = stage.renderBlock({ agentId: "agent", host: { id: "host" }, item: row,
      timestamp: new Date(2), theme: { colors: {} } });
    assert.ok(descendants(ui).some(node => node.type === "Text" &&
      React.Children.toArray(node.props.children).join("") === "1/1 선택됨"));
    assert.deepEqual(["보내기", "입력창에 담기"].map(label => action(ui, label).disabled), [disabled, disabled]);
  });
}

test("right-aligns the send and draft actions on every wrapped line", () => {
  const stage = renderer(jsonSurface([choice("first")]));
  const actionRow = descendants(stage.render()).find(node => node.type === "View" &&
    React.Children.toArray(node.props.children).some(child => child.props?.label === "보내기"));
  assert.deepEqual(React.Children.toArray(actionRow.props.children).map(child => child.props.label),
    ["보내기", "입력창에 담기"]);
  assert.equal(actionRow.props.style.flexDirection, "row");
  assert.equal(actionRow.props.style.flexWrap, "wrap");
  assert.equal(actionRow.props.style.justifyContent, "flex-end");
});

test("appends Other to each ChoicePicker and opens one single-line input only for that question", () => {
  const express = checked(expressBlock(`surface("choices")
root = Column(children=["first", "last"])
first = ChoicePicker(label="첫째", options=[{label: "선택", value: "yes"}], value=[])
last = ChoicePicker(label="둘째", options=[{label: "선택", value: "yes"}], value=[])`));
  for (const surface of [jsonSurface([choice("first"), choice("second"), approval, verdict]), express]) {
    const stage = renderer(surface);
    assert.equal(fields(stage.render()).length, 0);
    for (const index of [0, 1]) {
      const card = choiceCard(stage, stage.render(), index);
      assert.equal(options(card).length, 2);
      assert.equal(other(card).accessibilityLabel, "기타");
      assert.equal(otherField(card), undefined);
    }
    other(choiceCard(stage, stage.render())).onPress();
    assert.equal(otherField(choiceCard(stage, stage.render())).multiline, false);
    assert.equal(otherField(choiceCard(stage, stage.render(), 1)), undefined);
    assert.equal(fields(stage.render()).length, 0);
  }
});

test("Other replaces a single selection and can be combined with multiple selections", () => {
  for (const multiple of [false, true]) {
    const surface = jsonSurface([{ ...choice("first"), variant: multiple ? "multipleSelection" : "mutuallyExclusive" }]);
    const stage = renderer(surface);
    const card = () => choiceCard(stage, stage.render());
    options(card())[0].props.onPress();
    action(stage.render(), "보내기").onPress();
    assert.deepEqual(stage.sent, [{ kind: "send", text: "first → 선택" }]);
    other(card()).onPress();
    assert.deepEqual(selected(card()), [multiple, true]);
    otherField(card()).onChangeText("앞, 선택\r\n뒤\n끝");
    assert.equal(otherField(card()).value, "앞, 선택 뒤 끝");
    action(stage.render(), "보내기").onPress();
    assert.match(stage.sent[1].text, /앞, 선택 뒤 끝$/);
    const restored = renderer(surface);
    const answered = () => choiceCard(restored, restored.render({ answered: true }, stage.sent[1].text));
    assert.deepEqual(selected(answered()), [multiple, true]);
    assert.equal(otherField(answered()).value, "앞, 선택 뒤 끝");
    assert.equal(otherField(answered()).editable, false);

    if (!multiple) {
      options(card())[0].props.onPress();
      assert.deepEqual(selected(card()), [true, false]);
      assert.equal(otherField(card()), undefined);
    }
  }
});

test("blank Other leaves even a multi-select question unanswered and typed Other fulfills its own required check", () => {
  const required = path => ({ condition: { "@call": "required", args: { value: { "@path": path } } }, message: path });
  const first = { ...choice("first"), variant: "multipleSelection", value: { "@path": "/one" }, "@checks": [required("/one")] };
  const second = { ...choice("second"), value: { "@path": "/two" }, "@checks": [required("/two")] };
  const stage = renderer(jsonSurface([first, second]));
  const card = (index = 0) => choiceCard(stage, stage.render(), index);
  options(card())[0].props.onPress();
  other(card()).onPress();
  otherField(card()).onChangeText("  \n  ");
  assert.equal(action(stage.render(), "보내기").disabled, true);
  otherField(card()).onChangeText("대안");
  action(stage.render(), "보내기").onPress();
  assert.deepEqual([...tree(stage.render()).view.errors.values()], ["/two"]);
  options(card(1))[0].props.onPress();
  action(stage.render(), "보내기").onPress();
  assert.equal(stage.sent.length, 1);
  otherField(card()).onChangeText("");
  action(stage.render(), "보내기").onPress();
  assert.deepEqual([...tree(stage.render()).view.errors.values()], ["/one"]);
  assert.equal(stage.sent.length, 1);
});

function twoChoiceSurface(id) {
  return create(id, [
    { id: "root", component: "Column", children: ["first", "second"] },
    choice("first"), choice("second"),
  ]);
}

test("restores a composer-edited Other even with local edits, without restoring it on a different surface", async () => {
  const initial = entry(1, "assistant_message", fenced([twoChoiceSurface("primary")]) + fenced([twoChoiceSurface("other")]));
  const before = replayTimeline([initial], true);
  const stage = renderer(before.surfaces.get("primary"));
  const rootFor = (session, history, id) => showHistory(session.render, history, id);
  const card = () => choiceCard(stage, rootFor(stage, before, "primary"));
  other(card()).onPress();
  otherField(card()).onChangeText("원래 답");
  options(choiceCard(stage, rootFor(stage, before, "primary"), 1))[0].props.onPress();
  action(rootFor(stage, before, "primary"), "입력창에 담기").onPress();
  let draft;
  await appendToComposer([{
    context: "agent", prompt: "앞서 작성한 글",
    setPrompt(text) { draft = text; }, focus() {},
  }], stage.sent[0].text);
  const message = draft.replace("원래 답", "선택").replace("second → 선택", "second → (미선택)");
  const history = replayTimeline([initial, entry(2, "user_message", message)], true);
  const restored = choiceCard(stage, rootFor(stage, history, "primary"));
  assert.deepEqual(selected(restored), [false, true]);
  assert.equal(otherField(restored).value, "선택");
  assert.deepEqual(selected(choiceCard(stage, rootFor(stage, history, "primary"), 1)), [false, false]);

  const peer = renderer(before.surfaces.get("other"));
  const peerCard = () => choiceCard(peer, rootFor(peer, before, "other"));
  other(peerCard()).onPress();
  otherField(peerCard()).onChangeText("보내지 않은 글");
  assert.equal(otherField(choiceCard(peer, rootFor(peer, history, "other"))), undefined);

  action(rootFor(peer, before, "other"), "입력창에 담기").onPress();
  await appendToComposer([{
    context: "agent", prompt: message,
    setPrompt(text) { draft = text; }, focus() {},
  }], peer.sent[0].text);
  const combined = replayTimeline([initial, entry(2, "user_message", draft)], true);
  assert.equal(otherField(choiceCard(stage, rootFor(stage, combined, "primary"))).value, "선택");
  assert.equal(otherField(choiceCard(peer, rootFor(peer, combined, "other"))).value, "보내지 않은 글");
});

test("discards Other for a changed question and keeps unaffected choices scoped", () => {
  const initial = entry(1, "assistant_message", fenced([twoChoiceSurface("primary")]));
  const before = replayTimeline([initial], true);
  const stage = renderer(before.surfaces.get("primary"));
  const card = () => choiceCard(stage, showHistory(stage.render, before, "primary"));
  other(card()).onPress();
  otherField(card()).onChangeText("이전 답");
  action(showHistory(stage.render, before, "primary"), "보내기").onPress();
  const updated = entry(3, "assistant_message", fenced([components("primary", [{ ...choice("first"), label: "바뀐 질문" }])]));
  const history = replayTimeline([initial, entry(2, "user_message", stage.sent[0].text), updated], true);
  const fresh = showHistory(stage.render, history, "primary");
  assert.equal(otherField(choiceCard(stage, fresh)), undefined);
  assert.equal(action(fresh, "보내기").disabled, true);
});

test("keeps the local duplicate-label selection when another answer contains Other", () => {
  for (const variant of ["multipleSelection", "mutuallyExclusive"]) {
    const question = {
      ...choice("first"), variant,
      options: [{ label: "동일", value: "a" }, { label: "동일", value: "b" }],
    };
    const surface = jsonSurface([question, choice("second")]);
    const stage = renderer(surface);
    const card = index => choiceCard(stage, stage.render(), index);
    const otherIndex = variant === "multipleSelection" ? 0 : 1;
    options(card(0))[1].props.onPress();
    other(card(otherIndex)).onPress();
    otherField(card(otherIndex)).onChangeText("대안");
    action(stage.render(), "보내기").onPress();

    const answered = stage.render({ answered: true }, stage.sent[0].text);
    assert.equal(tree(answered).view.locked, true);
    assert.deepEqual(selected(choiceCard(stage, answered)), [false, true, otherIndex === 0], variant);
    assert.equal(otherField(choiceCard(stage, answered, otherIndex)).value, "대안");

    const fresh = renderer(surface);
    const withoutLocal = fresh.render({ answered: true }, stage.sent[0].text);
    assert.deepEqual(selected(choiceCard(fresh, withoutLocal)), [false, false, otherIndex === 0], variant);
  }
});

test("restores the last draft for a surface across repeated Other and plain drafts", async () => {
  const peerSurface = twoChoiceSurface("peer");
  peerSurface.createSurface.components[1].label = "다른 화면";
  const initial = entry(1, "assistant_message", fenced([twoChoiceSurface("primary")]) + fenced([peerSurface]));
  const before = replayTimeline([initial], true);
  let prompt = "";
  const append = async (stage, id) => {
    action(showHistory(stage.render, before, id), "입력창에 담기").onPress();
    await appendToComposer([{
      context: "agent", prompt, setPrompt(text) { prompt = text; }, focus() {},
    }], stage.sent.at(-1).text);
  };
  const stage = renderer(before.surfaces.get("primary"));
  const card = () => choiceCard(stage, showHistory(stage.render, before, "primary"));
  const assertLatest = (picked, text) => {
    const history = replayTimeline([initial, entry(2, "user_message", prompt)], true);
    for (const session of [stage, renderer(history.surfaces.get("primary"))]) {
      const restored = choiceCard(session, showHistory(session.render, history, "primary"));
      assert.equal(otherField(restored)?.value, text);
      assert.deepEqual(selected(restored), picked);
    }
  };

  for (const text of ["이전 답", "다시 쓴 답"]) {
    other(card()).onPress();
    otherField(card()).onChangeText(text);
    await append(stage, "primary");
    assertLatest([false, true], text);
    options(card())[0].props.onPress();
    await append(stage, "primary");
    assertLatest([true, false], undefined);
  }

  const peer = renderer(before.surfaces.get("peer"));
  const peerCard = () => choiceCard(peer, showHistory(peer.render, before, "peer"));
  other(peerCard()).onPress();
  otherField(peerCard()).onChangeText("다른 화면 답");
  await append(peer, "peer");
  assertLatest([true, false], undefined);
});

test("a later plain draft with identical questions cannot displace Other if any choice belongs to another surface", async t => {
  for (const differentIndex of [0, 1]) {
    await t.test("different option in row " + (differentIndex + 1), async () => {
      const peerSurface = twoChoiceSurface("peer");
      peerSurface.createSurface.components[differentIndex + 1].options[0].label = "다른 화면 전용";
      const initial = entry(1, "assistant_message", fenced([twoChoiceSurface("primary")]) + fenced([peerSurface]));
      const before = replayTimeline([initial], true);
      const primary = renderer(before.surfaces.get("primary"));
      const peer = renderer(before.surfaces.get("peer"));
      let prompt = "";
      const open = (stage, id) => showHistory(stage.render, before, id);
      const append = async (stage, id) => {
        action(open(stage, id), "입력창에 담기").onPress();
        await appendToComposer([{
          context: "agent", prompt, setPrompt(text) { prompt = text; }, focus() {},
        }], stage.sent.at(-1).text);
      };

      other(choiceCard(primary, open(primary, "primary"))).onPress();
      otherField(choiceCard(primary, open(primary, "primary"))).onChangeText("첫 화면의 답");
      await append(primary, "primary");
      for (const index of [0, 1]) options(choiceCard(peer, open(peer, "peer"), index))[0].props.onPress();
      await append(peer, "peer");

      const history = replayTimeline([initial, entry(2, "user_message", prompt)], true);
      for (const stage of [primary, renderer(history.surfaces.get("primary"))]) {
        const answered = showHistory(stage.render, history, "primary");
        assert.equal(tree(answered).view.locked, true);
        assert.equal(otherField(choiceCard(stage, answered))?.value, "첫 화면의 답");
      }
      const freshPeer = renderer(history.surfaces.get("peer"));
      const plain = showHistory(freshPeer.render, history, "peer");
      assert.deepEqual(selected(choiceCard(freshPeer, plain, differentIndex)), [true, false]);
    });
  }
});
