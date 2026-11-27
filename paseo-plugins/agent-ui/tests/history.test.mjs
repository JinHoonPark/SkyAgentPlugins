import assert from "node:assert/strict";
import test from "node:test";
import { create, components, data, entry, fenced, remove, text } from "./fixtures/a2ui.mjs";
import { findBlock, readTimeline, replayTimeline } from "../shared/timeline.ts";
import { observeHistory } from "../client/history.ts";
import { answerState } from "../shared/answer-state.ts";

const answer = (seq, value) => entry(seq, "assistant_message", fenced(value));
const page = (entries, hasOlder = false) => ({
  entries, error: null, epoch: "epoch", hasOlder, startCursor: { epoch: "epoch", seq: 4 },
});
const first = answer(2, [create("first", [text()], { remove: true, nested: { keep: true } })]);
const latest = [
  answer(5, [data("first", null, "/remove")]),
  answer(7, [data("first", { net: 3 }, "/")]),
  answer(6, [data("first", { value: 2 })]),
  answer(8, [data("first", "new", "/__proto__/name")]),
  answer(9, [remove("second")]),
  entry(10, "plugin", fenced([remove("first")])),
];
const older = [answer(4, [components("first", [text("갱신")])]), answer(3, [create("second")]),
  first, entry(1, "user_message", "질문")];
const tick = () => new Promise(resolve => setImmediate(resolve));

test("replays shuffled pages by conversation order and preserves original locations", async () => {
  const calls = [];
  const history = replayTimeline(await readTimeline({ async refetch(options) {
    calls.push(options);
    return options.direction === "tail" ? page(latest, true) : page(older);
  } }));
  assert.equal(calls[1].direction, "before");
  assert.equal(calls[1].cursor.seq, 4);
  assert.equal(history.lastUserSeq, 1);
  assert.equal(history.creationKeys.size, 2);
  assert.equal(history.answers[2].blocks[0].result.kind, "update");
  assert.equal(history.surfaces.get("first").components[0].text, "갱신");
  assert.equal(history.surfaces.get("first").data.net, 3);
  assert.equal(history.surfaces.get("first").data.__proto__.name, "new");
  assert.equal({}.name, undefined);
  assert.equal(history.surfaces.get("second"), null);
  assert.ok(history.deletedIds.has("second"));
  const deletion = replayTimeline([...older, latest[0]]);
  assert.deepEqual(deletion.surfaces.get("first").data, { nested: { keep: true } });
});

test("only publishes complete reads and replays after replacement and reconnect", async () => {
  let emit, release, unsubscribed = false;
  let epoch = "epoch";
  let after = new Promise(resolve => { release = resolve; });
  const store = observeHistory({
    subscribe(callback) {
      emit = event => callback({ event });
      return Object.assign(() => { unsubscribed = true; }, { ready: Promise.resolve() });
    },
    async refetch(options) {
      const result = options.direction === "tail" ? page(latest, true) : await after;
      return { ...result, epoch, startCursor: { ...result.startCursor, epoch } };
    },
  });
  await tick();
  assert.equal(store.snapshot(), undefined);
  release(page(older));
  await tick();
  const ready = store.snapshot();
  assert.equal(ready.surfaces.get("second"), null);
  assert.equal(ready.epoch, "epoch");
  epoch = "restored";
  emit({ type: "replacement" });
  assert.equal(store.snapshot(), undefined);
  await tick();
  assert.deepEqual(store.snapshot(), { ...ready, epoch: "restored" });
  after = Promise.resolve({ ...page(older), error: "fixture failure" });
  emit({ type: "subscription_restored" });
  await tick();
  assert.ok(store.snapshot() instanceof Error);
  after = Promise.resolve(page(older));
  emit({ type: "subscription_restored" });
  await tick();
  assert.deepEqual(store.snapshot(), { ...ready, epoch: "restored" });
  store.close();
  assert.ok(unsubscribed);
});

test("an absent message ID uses raw content and the host timestamp to distinguish identical answers", () => {
  const first = answer(1, [create()]);
  const second = answer(2, [create()]);
  for (const record of [first, second]) {
    record.timestamp = record.item.timestamp;
    delete record.item.messageId;
  }
  const history = replayTimeline([first, second]);
  const row = { answerText: first.item.text, ordinal: 1, raw: first.item.text };
  assert.equal(findBlock(history, row, new Date(first.timestamp)).block.result.kind, "create");
  assert.equal(findBlock(history, row, new Date(second.timestamp)).block.result.kind, "error");
});

test("subscribes again after a terminal observation error and receives later changes", async () => {
  let entries = [first];
  let active;
  let subscriptions = 0;
  let releases = 0;
  const store = observeHistory({
    subscribe(callback) {
      subscriptions++;
      active = callback;
      return Object.assign(() => {
        releases++;
        if (active === callback) active = undefined;
      }, { ready: Promise.resolve() });
    },
    async refetch() { return page(entries); },
  });
  try {
    await tick();
    const previous = active;
    active = undefined;
    previous({ event: { type: "error", error: "observation closed" } });
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.equal(subscriptions, 2);
    assert.ok(active);
    entries = [...entries, answer(9, [data("first", { restored: true })])];
    const applied = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { unsubscribe(); reject(new Error("no new answer after retry")); }, 1000);
      const unsubscribe = store.subscribe(() => {
        if (!store.snapshot()?.surfaces?.get("first")?.data.restored) return;
        clearTimeout(timeout);
        unsubscribe();
        resolve();
      });
    });
    active({ event: { type: "timeline", item: entries.at(-1).item } });
    await applied;
  } finally {
    store.close();
  }
  assert.equal(releases, 2);
});

test("tracks the last valid answer end across pages and ignores repair users", async () => {
  const earlier = [answer(2, [create("surface")]), entry(3, "user_message", "처음 답변")];
  const update = { ...answer(4, [data("surface", "합성", "/label")]), seqEnd: 5 };
  const repair = entry(6, "user_message", '[A2UI-REPAIR] ["synthetic"]\n합성');
  const invalid = answer(8, [{ ...data("surface", "bad", "/label"), version: "0.9" }]);
  const latest = [repair, invalid, update];
  const load = () => readTimeline({ async refetch(options) {
    return options.direction === "tail" ? page(latest, true) : page(earlier);
  } }).then(replayTimeline);
  let history = await load();
  const key = history.creationKeys.get("surface");
  const pending = answerState(history, "surface", key);
  assert.equal(pending.answered, false);
  assert.equal(pending.answerText, undefined);
  assert.equal(history.versions.get("surface").answerEnd, 5);
  latest.push(entry(9, "user_message", "나중 메시지"), entry(7, "user_message", "갱신 뒤 직접 답변"));
  history = await load();
  assert.deepEqual(answerState(history, "surface", key), { version: pending.version, answered: true, answerText: "갱신 뒤 직접 답변" });
  assert.equal(answerState(history, "surface", "another-origin"), undefined);
});
