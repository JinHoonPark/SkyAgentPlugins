import assert from "node:assert/strict";
import test from "node:test";
import { create, data, entry, fenced, text } from "./fixtures/a2ui.mjs";
import contribute from "../index.server.ts";
import { blockKind, proseKind, transformAnswer } from "../client/transform.ts";
import { instructions } from "../server/instructions.ts";
import { makeRepairHandler } from "../server/repair.ts";
import { answerSettings, fenceLanguage, readFenceLanguage, settingsHint } from "../shared/settings.ts";
import { isA2uiBody, segmentAnswer } from "../shared/segment.ts";
import { replayTimeline } from "../shared/timeline.ts";
import { validateBlock } from "../shared/validate.ts";
import { expressFence, expressSamples } from "./fixtures/express.mjs";

const fence = "```";
const ui = value => fence + "ui\n" + (typeof value === "string" ? value : JSON.stringify(value)) + "\n" + fence + "\n";
const blocks = source => segmentAnswer(source).filter(part => part.kind === "block");
const ready = values => ({ read: async () => ({ status: "ready", revision: "1", values }) });

test("the compatibility setting is off by default and selects exactly one fence language", async () => {
  assert.deepEqual(answerSettings.schema.parse({}), { betterPaseoCompat: false, templates: [] });
  assert.equal(answerSettings.scope, "host");
  assert.equal(fenceLanguage({ betterPaseoCompat: false }), "a2ui");
  assert.equal(fenceLanguage({ betterPaseoCompat: true }), "ui");
  assert.equal(fenceLanguage(undefined), "a2ui");
  assert.equal(await readFenceLanguage(ready({ betterPaseoCompat: true })), "ui");
  assert.equal(await readFenceLanguage(ready({ betterPaseoCompat: false })), "a2ui");
  assert.equal(await readFenceLanguage({ read: async () => ({ status: "invalid", revision: "1", error: "x" }) }), "a2ui");
  assert.equal(await readFenceLanguage({ read: async () => { throw new Error("fixture"); } }), "a2ui");
  assert.equal(await readFenceLanguage(undefined), "a2ui");
});

test("the settings description points to the Better Paseo option", () => {
  assert.ok(settingsHint.includes("Messages > Let genui render interactive replies"));
});

test("both modes teach the same Express bodies in the selected fence", () => {
  const off = instructions("a2ui");
  const on = instructions("ui");
  assert.equal(off, instructions());
  assert.doesNotMatch(off, /```ui/);
  const openings = prompt => prompt.split("\n").filter(line => /^ {0,3}(`{3,}|~{3,})\S/.test(line));
  assert.deepEqual([...new Set(openings(off))], ["```a2ui-express"]);
  assert.deepEqual([...new Set(openings(on))], ["```ui"]);
  assert.match(on, /마지막 답변에 ui 코드 펜스/);
  assert.match(on, /펜스 안에 Express 문장을 쓴다/);
  assert.match(on, /UI는 사용자와 직접 대화할 때만 쓴다/);
  assert.match(on, /사용자와 직접 대화하지 않으면 결정 요청도 상위 에이전트에게 일반 텍스트로만 보낸다/);
  const bodies = prompt => blocks(prompt).map(block => block.body);
  assert.deepEqual(bodies(on), bodies(off));
  const known = new Map();
  for (const block of blocks(on)) {
    const result = validateBlock(block, known);
    assert.equal(result.kind, "create", JSON.stringify(result.errors));
    known.set(result.id, result.surface);
  }
  assert.equal(known.size, 9);
});

test("the session hook follows the saved setting and falls back to a2ui", async () => {
  for (const [settings, expected] of [
    [ready({ betterPaseoCompat: true }), instructions("ui")],
    [ready({ betterPaseoCompat: false }), instructions("a2ui")],
    [{ read: async () => { throw new Error("fixture"); } }, instructions("a2ui")],
  ]) {
    let open;
    const cleanup = contribute({
      addHook(_name, handler) { open = handler; return () => {}; }, on: () => () => {}, handle() {},
      registerSettings(definition) { assert.equal(definition, answerSettings); return settings; },
    });
    const result = await open({ request: { appendSystemPrompt: ["기존"] } });
    assert.deepEqual(result.appendSystemPrompt, ["기존", expected]);
    cleanup();
  }
});

