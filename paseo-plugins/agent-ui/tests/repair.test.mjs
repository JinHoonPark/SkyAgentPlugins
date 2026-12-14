import assert from "node:assert/strict";
import test from "node:test";
import { create, data, entry, fenced, text } from "./fixtures/a2ui.mjs";
import { display } from "../client/functions.ts";
import { observeHistory } from "../client/history.ts";
import { blockDisplay } from "../client/transform.ts";
import { repairDisplay, repairMarker, repairMetadata, repairTargets } from "../shared/repair-state.ts";
import { replayTimeline } from "../shared/timeline.ts";
import { makeRepairHandler } from "../server/repair.ts";
import contribute from "../index.server.ts";
import { formatBlockError } from "../shared/validate.ts";
import { expressFence, expressSamples } from "./fixtures/express.mjs";

const bad = fenced([{ ...create(), version: "0.9" }]);
const bad2 = fenced([create("other", [text("bad", "missing-root")])]);
const base = (source = bad) => [entry(1, "user_message", "합성 질문", "original"),
  entry(2, "assistant_message", source, "original")];

function harness(entries, beforeSendRead) {
  const sends = [];
  const metadata = {};
  return {
    id: "agent", entries, sends, metadata,
    timeline: {
      subscribe() { return Object.assign(() => {}, { ready: Promise.resolve() }); },
      async refetch(options) {
        if (options.wholeTurns) await beforeSendRead?.();
        return { entries: [...entries], hasOlder: false, error: null, epoch: "epoch" };
      },
    },
    async send(message, options) {
      sends.push({ message, options });
      entries.push(entry(entries.at(-1).seqStart + 1, "user_message", message, "repair"));
    },
    async setMetadata(patch) { Object.assign(metadata, patch); },
  };
}

function decisions(agent) {
  const history = replayTimeline(agent.entries);
  return history.answers.flatMap(answer => answer.blocks.filter(block => block.result.kind === "error")
    .map(block => repairDisplay(history, answer, block, agent.metadata[repairMetadata] ?? {})));
}

test("turn-ended hook skips Playground agents but still repairs ordinary agents", async () => {
  let turnEnded;
  const cleanup = contribute({
    registerSettings: () => ({}),
    handle() {}, addHook() { return () => {}; },
    on(name, handler) {
      assert.equal(name, "agent.turn_ended");
      turnEnded = handler;
      return () => {};
    },
  });
  try {
    for (const [metadata, shouldRepair] of [
      [{ "agent-ui.playground": true }, false],
      [{ "agent-ui.playground": false }, true],
      [{}, true],
    ]) {
      const agent = harness(base(expressFence(expressSamples.unknownProperty)));
      let refs = 0;
      await turnEnded({
        agent: { id: agent.id, metadata, background: true },
        turnId: "original", outcome: { kind: "completed" },
      }, { paseo: { agents: { ref(id) { refs++; assert.equal(id, agent.id); return agent; } } } });
      assert.equal(refs, Number(shouldRepair));
      assert.equal(agent.sends.length, Number(shouldRepair));
      if (shouldRepair) assert.ok(agent.sends[0].message.startsWith(repairMarker + " "));
    }
  } finally {
    cleanup();
  }
});

test("bundles one or two block errors by original answer and never repeats a request", async () => {
  for (const source of [bad, bad + bad2]) {
    const agent = harness(base(source));
    const repair = makeRepairHandler();
    await Promise.all([repair(agent, "original", true), repair(agent, "original", true)]);
    await makeRepairHandler()(agent, "original", true);
    assert.equal(agent.sends.length, 1);
    const { message, options } = agent.sends[0];
    assert.ok(message.startsWith(repairMarker + " "));
    assert.match(message, /블록 1 \$\[0\]\.version/);
    if (source !== bad) assert.match(message, /블록 2 \$\[0\]\.createSurface\.components/);
    assert.match(message, /새 답변에 오류가 난 블록의 수정본/);
    assert.match(options.messageId, /^[0-9a-f-]{36}$/);
    assert.deepEqual(decisions(agent), source === bad ? ["checking"] : ["checking", "checking"]);
  }
});

test("a user message appearing between validation and send suppresses repair", async () => {
  const entries = base();
  const agent = harness(entries, async () => entries.push(entry(3, "user_message", "새 합성 질문", "newer")));
  await makeRepairHandler()(agent, "original", true);
  assert.equal(agent.sends.length, 0);
  assert.deepEqual(decisions(agent), ["failed"]);
});

