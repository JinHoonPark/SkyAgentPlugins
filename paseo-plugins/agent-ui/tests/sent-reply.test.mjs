import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import ts from "typescript";
import { sentReplyKind, sentReplyRow, transformSentReply } from "../client/transform.ts";
import * as answer from "../shared/answer.ts";

function project(item, phase = "complete") {
  return transformSentReply({ item: Object.freeze({ type: "user_message", ...item }), phase });
}

function sentId(rows, button, surface = "target") {
  const text = answer.composeAnswer(rows, button, surface);
  return answer.replyMessageId(surface, "nonce", answer.replyLayout(rows, button, text));
}

const source = readFileSync(new URL("../client/sent-reply.tsx", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  fileName: "sent-reply.tsx",
  compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
});
const modules = { react: React, "react-native": { Text: "Text", View: "View" }, "../shared/answer.ts": answer };
const exports = {};
new Function("require", "exports", outputText)(name => modules[name], exports);
const { SentReplyMessage } = exports;
const theme = { colors: { foreground: "fg", foregroundMuted: "muted", surface1: "chip", surface2: "bubble", border: "line" } };

function descendants(element) {
  if (!React.isValidElement(element)) return [];
  return [element, ...React.Children.toArray(element.props.children).flatMap(descendants)];
}

test("projects committed identified user replies and preserves source text and normal timeline messages", () => {
  const text = "범위 → 안 A";
  const rows = [{ label: "범위", answers: ["안 A"] }];
  const id = sentId(rows, undefined, "화면/1");
  assert.equal(answer.readReplyMessageId(id).surfaceId, "화면/1");
  assert.equal(project({ text }), undefined);
  assert.equal(project({ text, clientMessageId: 'agent-ui.reply:old:%22target%22' }), undefined);
  assert.equal(project({ text: "먼저 검토해 주세요.", messageId: "native" }), undefined);
  assert.equal(project({ text: "범위 →", clientMessageId: id }), undefined);
  assert.equal(project({ text, clientMessageId: id }, "streaming"), undefined);
  assert.equal(project({ text: '범위 → \t기타 [잘못된 식별자]\t설명' }), undefined);
  const [item] = project({ text, messageId: "native", clientMessageId: id }).items;
  assert.deepEqual(item, { type: "plugin", kind: sentReplyKind, version: 1,
    data: { rows } });
  assert.deepEqual(project({ text, messageId: id }).items[0], item);
  assert.deepEqual(sentReplyRow.parse(item.data), item.data);
});