test("ui fences become blocks only for A2UI messages, beside unchanged a2ui fences", () => {
  const message = [create("ui-surface")];
  const mixed = "앞\n" + fenced([create("old")]) + "중간\n" + ui(message) + "뒤";
  const segments = segmentAnswer(mixed);
  assert.deepEqual(segments.map(part => part.kind), ["text", "block", "text", "block", "text"]);
  assert.deepEqual(blocks(mixed).map(block => block.ordinal), [1, 2]);
  assert.equal(segments.map(part => part.raw ?? part.text).join(""), mixed);
  assert.equal(validateBlock(blocks(mixed)[1], new Map()).id, "ui-surface");

  for (const other of [
    "<Card title=\"genui\"><Button>확인</Button></Card>",
    "{\"type\":\"card\",\"children\":[]}",
    "[{\"type\":\"card\",\"title\":\"createSurface 아님\"}]",
    "[{\"note\":\"\\\"createSurface\\\": 문자열 안\"}]",
    "[]",
    "",
  ]) {
    const source = "설명\n" + ui(other);
    assert.deepEqual(segmentAnswer(source), [{ kind: "text", text: source }], other);
    assert.equal(transformAnswer({ item: { type: "assistant_message", text: source }, phase: "complete" }), undefined, other);
  }
  const json = JSON.stringify(message);
  for (const source of [
    fence + "ui.json\n" + json + "\n" + fence + "\n",
    fence + "UI\n" + json + "\n" + fence + "\n",
    fence + "ui a2ui\n" + json + "\n" + fence + "\n",
    "~~~ui\n" + json + "\n~~~\n",
    "~~~~md\n" + ui(message) + "~~~~\n",
  ]) assert.deepEqual(segmentAnswer(source), [{ kind: "text", text: source }], source);
});

test("streaming ui fences wait for an A2UI message name; malformed A2UI stays repairable", () => {
  const json = JSON.stringify([create()]);
  const prefix = fence + "ui\n";
  assert.deepEqual(blocks(prefix + "[").length, 0);
  assert.deepEqual(blocks(prefix + "[{\"version\":\"1.0\",").length, 0);
  const partial = prefix + json.slice(0, json.indexOf("{", 30));
  assert.deepEqual(blocks(partial).map(block => block.closed), [false]);
  assert.equal(validateBlock(blocks(partial)[0], new Map()).kind, "error");
  const streaming = transformAnswer({ item: { type: "assistant_message", text: "앞\n" + partial, messageId: "m" }, phase: "streaming" });
  assert.deepEqual(streaming.items.map(item => item.kind), [proseKind, blockKind]);
  assert.equal(streaming.items[1].data.closed, false);

  const malformed = ui("[{\"version\":\"1.0\",\"createSurface\":{\"surfaceId\":\"x\",}]");
  assert.equal(isA2uiBody(blocks(malformed)[0].body), true);
  assert.deepEqual(validateBlock(blocks(malformed)[0], new Map()).errors.map(error => error.reason), ["JSON 문법이 올바르지 않다."]);
  assert.deepEqual(validateBlock(blocks(prefix + json)[0], new Map()).errors.map(error => error.reason), ["UI 블록 펜스가 닫히지 않았다."]);
});

test("history replay mixes a2ui and ui answers into the same surfaces", () => {
  const history = replayTimeline([
    entry(1, "user_message", "질문"),
    entry(2, "assistant_message", fenced([create("shared", [text()], { value: 1 })])),
    entry(3, "assistant_message", ui([data("shared", 2, "/value")])),
    entry(4, "assistant_message", ui("<genui/>")),
  ]);
  assert.equal(history.answers.length, 2);
  assert.deepEqual(history.surfaces.get("shared").data, { value: 2 });
  assert.equal(history.versions.get("shared").answerEnd, 3);
});

test("repair asks for the fence selected by the setting", async () => {
  for (const language of ["a2ui", "ui"]) {
    const bad = language === "ui" ? ui([{ ...create(), version: "0.9" }]) : fenced([{ ...create(), version: "0.9" }]);
    const entries = [entry(1, "user_message", "질문", "original"), entry(2, "assistant_message", bad, "original")];
    const sends = [];
    const agent = {
      id: "agent", metadata: {},
      timeline: {
        subscribe() { return Object.assign(() => {}, { ready: Promise.resolve() }); },
        async refetch() { return { entries: [...entries], hasOlder: false, error: null, epoch: "epoch" }; },
      },
      async send(message) { sends.push(message); },
      async setMetadata() {},
    };
    await makeRepairHandler(async () => language)(agent, "original", true);
    assert.equal(sends.length, 1);
    assert.match(sends[0], new RegExp("한 개씩 " + language + " 코드 펜스로 다시 써라"));
    assert.match(sends[0], /블록 1 \$\[0\]\.version/);
  }
});

test("changing the prompt mode preserves all stored JSON and Express blocks", () => {
  const stored = fenced([create("legacy")]) + ui([create("legacy-ui")]) +
    expressFence(expressSamples.create) + expressFence(expressSamples.update, "ui");
  const entries = [entry(1, "assistant_message", stored)];
  const before = replayTimeline(entries);
  assert.match(instructions(fenceLanguage({ betterPaseoCompat: true })), /마지막 답변에 ui 코드 펜스/);
  assert.deepEqual(replayTimeline(entries), before);
  assert.deepEqual(before.answers[0].blocks.map(({ block }) => block.format), ["json", "json", "express", "express"]);
  assert.equal(before.surfaces.get("main").data.label, "변경");
});