test("requests mixed repairs by format and ordinal and preserves valid blocks in both modes", async () => {
  for (const [language, tag] of [["a2ui", "a2ui-express"], ["ui", "ui"]]) {
    const source = bad + fenced([create("valid")]) + expressFence(expressSamples.unknownProperty, tag);
    const agent = harness(base(source));
    const repair = makeRepairHandler(async () => language);
    await repair(agent, "original", true);
    assert.equal(agent.sends.length, 1);
    const { answers } = replayTimeline(agent.entries);
    const [json, valid, express] = answers[0].blocks;
    const message = agent.sends[0].message;
    assert.deepEqual(repairTargets(agent.entries[2]), [json.key, express.key]);
    assert.ok(message.includes("- 블록 3 " + formatBlockError(express.result.errors[0])));
    assert.ok(message.includes("- 블록 1 JSON — " + language + " 코드 펜스"));
    assert.ok(message.includes("- 블록 3 Express — " + tag + " 코드 펜스"));
    assert.ok(!message.includes(valid.key));
    assert.deepEqual(decisions(agent), ["checking", "checking"]);
    agent.entries.push(entry(4, "assistant_message", fenced([create()]) + expressFence(expressSamples.create, tag), "repair"));
    await repair(agent, "repair", true);
    assert.deepEqual(decisions(agent), ["repaired", "repaired"]);
    assert.equal(agent.sends.length, 1);
  }
});

test("renders successful correction at its own position and keeps a failed rewrite visible at both positions", async () => {
  for (const success of [true, false]) {
    const agent = harness(base());
    const repair = makeRepairHandler();
    await repair(agent, "original", true);
    agent.entries.push(entry(4, "assistant_message", success ? fenced([create()]) : bad, "repair"));
    await repair(agent, "repair", true);
    assert.equal(agent.sends.length, 1);
    assert.deepEqual(decisions(agent), success ? ["repaired"] : ["failed", "failed"]);
    if (success) {
      const history = replayTimeline(agent.entries);
      assert.equal(history.creationKeys.get("surface"), history.answers[1].blocks[0].key);
    }
  }
});

test("partial repair does not guess which original block a missing replacement belongs to", async () => {
  const agent = harness(base(bad + bad2));
  const repair = makeRepairHandler();
  await repair(agent, "original", true);
  assert.equal(repairTargets(agent.entries[2]).length, 2);
  agent.entries.push(entry(4, "assistant_message", fenced([create()]), "repair"));
  await repair(agent, "repair", true);
  assert.deepEqual(decisions(agent), ["failed", "failed"]);
});

test("repairs different original answers separately without interrupting a pending repair", async () => {
  const agent = harness([...base(), entry(3, "assistant_message", bad2, "original")]);
  const repair = makeRepairHandler();
  await repair(agent, "original", true);
  assert.equal(agent.sends.length, 1);
  await repair(agent, "original", true);
  assert.equal(agent.sends.length, 1);
  agent.entries.push(entry(5, "assistant_message", fenced([create()]), "repair"));
  await repair(agent, "repair", true);
  assert.equal(agent.sends.length, 2);
  assert.notDeepEqual(repairTargets(agent.entries[3]), repairTargets(agent.entries[5]));
});

test("suppresses repair when a live user message follows the final read snapshot", async () => {
  const entries = base();
  const agent = harness(entries);
  const originalRefetch = agent.timeline.refetch;
  let notify;
  let released = false;
  agent.timeline.subscribe = listener => {
    notify = listener;
    return Object.assign(() => { released = true; }, { ready: Promise.resolve() });
  };
  agent.timeline.refetch = async options => {
    const page = await originalRefetch(options);
    if (options.wholeTurns) {
      const user = entry(3, "user_message", "최종 스냅샷 뒤 입력", "newer");
      entries.push(user);
      notify?.({ seq: user.seqStart, event: { type: "timeline", item: user.item } });
    }
    return page;
  };

  await makeRepairHandler()(agent, "original", true);
  assert.equal(agent.sends.length, 0);
  assert.deepEqual(decisions(agent), ["failed"]);
  assert.equal(released, true);
});

test("reports an unsupported nested function through the existing turn repair path", async () => {
  const value = { "@call": "required", args: {
    value: { "@call": "regex", args: { value: "ab", pattern: "^ab$" } },
  } };
  const source = fenced([create("unsupported", [{ id: "root", component: "CheckBox", label: "합성", value }])]);
  const agent = harness(base(source));
  await makeRepairHandler()(agent, "original", true);
  assert.equal(agent.sends.length, 1);
  assert.ok(agent.sends[0].message.includes(
    "블록 1 $[0].createSurface.components[0].value.args.value.@call — 이 속성에서 지원하는 함수가 아니다",
  ));
});

