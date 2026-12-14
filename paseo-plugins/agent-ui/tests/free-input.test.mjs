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
import { action as renderedAction, clientRenderer, label as renderedLabel } from "./fixtures/client-renderer.mjs";

const source = readFileSync(new URL("../client/render.tsx", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source + "\nexport { Choices };", {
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
    }, useRef: value => ({ current: value }), useMemo: compute => compute(), useEffect: effect => effect(), useLayoutEffect: effect => effect(), useSyncExternalStore: (_, get) => get() },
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

test("the gallery preview renders the same text and actions as a real card", () => {
  const stage = renderer(jsonSurface([choice("first")]));
  const texts = ui => descendants(ui).filter(node => node.type === "Text")
    .map(node => React.Children.toArray(node.props.children).join(""));
  const real = stage.render();
  assert.deepEqual(texts(stage.render({}, undefined, { preview: true })), texts(real));
  assert.deepEqual(["보내기", "입력창에 담기"].map(label => action(real, label).disabled), [true, true]);
});

test("appends Other to each ChoicePicker and opens one multiline input only for that question", () => {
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
    assert.equal(otherField(choiceCard(stage, stage.render())).multiline, true);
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
    assert.equal(otherField(card()).value, "앞, 선택\n뒤\n끝");
    action(stage.render(), "보내기").onPress();
    assert.match(stage.sent[1].text, /앞, 선택\n\t\t뒤\n\t\t끝$/);
    const restored = renderer(surface);
    const answered = () => choiceCard(restored, restored.render({ answered: true }, stage.sent[1].text));
    assert.deepEqual(selected(answered()), [multiple, true]);
    assert.equal(otherField(answered()).value, "앞, 선택\n뒤\n끝");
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

function keyEvent(extra = {}) {
  const calls = { prevented: false, stopped: false };
  return { nativeEvent: { key: "Enter", ...extra },
    preventDefault() { calls.prevented = true; },
    stopPropagation() { calls.stopped = true; }, calls };
}

test("Other wraps and grows up to six lines then scrolls, and shrinks after deletion", () => {
  const stage = renderer(jsonSurface([choice("first")]));
  const field = () => otherField(choiceCard(stage, stage.render()));
  other(choiceCard(stage, stage.render())).onPress();
  assert.equal(field().multiline, true);
  assert.equal(field().style.height, 36);
  assert.equal(field().style.lineHeight, 20);
  assert.equal(field().blurOnSubmit, false);
  for (const [contentHeight, height, scrolling] of [[76, 76, false], [220, 136, true], [36, 36, false]]) {
    field().onContentSizeChange({ nativeEvent: { contentSize: { height: contentHeight } } });
    assert.equal(field().style.height, height);
    assert.equal(field().scrollEnabled, scrolling);
  }
});

test("Other web textarea measures wrapped rows and can shrink from its previous fixed height", () => {
  const stage = renderer(jsonSurface([{ ...choice("first"), displayStyle: "chips" }]));
  const card = () => choiceCard(stage, stage.render());
  other(card()).onPress();
  const field = () => otherField(card());
  const measure = (contentHeight, expectedHeight) => {
    const props = field();
    const input = { style: { height: props.style.height + "px" }, scrollTop: 10,
      get scrollHeight() { return Math.max(contentHeight, parseInt(this.style.height) - 2); } };
    props.ref.current = input;
    props.onLayout();
    assert.equal(field().style.height, expectedHeight);
    assert.equal(input.style.height, props.style.height + "px");
    assert.equal(input.scrollTop, 10);
  };
  measure(74, 76);
  measure(240, 136);
  measure(34, 36);
});

test("Other keyboard actions match buttons, including empty, Shift, IME and locked or disabled states", () => {
  const stage = renderer(jsonSurface([choice("first"), choice("second")]));
  const field = (flags = {}, text) => otherField(choiceCard(stage, stage.render(flags, text)));
  other(choiceCard(stage, stage.render())).onPress();
  options(choiceCard(stage, stage.render(), 1))[0].props.onPress();
  const empty = keyEvent();
  field().onKeyPress(empty);
  assert.equal(empty.calls.prevented, true);
  assert.equal(stage.sent.length, 0);
  field().onChangeText("첫째\n둘째");
  for (const extra of [{ shiftKey: true }, { isComposing: true }, { keyCode: 229 }, { key: "a" }]) {
    const event = keyEvent(extra);
    field().onKeyPress(event);
    assert.equal(event.calls.prevented, false);
    assert.equal(stage.sent.length, 0);
  }
  for (const [kind, button, extra] of [["send", "보내기", {}], ["draft", "입력창에 담기", { ctrlKey: true }]]) {
    const event = keyEvent(extra);
    field().onKeyPress(event);
    assert.deepEqual(event.calls, { prevented: true, stopped: true });
    action(stage.render(), button).onPress();
    assert.equal(stage.sent.at(-1).kind, kind);
    assert.deepEqual(stage.sent.at(-1), stage.sent.at(-2));
  }
  const count = stage.sent.length;
  for (const flags of [{ busy: true }, { available: false }, { pending: true }, { answered: true }]) {
    const lockedField = field(flags, stage.sent[0].text);
    for (const extra of [{}, { ctrlKey: true }]) lockedField.onKeyPress(keyEvent(extra));
    assert.equal(stage.sent.length, count);
  }
});

test("Other Enter checks all required questions before sending or drafting", () => {
  const second = { ...choice("second"), value: { "@path": "/two" }, "@checks": [
    { condition: { "@call": "required", args: { value: { "@path": "/two" } } }, message: "필수" },
  ] };
  const stage = renderer(jsonSurface([choice("first"), second]));
  const card = () => choiceCard(stage, stage.render());
  other(card()).onPress();
  otherField(card()).onChangeText("답변");
  for (const extra of [{}, { ctrlKey: true }]) {
    otherField(card()).onKeyPress(keyEvent(extra));
    assert.equal(stage.sent.length, 0);
    assert.deepEqual([...tree(stage.render()).view.errors.values()], ["필수"]);
  }
});

test("multiline Other retains blank lines and answer-like text in multiple rows and sent reply display", () => {
  const surface = jsonSurface([choice("first"), choice("second")]);
  const stage = renderer(surface);
  const values = ["첫째\n\nsecond → 선택\n\t\t들여쓰기", "다음\n끝"];
  for (const [index, text] of values.entries()) {
    other(choiceCard(stage, stage.render(), index)).onPress();
    otherField(choiceCard(stage, stage.render(), index)).onChangeText(text);
  }
  for (const button of ["보내기", "입력창에 담기"]) action(stage.render(), button).onPress();
  assert.equal(stage.sent[0].text, stage.sent[1].text);
  const fresh = renderer(surface);
  const ui = fresh.render({ answered: true }, stage.sent[0].text);
  for (const [index, text] of values.entries()) assert.equal(otherField(choiceCard(fresh, ui, index)).value, text);
  const rows = values.map((text, index) => ({ label: ["first", "second"][index], answers: [], other: text }));
  const layout = answer.replyLayout(rows, undefined, stage.sent[0].text);
  const messageId = answer.replyMessageId("free-input", "nonce", layout);
  const projected = transform.transformSentReply({ item: { type: "user_message", text: stage.sent[0].text, clientMessageId: messageId }, phase: "complete" });
  assert.deepEqual(projected.items[0].data.rows.map(row => row.other), values.map(text => text.replace(/\t/g, " ")));
});

function shortcutStage(parts) {
  const app = clientRenderer("client/render.tsx");
  const surface = jsonSurface(parts);
  const interaction = respond.createInteraction();
  const sent = [];
  const colors = { foreground: "fg", foregroundMuted: "muted" };
  const show = (flags = {}, answerText) => app.render(app.SurfaceView, {
    surface, surfaceId: "shortcuts", questionVersions: new Map(), colors, interaction,
    readiness: { available: true, busy: false, answered: false, pending: false, ...flags },
    lastHumanSeq: 1, epoch: "test", answerText, onAnswer: (kind, text) => sent.push({ kind, text }),
  });
  const field = id => renderedLabel(show(), id + " 기타 답변").props;
  const pickOther = index => show().filter(node => node?.props?.accessibilityLabel === "기타")[index].props.onPress();
  function expectHints(nodes, visible) {
    for (const [label, hint] of [["보내기", "Enter"], ["입력창에 담기", "Ctrl+Enter"]]) {
      const button = renderedAction(nodes, label);
      const texts = descendants(button).filter(node => node.type === "Text");
      assert.deepEqual(texts.map(node => node.props.children), button ? (visible ? [label, hint] : [label]) : []);
      assert.equal(nodes.filter(node => node === hint).length, visible ? 1 : 0);
      if (visible) {
        assert.ok(texts[1].props.style.fontSize < (texts[0].props.style.fontSize ?? 14));
        assert.equal(texts[1].props.style.color, colors.foregroundMuted);
      }
    }
  }
  return { show, field, pickOther, expectHints, sent, unmount: () => app.render(() => null) };
}

test("shortcut hints appear once inside their actions while any Other field with text is focused", () => {
  const { show, field, pickOther, expectHints } = shortcutStage([choice("first"), { ...choice("second"), displayStyle: "chips" }]);
  expectHints(show(), false);
  pickOther(0);
  pickOther(1);
  field("first").onChangeText("첫째");
  expectHints(show(), false);
  field("first").onFocus();
  expectHints(show(), true);
  field("second").onFocus();
  field("first").onBlur(); // A late blur from the old input must not clear the new focus.
  expectHints(show(), false);
  field("second").onChangeText("둘째");
  expectHints(show(), true);
  field("second").onChangeText(" \n\t");
  expectHints(show(), false);
  field("second").onChangeText("둘째 다시");
  expectHints(show(), true);
  field("second").onBlur();
  expectHints(show(), false);
  field("first").onFocus();
  expectHints(show(), true);
  pickOther(0); // Deselecting an Other removes the input even without a browser blur event.
  expectHints(show(), false);
  pickOther(0);
  field("first").onChangeText("포커스 없음");
  expectHints(show(), false);
});

test("shortcut hints disappear on action disable, lock and page changes, and do not reappear on return without focus", () => {
  const { show, field, pickOther, expectHints, sent } = shortcutStage(["first", "second", "third", "fourth"].map(choice));
  pickOther(0);
  field("first").onFocus();
  field("first").onChangeText("답변");
  expectHints(show(), true);
  for (const flags of [{ busy: true }, { available: false }, { pending: true }]) {
    expectHints(show(flags), false);
    assert.equal(renderedAction(show(flags), "보내기").props.disabled, true);
  }
  expectHints(show(), true);
  field("first").onKeyPress(keyEvent());
  assert.equal(sent.length, 1);
  expectHints(show({ answered: true }, sent[0].text), false);
  // Reopen the editable test surface, then move to another page without blur.
  field("first").onFocus();
  expectHints(show(), true);
  renderedAction(show(), "다음").props.onPress();
  expectHints(show(), false);
  renderedAction(show(), "이전").props.onPress();
  expectHints(show(), false);
});

test("hidden shortcut hints occupy no space and keep the ordinary action structure", () => {
  const { show, field, pickOther, expectHints } = shortcutStage([choice("first")]);
  const shape = nodes => ["보내기", "입력창에 담기"].map(label => {
    const button = renderedAction(nodes, label);
    return { style: button.props.style, children: React.Children.toArray(button.props.children)
      .map(child => ({ type: child.type, style: child.props.style })) };
  });
  const ordinary = shape(show());
  pickOther(0);
  field("first").onFocus();
  expectHints(show(), false);
  assert.deepEqual(shape(show()), ordinary);
  field("first").onChangeText("답변");
  expectHints(show(), true);
  assert.notDeepEqual(shape(show()), ordinary);
  field("first").onBlur();
  expectHints(show(), false);
  const blurred = shape(show());
  // Enabled opacity differs from the initial disabled actions; layout and children must not.
  assert.deepEqual(blurred.map(item => ({ ...item, style: { ...item.style, opacity: 0.5 } })), ordinary);
  field("first").onFocus();
  field("first").onChangeText("");
  assert.deepEqual(shape(show()), ordinary);
});

test("pressing a hinted action preserves Other focus until the existing onPress runs", () => {
  for (const [label, kind] of [["보내기", "send"], ["입력창에 담기", "draft"]]) {
    const { show, field, pickOther, expectHints, sent } = shortcutStage([choice("first")]);
    pickOther(0);
    field("first").onFocus();
    field("first").onChangeText("답변");
    expectHints(show(), true);
    const button = renderedAction(show(), label).props;
    assert.equal(typeof button.onMouseDown, "function");
    let prevented = false;
    button.onMouseDown({ button: 2, preventDefault() { prevented = true; } });
    assert.equal(prevented, false);
    button.onMouseDown({ button: 0, preventDefault() { prevented = true; } });
    // Model the browser default focus transfer only if mousedown was not cancelled.
    if (!prevented) field("first").onBlur();
    assert.equal(prevented, true);
    expectHints(show(), true);
    assert.equal(sent.length, 0);
    renderedAction(show(), label).props.onPress();
    assert.deepEqual(sent, [{ kind, text: answer.composeAnswer([{ label: "first", answers: [], other: "답변" }], undefined, "shortcuts") }]);
    field("first").onBlur();
    expectHints(show(), false);
    assert.equal(renderedAction(show(), label).props.onMouseDown, undefined);
  }
});

test("blur from a different card or outside press defers only hint removal through pointer release and click", async t => {
  const listeners = new Map();
  const host = {
    addEventListener(type, handler, capture) {
      assert.equal(capture, true);
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(handler);
    },
    removeEventListener(type, handler, capture) {
      assert.equal(capture, true);
      listeners.get(type)?.delete(handler);
    },
    emit(type, event = {}) {
      for (const handler of [...listeners.get(type) ?? []]) handler(event);
    },
    count() { return [...listeners.values()].reduce((sum, handlers) => sum + handlers.size, 0); },
  };
  const originalWindow = globalThis.window;
  globalThis.window = host;
  const upper = shortcutStage([choice("upper")]);
  const lower = shortcutStage([choice("lower")]);
  t.after(() => {
    upper.unmount();
    lower.unmount();
    globalThis.window = originalWindow;
  });
  upper.pickOther(0);
  upper.field("upper").onChangeText("첫째 카드");
  upper.field("upper").onFocus();
  upper.expectHints(upper.show(), true);
  renderedAction(lower.show(), "선택").props.onPress();
  const lowerButton = renderedAction(lower.show(), "보내기").props;
  assert.equal(lowerButton.onMouseDown, undefined);
  assert.ok(host.count() > 0);

  host.emit("pointerdown", { pointerId: 1, buttons: 1 });
  host.emit("blur", { target: {} }); // Captured descendant blur is not a window blur.
  upper.field("upper").onBlur();
  upper.expectHints(upper.show(), true);
  assert.equal(renderedAction(upper.show(), "보내기").props.onMouseDown, undefined,
    "holding layout does not pretend the Other is still focused");
  host.emit("pointerup", { pointerId: 1, buttons: 0 });
  upper.expectHints(upper.show(), true); // Keep the clicked target in place through the click.
  lowerButton.onPress();
  assert.deepEqual(lower.sent, [{ kind: "send", text: "lower → 선택" }]);
  assert.equal(upper.sent.length, 0);
  await new Promise(resolve => setTimeout(resolve, 0));
  upper.expectHints(upper.show(), false);
  assert.equal(host.count(), 0);

  // Ordinary focus transfer (such as Tab) must not hold the hint.
  upper.field("upper").onFocus();
  upper.expectHints(upper.show(), true);
  upper.field("upper").onBlur();
  upper.expectHints(upper.show(), false);
  assert.equal(host.count(), 0);

  // A press outside the card (e.g. a touch gesture) may be cancelled rather than clicked.
  upper.field("upper").onFocus();
  upper.expectHints(upper.show(), true);
  host.emit("pointerdown", { pointerId: 2, buttons: 1 });
  upper.field("upper").onBlur();
  upper.expectHints(upper.show(), true);
  host.emit("pointercancel", { pointerId: 2, buttons: 0 });
  await new Promise(resolve => setTimeout(resolve, 0));
  upper.expectHints(upper.show(), false);
  assert.equal(host.count(), 0);

  // Recover when a release occurs outside the window, or the window loses focus.
  for (const [type, event] of [["pointermove", { pointerId: 5, buttons: 0 }], ["blur", { target: host }]]) {
    upper.field("upper").onFocus();
    upper.expectHints(upper.show(), true);
    host.emit("pointerdown", { pointerId: 5, buttons: 1 });
    upper.field("upper").onBlur();
    await new Promise(resolve => setTimeout(resolve, 0));
    upper.expectHints(upper.show(), true);
    host.emit(type, event);
    await new Promise(resolve => setTimeout(resolve, 0));
    upper.expectHints(upper.show(), false);
    assert.equal(host.count(), 0);
  }

  // Only losing focus may be deferred, never loss of the actual shortcut eligibility.
  for (const blurred of [false, true]) {
    for (const flags of [{ busy: true }, { available: false }, { pending: true }, { answered: true }]) {
      upper.field("upper").onFocus();
      upper.expectHints(upper.show(), true);
      host.emit("pointerdown", { pointerId: 6, buttons: 1 });
      if (blurred) upper.field("upper").onBlur();
      upper.expectHints(upper.show(), true);
      const invalid = upper.show(flags);
      upper.expectHints(invalid, false);
      if (!flags.answered) {
        for (const label of ["보내기", "입력창에 담기"]) assert.equal(renderedAction(invalid, label).props.disabled, true);
        const input = renderedLabel(invalid, "upper 기타 답변").props;
        input.onKeyPress(keyEvent());
        input.onKeyPress(keyEvent({ ctrlKey: true }));
        assert.equal(upper.sent.length, 0);
      }
      assert.equal(host.count(), 0, "invalid eligibility cancels the hold");
      upper.expectHints(upper.show(), !blurred);
      upper.field("upper").onBlur();
      upper.expectHints(upper.show(), false);
      host.emit("pointerup", { pointerId: 6, buttons: 0 });
    }
  }

  // Another answered Other must not keep the hint alive when the last focused one is cleared.
  const multiple = shortcutStage([choice("first"), choice("second")]);
  t.after(() => multiple.unmount());
  multiple.pickOther(0);
  multiple.pickOther(1);
  multiple.field("second").onChangeText("다른 답변");
  for (const blurred of [false, true]) {
    multiple.field("first").onChangeText("첫 답변");
    multiple.field("first").onFocus();
    multiple.expectHints(multiple.show(), true);
    host.emit("pointerdown", { pointerId: 7, buttons: 1 });
    if (blurred) multiple.field("first").onBlur();
    multiple.expectHints(multiple.show(), true);
    multiple.field("first").onChangeText(blurred ? " \n\t" : "");
    const cleared = multiple.show();
    multiple.expectHints(cleared, false);
    assert.equal(renderedAction(cleared, "보내기").props.disabled, false, "the other question still has an answer");
    const input = renderedLabel(cleared, "first 기타 답변").props;
    input.onKeyPress(keyEvent());
    input.onKeyPress(keyEvent({ ctrlKey: true }));
    assert.equal(multiple.sent.length, 0);
    assert.equal(host.count(), 0);
    multiple.field("first").onChangeText("새 답변");
    multiple.expectHints(multiple.show(), !blurred);
    multiple.field("first").onBlur();
    multiple.expectHints(multiple.show(), false);
    host.emit("pointerup", { pointerId: 7, buttons: 0 });
  }
  // Multiple pointers must not release each other's hold; unmount cleans up pending listeners/timer.
  upper.field("upper").onFocus();
  upper.expectHints(upper.show(), true);
  host.emit("pointerdown", { pointerId: 3, buttons: 1 });
  host.emit("pointerdown", { pointerId: 4, buttons: 1 });
  upper.field("upper").onBlur();
  host.emit("pointerup", { pointerId: 3, buttons: 0 });
  await new Promise(resolve => setTimeout(resolve, 0));
  upper.expectHints(upper.show(), true);
  host.emit("pointerup", { pointerId: 4, buttons: 0 });
  upper.unmount();
  assert.equal(host.count(), 0);
  await new Promise(resolve => setTimeout(resolve, 0));
});