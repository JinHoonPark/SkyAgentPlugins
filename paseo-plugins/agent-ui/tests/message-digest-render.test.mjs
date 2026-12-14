import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import ts from "typescript";
import * as answers from "../client/answers.ts";
import * as cardHeader from "../client/card-header.ts";
import * as functions from "../client/functions.ts";
import * as inputState from "../client/input-state.ts";
import * as pagination from "../client/pagination.ts";
import * as respond from "../client/respond.ts";
import * as statusColor from "../client/status-color.ts";
import * as a2ui from "../shared/a2ui.ts";
import { replyLock } from "../shared/answer-state.ts";
import * as surfaceTree from "../shared/surface-tree.ts";
import { instructions } from "../server/instructions.ts";
import { segmentAnswer } from "../shared/segment.ts";
import { validateBlock } from "../shared/validate.ts";

const example = segmentAnswer(instructions()).find(block => block.raw?.includes('surface("digest-1")'));
const checked = validateBlock(example, new Map());
assert.equal(checked.kind, "create", JSON.stringify(checked.errors));
const sample = checked.surface;
const colors = { surface1: "#fafafa", surface2: "#eeeeee", statusDanger: "#ff0000", statusWarning: "#cc8800",
  foreground: "#171717", foregroundMuted: "#525252" };