test("requests one repair for each form of dynamic template error", async () => {
  const source = "앞 ${regex(value:'ab',pattern:'^ab$')} 뒤";
  const format = value => ({ "@call": "formatString", args: { value } });
  const bound = text(format({ "@path": "/template" }));
  const cases = [
    [[], create("nested", [text(format(format(source.replace("${", "\\${"))))]), "$[0].createSurface.components[0].text.args.value"],
    [[], create("initial", [bound], { template: source }), "$[0].createSurface.components[0].text.args.value"],
    [[entry(0, "assistant_message", fenced([create("updated", [bound], { template: "정상" })]), "previous")],
      { version: "1.0", updateDataModel: { surfaceId: "updated", path: "/template", value: source } }, "$[0].updateDataModel.value"],
  ];
  for (const [earlier, message, path] of cases) {
    const agent = harness([...earlier, ...base(fenced([message]))]);
    const repair = makeRepairHandler();
    replayTimeline(agent.entries);
    replayTimeline(agent.entries);
    await Promise.all([repair(agent, "original", true), repair(agent, "original", true)]);
    assert.equal(agent.sends.length, 1, path);
    assert.ok(agent.sends[0].message.includes("블록 1 " + path + " — 이 속성에서 지원하는 함수가 아니다"));
    agent.entries.push(entry(4, "assistant_message", fenced([message]), "repair"));
    await repair(agent, "repair", true);
    assert.deepEqual(decisions(agent), ["failed", "failed"]);
    assert.equal(agent.sends.length, 1);
  }
});

test("replays pluralized templates with matching display and repair across default locales", async t => {
  const surfaceId = "pluralized";
  const unsupported = "앞 ${regex(value:'ab',pattern:'^ab$')} 뒤";
  const visible = "정상 ${/name} 문구";
  const component = text({ "@call": "formatString", args: { value: {
    "@call": "pluralize", args: { value: 1, one: { "@path": "/one" }, other: { "@path": "/other" } },
  } } });
  const prior = entry(0, "assistant_message", fenced([create(surfaceId, [component], {
    one: "이전 정상 문구", other: "이전 정상 문구",
  })]), "previous");
  const cases = [
    { branch: "other", model: { one: "정상 단수 문구", other: unsupported, name: "합성" } },
    { branch: "one", model: { one: unsupported, other: visible, name: "합성" } },
  ];
  const histories = cases.flatMap(({ branch, model }) => [
    { branch, kind: "create", entries: base(fenced([create(surfaceId, [component], model)])),
      path: "$[0].createSurface.components[0].text.args.value" },
    { branch, kind: "update", entries: [prior, ...base(fenced([data(surfaceId, model, "/")]))],
      path: "$[0].updateDataModel.value" },
  ]);
  const reason = "이 속성에서 지원하는 함수가 아니다";
  const nativePluralRules = Intl.PluralRules;

  for (const locale of ["en-US", "ko-KR"]) {
    for (const { branch, kind, entries, path } of histories) {
      await t.test(`${locale}: ${kind}, unsupported template in ${branch}`, async subtest => {
        subtest.mock.method(Intl, "PluralRules", new Proxy(nativePluralRules, {
          construct(target, [locales, options]) { return new target(locales ?? locale, options); },
        }));
        assert.equal(new Intl.PluralRules().resolvedOptions().locale, new nativePluralRules(locale).resolvedOptions().locale);
        assert.equal(new Intl.PluralRules().select(1), locale === "en-US" ? "one" : "other");
        const agent = harness([...entries]);
        const observed = observeHistory(agent.timeline);
        try {
          await observed.refresh();
          const history = observed.snapshot();
          const { key, result } = history.answers.at(-1).blocks[0];
          const row = blockDisplay(history, key, result);
          const origin = history.answers[0].blocks[0];
          const screen = blockDisplay(history, origin.key, origin.result);
          const shown = screen.kind === "surface"
            ? display(screen.surface.components[0].text, screen.surface.data, []) : null;
          const repair = makeRepairHandler();
          await Promise.all([repair(agent, "original", true), repair(agent, "original", true)]);
          const shouldRepair = branch === "other";
          assert.deepEqual({
            result: result.kind,
            errors: result.errors ?? [],
            row: row.kind,
            shown,
            sends: agent.sends.length,
            details: agent.sends.flatMap(({ message }) => message.split("\n").filter(line => line.startsWith("- 블록 "))),
          }, {
            result: shouldRepair ? "error" : kind,
            errors: shouldRepair ? [{ ordinal: 1, path, reason }] : [],
            row: shouldRepair ? "checking" : kind === "create" ? "surface" : "hidden",
            shown: shouldRepair ? kind === "update" ? "이전 정상 문구" : null : "정상 합성 문구",
            sends: shouldRepair ? 1 : 0,
            details: shouldRepair ? [`- 블록 1 ${path} — ${reason}`] : [],
          });
        } finally {
          observed.close();
        }
      });
    }
  }
});