test("displays numbered headings, stacked choice chips, Other text, and a muted italic unanswered row", () => {
  const rows = [{ label: "범위가 아주 길어도 줄바꿈을 허용할까요?", answers: ["안, A"] },
    { label: "검토", answers: ["문구", "배치, 색 대비"], other: "직접, 작성한\t조건" }, { label: "알림", answers: [] }];
  const text = answer.composeAnswer(rows, undefined, "target");
  const [item] = project({ text, clientMessageId: sentId(rows) }).items;
  const display = item.data.rows;
  assert.deepEqual(display, [rows[0], { ...rows[1], other: "직접, 작성한 조건" }, rows[2]]);
  const bubble = SentReplyMessage({ item, theme, layout: { compact: true } });
  const elements = descendants(bubble);
  const question = elements.find(node => node.type === "Text" && node.props.children === `1. ${rows[0].label}`);
  assert.equal(question.props.style.fontSize, 12);
  assert.equal(question.props.style.color, "muted");
  assert.equal(elements.find(node => node.props.children === "안, A").props.style.fontSize, 14);
  assert.deepEqual(elements.filter(node => node.props.style?.backgroundColor === "chip").map(node => node.props.children), rows[1].answers);
  const empty = elements.find(node => node.props.children === answer.unselected);
  assert.equal(empty.props.style.fontStyle, "italic");
  assert.equal(empty.props.style.color, "muted");
  const output = elements.flatMap(node => React.Children.toArray(node.props.children).filter(child => typeof child === "string")).join(" ");
  assert.match(output, /직접, 작성한 조건/);
  assert.doesNotMatch(output, /\["target"|\t/);
});

test("stacks selected labels in order on wide and compact timelines without changing sent text", () => {
  const rows = [{ label: "검토", answers: ["문구", "배치, 색 대비", "좁은 화면에서는 줄을 바꿔 읽는 긴 선택지"] }];
  const text = answer.composeAnswer(rows, undefined, "target");
  assert.equal(text, "검토 → 문구, 배치, 색 대비, 좁은 화면에서는 줄을 바꿔 읽는 긴 선택지");
  const [item] = project({ text, clientMessageId: sentId(rows) }).items;
  for (const compact of [false, true]) {
    const bubble = SentReplyMessage({ item, theme, layout: { compact } });
    const list = descendants(bubble).find(node => node.type === "View" &&
      React.Children.toArray(node.props.children).some(child => child.props?.style?.backgroundColor === "chip"));
    assert.equal(list.props.style.flexDirection, "column");
    const chips = React.Children.toArray(list.props.children);
    assert.deepEqual(chips.map(chip => chip.props.children), rows[0].answers);
    assert.ok(chips.every(chip => chip.props.style.maxWidth === "100%" && chip.props.numberOfLines === undefined));
  }
});

test("shows a single question number without changing the sent labels", () => {
  const rows = [
    { label: "1. 파일을 어떤 형식으로 저장할까요?", answers: ["텍스트 파일"] },
    { label: "2. 결과를 어떻게 공유할까요?", answers: ["캡처 이미지"] },
    { label: "추가 설명이 필요한가요?", answers: ["필요 없음"] },
    { label: "2.3.4 예제는 누가 확인할까요?", answers: ["검토 담당자"] },
  ];
  const text = answer.composeAnswer(rows, undefined, "target");
  assert.equal(text, [
    "1. 파일을 어떤 형식으로 저장할까요? → 텍스트 파일",
    "2. 결과를 어떻게 공유할까요? → 캡처 이미지",
    "추가 설명이 필요한가요? → 필요 없음",
    "2.3.4 예제는 누가 확인할까요? → 검토 담당자",
  ].join("\n"));
  const [item] = project({ text, clientMessageId: sentId(rows) }).items;
  assert.deepEqual(item.data.rows, rows);
  const bubble = SentReplyMessage({ item, theme, layout: { compact: true } });
  const headings = descendants(bubble)
    .filter(node => node.type === "Text" && node.props.style?.color === "muted")
    .map(node => React.Children.toArray(node.props.children).join(""));
  assert.deepEqual(headings, [
    rows[0].label, rows[1].label, `3. ${rows[2].label}`, `4. ${rows[3].label}`,
  ]);
});

test("draws a full-width divider between reply rows using a contrasting theme token", () => {
  const rows = [{ label: "첫 질문", answers: ["응답"] }, { label: "둘째 질문", answers: [] }, { button: "확정" }];
  // Built-in Paseo dark, Zinc dark, and Paseo light palettes.
  for (const [surface2, border, foregroundMuted] of [
    ["#272A29", "#252B2A", "#A1A5A4"], ["#27272a", "#27272a", "#a1a1aa"], ["#f4f4f5", "#e4e4e7", "#71717a"],
  ]) {
    const colors = { ...theme.colors, surface2, border, foregroundMuted };
    const render = rows => SentReplyMessage({ item: { data: { rows } }, theme: { colors }, layout: { compact: true } });
    const dividers = bubble => descendants(bubble).filter(node => node.type === "View" &&
      node.props.style?.height === 1 && node.props.style.alignSelf === "stretch");
    const bubble = render(rows);
    const lines = dividers(bubble);
    assert.equal(lines.length, rows.length - 1, surface2);
    for (const line of lines) {
      assert.equal(line.props.style.backgroundColor, foregroundMuted);
      assert.notEqual(line.props.style.backgroundColor, bubble.props.style.backgroundColor);
    }
    assert.equal(dividers(render(rows.slice(0, 1))).length, 0);
  }
});

test("keeps unverified composer replies and consecutive answer blocks in the native timeline", () => {
  const first = answer.composeAnswer([{ label: "배치", answers: [], other: "사용자 답" }], undefined, "a");
  const second = answer.composeAnswer([{ label: "검토", answers: ["둘째"] }]);
  const text = first + "\n\n" + second;
  for (const message of [first, second, text, text.replace("검토 → ", "검토: ")]) {
    assert.equal(project({ text: message }), undefined);
  }
});

test("retains verdict group headings and authored button answers", () => {
  const rows = [{ heading: "검토 결과" }, { label: "문구", answers: ["반영"] }];
  const text = answer.composeAnswer(rows, "확정", "target");
  assert.deepEqual(project({ text, clientMessageId: sentId(rows, "확정") }).items[0].data.rows, [...rows, { button: "확정" }]);
});

test("checks recorded row layout after the send RPC trims the outer whitespace", () => {
  const rows = [{ heading: "" }, { label: "", answers: [""] }];
  const text = answer.composeAnswer(rows, undefined, "target");
  assert.deepEqual(project({ text: text.trim(), clientMessageId: sentId(rows) }).items[0].data.rows, [rows[1]]);
});

test("leaves a composer reply with the Other separator removed in the native timeline", () => {
  const rows = [{ label: "범위", answers: ["안 A"], other: "설명" }];
  const text = answer.composeAnswer(rows, undefined, "a");
  const edited = text.replace(", \t기타", "\t기타");
  assert.notEqual(text, edited);
  assert.equal(project({ text: edited, messageId: "composer-id" }), undefined);
  assert.equal(project({ text: edited, clientMessageId: sentId(rows, undefined, "a") }), undefined);
});

test("leaves prose mixed with a composer reply in the native timeline", () => {
  const text = answer.composeAnswer([{ label: "범위", answers: [], other: "설명" }], undefined, "a");
  assert.equal(project({ text: "긴 추가 설명\n".repeat(30) + "\n" + text, messageId: "composer-id" }), undefined);
});