function compile(file, suffix = "") {
  const source = readFileSync(new URL("../client/" + file, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source + suffix, {
    fileName: file, compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  });
  return new Function("require", "exports", outputText);
}
const loadCard = compile("surface-card.tsx");
const loadDigest = compile("message-digest.tsx");
const loadRender = compile("render.tsx");

function renderer(surface = sample, open = async () => {}) {
  const opened = [];
  const answersSent = [];
  let failedLinks = new Set();
  const modules = {
    react: { ...React, useEffect: effect => effect(), useLayoutEffect: effect => effect(), useRef: value => ({ current: value }), useMemo: compute => compute(),
      useState: initial => [initial, () => {}], useSyncExternalStore: (_, get) => get() },
    "react-native": { View: "View", Text: "Text", Pressable: "Pressable", Switch: "Switch", Image: "Image" },
    "@getpaseo/plugin/client": { async openExternalUrl(url) { opened.push(url); await open(url); } },
    "./answers.ts": answers,
    "./card-header.ts": cardHeader,
    "./functions.ts": functions,
    "./input-state.ts": inputState,
    "./pagination.ts": pagination,
    "./respond.ts": respond,
    "./status-color.ts": statusColor,
    "../shared/a2ui.ts": a2ui,
    "../shared/surface-tree.ts": surfaceTree,
  };
  const load = (run, overrides) => {
    const exports = {};
    run(name => overrides?.[name] ?? modules[name] ?? {}, exports);
    return exports;
  };
  modules["./surface-card.tsx"] = load(loadCard);
  modules["./message-digest.tsx"] = load(loadDigest, { react: { ...React,
    useState: () => [failedLinks, update => { failedLinks = update(failedLinks); }],
  } });
  const { SurfaceView } = load(loadRender);
  const interaction = respond.createInteraction();
  return { opened, answersSent, render(flags = {}) {
    const readiness = { available: true, busy: false, answered: false, pending: false, ...flags };
    const view = SurfaceView({ surface, surfaceId: "digest-1", questionVersions: new Map(), colors, interaction,
      readiness, lastHumanSeq: 1, epoch: "test", onAnswer: kind => answersSent.push(kind) });
    const tree = children(view)[0];
    const card = children(tree.type(tree.props))[0];
    const rendered = expand(card);
    return { view, rendered, header: children(rendered)[0], body: children(children(rendered)[1]),
      links: descendants(rendered).filter(node => node.props?.onPress), questionCount: tree.props.view.questionCount };
  } };
}

const children = node => React.Children.toArray(node.props.children);
function expand(node) {
  if (!React.isValidElement(node)) return node;
  if (typeof node.type === "function") return expand(node.type(node.props));
  return React.cloneElement(node, {}, children(node).map(expand));
}
function descendants(node) {
  return React.isValidElement(node) ? [node, ...children(node).flatMap(descendants)] : [node];
}
const texts = node => descendants(node).filter(value => typeof value === "string");
const withPart = changes => ({ ...sample, components: [{ ...sample.components[0], ...changes }] });

test("message rows group the deadline and link and show the present details in order", () => {
  const { body } = renderer().render();
  const [first, second] = body.map(children);
  assert.equal(first[0].props.style.flexDirection, "row");
  assert.equal(first[0].props.style.flexWrap, "wrap");
  const right = children(first[0])[1];
  assert.equal(right.props.style.flexWrap, "nowrap");
  assert.equal(right.props.style.marginLeft, "auto");
  assert.deepEqual(texts(right), ["직접 판단", "원문"]);
  assert.deepEqual(texts(first[0]), ["보낸 사람 A · DM", "직접 판단", "원문"]);
  assert.deepEqual(texts(second[0]), ["보낸 사람 B · DM", "직접 신청 · 금요일까지", "원문"]);

  const [{ url, where, ...item }] = sample.components[0].items;
  const [withoutLink] = renderer(withPart({ items: [item] })).render().body;
  assert.deepEqual(texts(children(withoutLink)[0]), ["보낸 사람 A", "직접 판단"]);
});

test("detail labels sit above their values with spacing and a single rule before the summary", () => {
  const { body } = renderer().render();
  const [first, second] = sample.components[0].items;
  const expected = [
    [["보낸 것", first.sent], ["첨부", first.attachment], ["앞선 대화", first.context], ["요점", first.summary]],
    [["보낸 것", second.sent], ["요점", second.summary]],
  ];
  for (const [index, pairs] of expected.entries()) {
    const [, detailGroup] = children(body[index]);
    assert.equal(detailGroup.type, "View");
    const fields = children(detailGroup);
    assert.deepEqual(fields.map(texts), pairs);
    for (const [fieldIndex, field] of fields.entries()) {
      const [label, value] = children(field);
      assert.equal(label.type, "Text");
      assert.equal(value.type, "Text");
      assert.equal(label.props.style.fontSize, 12);
      assert.equal(label.props.style.color, colors.foregroundMuted);
      assert.equal(value.props.style.color, colors.foreground);
      assert.ok(detailGroup.props.style.gap > field.props.style.gap);
      assert.equal(field.props.style.borderTopWidth, fieldIndex === fields.length - 1 ? 1 : undefined);
    }
  }
});

test("omits the summary rule when the summary or preceding details are absent", () => {
  const item = { from: "운영팀", status: "확인", kind: "info" };
  const { body } = renderer(withPart({ items: [item, { ...item, summary: "요약만" },
    { ...item, attachment: "첨부만" }, { ...item, attachment: "첨부 파일", summary: "요약" }] })).render();
  const detailGroups = body.slice(0, 4).map(row => children(row)[1]);
  assert.equal(detailGroups[0], undefined);
  const detailFields = detailGroups.slice(1).map(children);
  assert.deepEqual(detailFields.map(fields => fields.map(texts)), [
    [["요점", "요약만"]], [["첨부", "첨부만"]], [["첨부", "첨부 파일"], ["요점", "요약"]],
  ]);
  assert.deepEqual(detailFields.map(fields => fields.map(field => field.props.style.borderTopWidth)),
    [[undefined], [undefined], [undefined, 1]]);
});

test("references flow in one text row between the items and footer", () => {
  const { body } = renderer().render();
  assert.equal(body.length, 4);
  const [referenceLine] = children(body[2]);
  assert.equal(referenceLine.type, "Text");
  assert.equal(children(body[2]).length, 1);
  assert.equal(texts(referenceLine).join(""), "참고 · 보낸 사람 C(#general) 일정 확인 원문 · 보낸 사람 D(#general) 이모지 반응");
  assert.deepEqual(texts(body[3]), ["대기모드 계속 감시 중"]);
});

test("the header counts unique statuses in encounter order and gives failure precedence over warning", () => {
  const renderHeader = props => renderer(withPart(props)).render().header;
  const { items, references } = sample.components[0];
  const header = renderHeader({});
  assert.deepEqual(texts(header), ["Slack 새 메시지 · 09:00", "직접 판단 1 · 직접 신청 1 · 참고 2"]);
  assert.equal(children(header)[0].props.style.backgroundColor, colors.statusDanger);
  const warning = renderHeader({ title: "   ", items: [items[1], items[0], items[1]].map(item => ({ ...item, kind: "warning" })) });
  assert.deepEqual(texts(warning), ["받은 메시지", "직접 신청 2 · 직접 판단 1 · 참고 2"]);
  assert.equal(children(warning)[0].props.style.backgroundColor, colors.statusWarning);
  const referenceOnly = renderHeader({ title: undefined, items: undefined, references });
  assert.deepEqual(texts(referenceOnly), ["받은 메시지", "참고 2"]);
  assert.equal(referenceOnly.props.style.backgroundColor, colors.surface2);
  const title = { "@call": "formatString", args: { value: "알림 · ${/time}" } };
  const boundTitle = renderer({ ...withPart({ title }), data: { time: "14:32" } }).render().header;
  assert.equal(texts(boundTitle)[0], "알림 · 14:32");
});

test("only the original links are interactive, including on past, answered and busy blocks", async () => {
  const { items, references } = sample.components[0];
  for (const flags of [{}, { answered: true }, { pending: true }, { busy: true }]) {
    const app = renderer();
    const { view, rendered, links, questionCount } = app.render(flags);
    assert.equal(questionCount, 0);
    const visible = [...texts(view), ...texts(rendered)].join(" ");
    assert.doesNotMatch(visible, /https?:\/\/|보내기|입력창에 담기|질문 \d+\/|응답됨/);
    assert.ok(!descendants(rendered).some(node => ["Pressable", "Button", "Switch", "Image"].includes(node.type)));
    assert.equal(links.length, 3);
    const urls = [...items, ...references].flatMap(({ url }) => url ?? []);
    for (const [index, link] of links.entries()) {
      assert.equal(link.props.accessibilityRole, "link");
      assert.deepEqual(texts(link), ["원문"]);
      assert.ok(!link.props.disabled);
      await link.props.onPress();
      assert.deepEqual(app.opened, urls.slice(0, index + 1));
    }
    assert.deepEqual(app.answersSent, []);
  }
});

test("a digest remains one card during a pending reply to another surface", async () => {
  const reply = { after: 1, messageId: "reply", epoch: "test", surfaceId: "other", originKey: "other", text: "확인" };
  const lock = replyLock([reply], "test", "digest-1");
  assert.equal(lock, "agent");
  const app = renderer();
  const { view, links, questionCount } = app.render({ pending: lock === "agent" });
  assert.equal(questionCount, 0);
  await links[0].props.onPress();
  assert.deepEqual(app.opened, [sample.components[0].items[0].url]);
  assert.deepEqual(app.answersSent, []);
  assert.deepEqual(children(view).slice(1).flatMap(texts), []);
});

test("a rejected item or reference link displays an error below its own content", async () => {
  const error = "원문을 열지 못했습니다.";
  const app = renderer(sample, async () => { throw new Error("fixture"); });
  const { links } = app.render();
  await links[0].props.onPress();
  let { body } = app.render();
  assert.deepEqual(texts(children(body[0]).at(-1)), [error]);
  assert.ok(!texts(body[1]).includes(error));
  assert.ok(!texts(body[2]).includes(error));
  await links[2].props.onPress();
  ({ body } = app.render());
  assert.deepEqual(texts(children(body[2]).at(-1)), [error]);
  assert.deepEqual(app.answersSent, []);
});
