import assert from "node:assert/strict";
import test from "node:test";
import { DaemonClient, DaemonConnectionError } from "@getpaseo/client/internal/daemon-client";
import { actionDisabled, createInteraction, responsePending } from "../client/respond.ts";
import contribute from "../index.server.ts";
import { makeReplyHandler } from "../server/reply.ts";
import { composeAnswer, readReplyMessageId, replyLayout } from "../shared/answer.ts";
import { transformSentReply } from "../client/transform.ts";
import { answerState, replyLock, replyMetadata, unresolvedReplies } from "../shared/answer-state.ts";
import { sendReply } from "../shared/rpc.ts";
import { replayTimeline } from "../shared/timeline.ts";
import { create, data, entry, fenced, remove } from "./fixtures/a2ui.mjs";
import { expressFence, expressQuestion } from "./fixtures/express.mjs";

const question = { id: "root", component: "ChoicePicker", label: "고를까요?", value: [],
  options: [{ label: "안", value: "one" }] };
const created = entry(2, "assistant_message", fenced([create("surface", [question])]));
const initial = () => [entry(1, "user_message", "합성 질문"), created];

function agent(entries = initial(), id = "agent") {
  const metadata = {};
  const sent = [];
  const state = { id, status: "idle", metadata };
  let epoch = "test";
  return {
    id, entries, metadata, sent, state,
    setEpoch(value) { epoch = value; },
    timeline: { async refetch(options) {
      return { epoch, hasOlder: false, error: null, entries: entries.slice(-options.limit) };
    } },
    async refresh() { return { agent: state }; },
    async setMetadata(patch) { Object.assign(metadata, patch); },
    async send(text, options) { sent.push({ text, ...options }); },
  };
}

function request(handle, entries = handle.entries, surfaceId = "surface") {
  const history = replayTimeline(entries);
  const originKey = history.creationKeys.get(surfaceId);
  return { agentId: handle.id, surfaceId, originKey, version: answerState(history, surfaceId, originKey)?.version,
    text: "고를까요? → 안" };
}

test("the reply RPC accepts only the scoped fields and uses its host agent", async () => {
  const original = agent();
  let call;
  const close = contribute({
    addHook: () => () => {}, on: () => () => {}, registerSettings: () => ({ read: async () => ({ status: "invalid" }) }),
    handle(contract, handler) { assert.equal(contract, sendReply); call = handler; },
  });
  const text = request(original).text;
  const input = { ...request(original), display: replyLayout([{ label: "고를까요?", answers: ["안"] }], undefined, text) };
  assert.equal(sendReply.input.safeParse({ ...input, url: "https://example.invalid" }).success, false);
  const context = { paseo: { agents: { ref(id) { assert.equal(id, original.id); return original; } } } };
  assert.equal(await call(input, context), "sent");
  assert.deepEqual(original.sent.map(message => message.text), [input.text]);
  assert.equal(readReplyMessageId(original.sent[0].messageId).surfaceId, input.surfaceId);
  close();
});

test("the reply handler sends when the agent stays closed through the final timeline read", async () => {
  const handle = agent();
  handle.state.status = "closed";
  const read = handle.timeline.refetch;
  handle.timeline.refetch = async options => ({ ...await read(options), agent: { ...handle.state } });
  const input = request(handle);
  assert.equal(await makeReplyHandler()(handle, input), "sent");
  assert.deepEqual(handle.sent.map(message => message.text), [input.text]);
});

test("the reply handler keeps blocking other agent statuses at each readiness check", async () => {
  for (const status of ["initializing", "running", "error"]) {
    for (const [stage, refreshRead] of [["current", 1], ["ready", 2], ["tail", 0]]) {
      const handle = agent();
      let reads = 0;
      handle.refresh = async () => ({ agent: { ...handle.state,
        status: ++reads === refreshRead ? status : "idle" } });
      const read = handle.timeline.refetch;
      handle.timeline.refetch = async options => ({ ...await read(options),
        ...(options.limit === 1 ? { agent: { ...handle.state, status: stage === "tail" ? status : "idle" } } : {}) });
      assert.equal(await makeReplyHandler()(handle, request(handle)), "busy", status + " at " + stage);
      assert.deepEqual(handle.sent, []);
    }
  }
});

test("direct send preserves the chosen comma boundaries while delivering identical text", async () => {
  const rows = [{ label: "범위", answers: ["안 A", "안 B"], other: "직접 입력" }, { label: "알림", answers: [] }];
  const text = composeAnswer(rows, undefined, "surface");
  for (const selection of [rows, [{ ...rows[0], answers: ["안 A, 안 B"] }, rows[1]]]) {
    const handle = agent();
    const composed = composeAnswer(selection, undefined, "surface");
    assert.equal(composed, text);
    const display = replyLayout(selection, undefined, composed);
    const input = sendReply.input.parse({ ...request(handle), text: composed, display });
    assert.equal(await makeReplyHandler()(handle, input), "sent");
    assert.equal(handle.sent[0].text, text);
    const item = { type: "user_message", text: handle.sent[0].text, clientMessageId: handle.sent[0].messageId };
    const result = transformSentReply({ item, phase: "complete" });
    assert.deepEqual(result?.items[0].data.rows, selection);
  }
});

test("rejects old or missing UI, another agent, answered UI, and ongoing work", async () => {
  const handle = agent();
  const other = agent([entry(2, "assistant_message", fenced([create("other", [question])]))], "other");
  const send = makeReplyHandler();
  const input = request(handle);
  assert.equal(await send(other, input), "stale");
  assert.equal(await send(other, { ...input, agentId: other.id }), "stale");
  handle.state.status = "running";
  assert.equal(await send(handle, input), "busy");
  handle.state.status = "idle";
  handle.entries.push(entry(3, "assistant_message", fenced([data("surface", "합성", "/value")])));
  assert.equal(await send(handle, input), "stale");
  const latest = request(handle);
  handle.entries.push(entry(4, "user_message", "직접 답변"));
  assert.equal(await send(handle, latest), "answered");
  handle.entries.push(entry(5, "assistant_message", fenced([remove("surface")])));
  assert.equal(await send(handle, latest), "stale");
  assert.deepEqual(handle.sent, []);
  assert.deepEqual(other.sent, []);
});

test("serializes requests from two connections and keeps the lock until user history arrives", async () => {
  const handle = agent();
  const send = makeReplyHandler();
  const input = request(handle);
  assert.deepEqual(await Promise.all([send(handle, input), send(handle, input)]), ["sent", "pending"]);
  assert.equal(handle.sent.length, 1);
  assert.equal(handle.metadata[replyMetadata].messageId, handle.sent[0].messageId);
  assert.equal(await makeReplyHandler()(handle, input), "pending");
  assert.equal(unresolvedReplies(replayTimeline(handle.entries), "test", handle.metadata[replyMetadata]).length, 1);
  handle.entries.push(entry(3, "user_message", input.text));
  assert.equal(await send(handle, input), "answered");
  assert.deepEqual(unresolvedReplies(replayTimeline(handle.entries), "test", handle.metadata[replyMetadata]), []);
  assert.equal(handle.sent.length, 1);
});

test("opens a new question after a completed reply is replayed in a different epoch", async () => {
  const handle = agent([entry(13243, "assistant_message", created.item.text)]);
  const send = makeReplyHandler();
  const input = request(handle);
  assert.equal(await send(handle, input), "sent");
  const pending = handle.metadata[replyMetadata];
  handle.setEpoch("restored");
  const reply = entry(1717, "user_message", input.text);
  delete reply.item.messageId;
  handle.entries.splice(0, 1,
    entry(1700, "assistant_message", created.item.text, "restored-turn", handle.entries[0].item.messageId),
    entry(1710, "assistant_message", fenced([create("note")])), reply,
    entry(2105, "assistant_message", fenced([create("new", [question])])));
  const next = request(handle, handle.entries, "new");
  assert.deepEqual(unresolvedReplies(replayTimeline(handle.entries), "restored", pending), []);
  assert.equal(await send(handle, next), "sent");
  assert.equal(handle.metadata[replyMetadata].previous, undefined);
  assert.equal(pending.epoch, "test");
  assert.equal(pending.surfaceId, "surface");
  assert.equal(pending.originKey, input.originKey);
});

test("stores the current epoch and refuses the same unanswered reply on a new handler", async () => {
  const handle = agent();
  const input = request(handle);
  assert.equal(await makeReplyHandler()(handle, input), "sent");
  const pending = handle.metadata[replyMetadata];
  assert.equal(await makeReplyHandler()(handle, input), "pending");
  assert.equal(handle.sent.length, 1);
  assert.deepEqual(pending, { after: 2, messageId: handle.sent[0].messageId, epoch: "test",
    surfaceId: "surface", originKey: input.originKey, text: input.text,
    answerOrigin: { messageId: created.item.messageId, ordinal: 1 } });
});

test("mixed-format replies lock the current epoch and only the unconfirmed question after replacement", async () => {
  const opening = fenced([create("note")]) + expressFence(expressQuestion("surface"), "ui");
  const handle = agent([entry(20, "assistant_message", opening, "original", "mixed")]);
  const send = makeReplyHandler();
  const input = request(handle);
  assert.deepEqual(await Promise.all([send(handle, input), send(handle, input)]), ["sent", "pending"]);
  assert.equal(handle.sent.length, 1);
  const sent = handle.metadata[replyMetadata];
  assert.deepEqual(sent.answerOrigin, { messageId: "mixed", ordinal: 2 });
  handle.setEpoch("restored");
  handle.entries.splice(0, 1, entry(120, "assistant_message", opening, "restored", "mixed"),
    entry(121, "assistant_message", fenced([create("new", [question])])));
  const remaining = unresolvedReplies(replayTimeline(handle.entries), "restored", sent);
  assert.equal(replyLock(remaining, "restored", "surface"), "surface");
  assert.equal(replyLock(remaining, "restored", "new"), undefined);
  assert.equal(await send(handle, request(handle)), "pending");

  const response = entry(122, "user_message", input.text);
  response.item.clientMessageId = sent.messageId;
  handle.entries.push(response);
  const history = replayTimeline(handle.entries);
  assert.deepEqual(unresolvedReplies(history, "restored", sent), []);
  assert.equal(answerState(history, "surface", history.creationKeys.get("surface")).answered, true);
});

test("unscoped legacy records outside the replayed sequence range do not block a new question", async () => {
  const handle = agent([entry(2105, "assistant_message", created.item.text)]);
  for (const pending of [{ after: 13243 }, { after: 13243, messageId: "legacy" }]) {
    handle.metadata[replyMetadata] = pending;
    assert.equal(replyLock(unresolvedReplies(replayTimeline(handle.entries), "test", pending), "test", "surface"), undefined);
    assert.equal(await makeReplyHandler()(handle, request(handle)), "sent");
  }
});

test("keeps an unconfirmed old reply scoped across a new send and a restart", async () => {
  const handle = agent([entry(13243, "assistant_message", created.item.text)]);
  const oldRequest = request(handle);
  assert.equal(await makeReplyHandler()(handle, oldRequest), "sent");
  handle.setEpoch("restored");
  handle.entries.splice(0, 1, entry(2104, "assistant_message", created.item.text),
    entry(2105, "assistant_message", fenced([create("new", [question])])));
  const oldCard = request(handle);
  const newCard = { ...request(handle, handle.entries, "new"), text: "새 질문 → 답" };
  assert.notEqual(oldCard.originKey, oldRequest.originKey);
  assert.equal(await makeReplyHandler()(handle, oldCard), "pending");
  assert.equal(await makeReplyHandler()(handle, newCard), "sent");
  assert.equal(handle.metadata[replyMetadata].previous[0].surfaceId, "surface");
  assert.equal(await makeReplyHandler()(handle, oldCard), "pending");
  handle.entries.push(entry(2106, "user_message", newCard.text));
  const remaining = unresolvedReplies(replayTimeline(handle.entries), "restored", handle.metadata[replyMetadata]);
  assert.equal(replyLock(remaining, "restored", "surface"), "surface");
  assert.equal(replyLock(remaining, "restored", "new"), undefined);
  assert.equal(await makeReplyHandler()(handle, oldCard), "pending");
  assert.equal(handle.sent.length, 2);

  const confirmed = entry(2107, "user_message", "저장본에서 복원된 후속 응답");
  confirmed.item.clientMessageId = handle.sent[0].messageId;
  handle.entries.push(confirmed);
  assert.deepEqual(unresolvedReplies(replayTimeline(handle.entries), "restored", handle.metadata[replyMetadata]), []);
});

test("does not credit another card's identified reply with identical text", async () => {
  const handle = agent([entry(13243, "assistant_message", created.item.text)]);
  const original = request(handle);
  assert.equal(await makeReplyHandler()(handle, original), "sent");
  handle.setEpoch("restored");
  handle.entries.splice(0, 1, entry(1700, "assistant_message", created.item.text),
    entry(1709, "assistant_message", fenced([create("new", [question])])));
  const oldCard = request(handle);
  const newCard = request(handle, handle.entries, "new");
  assert.equal(newCard.text, original.text);
  assert.equal(await makeReplyHandler()(handle, newCard), "sent");

  for (const messageId of [handle.sent[1].messageId, "unrecognized-message"]) {
    handle.entries[2] = entry(1710, "user_message", newCard.text, "reply-turn", messageId);
    const remaining = unresolvedReplies(replayTimeline(handle.entries), "restored", handle.metadata[replyMetadata]);
    assert.equal(replyLock(remaining, "restored", "surface"), "surface");
    assert.equal(replyLock(remaining, "restored", "new"), undefined);
    assert.equal(await makeReplyHandler()(handle, oldCard), "pending");
  }
  assert.equal(handle.sent.length, 2);
});

test("opens an updated card when an unidentified matching reply followed its previous version", async () => {
  const handle = agent([entry(13243, "assistant_message", created.item.text)]);
  const original = request(handle);
  assert.equal(await makeReplyHandler()(handle, original), "sent");
  handle.setEpoch("restored");
  const reply = entry(1710, "user_message", original.text);
  delete reply.item.messageId;
  handle.entries.splice(0, 1,
    entry(1700, "assistant_message", created.item.text, "restored-turn", handle.entries[0].item.messageId), reply,
    entry(2105, "assistant_message", fenced([data("surface", ["one"], "/value")])));
  const updated = request(handle);
  assert.equal(await makeReplyHandler()(handle, updated), "sent");
  assert.equal(handle.metadata[replyMetadata].previous, undefined);
});

test("ignores replies to earlier versions when the sent version can be identified", async () => {
  const update = entry(13243, "assistant_message", fenced([data("surface", ["one"], "/value")]));
  const handle = agent([...initial(), update]);
  const original = request(handle);
  assert.equal(await makeReplyHandler()(handle, original), "sent");
  const pending = handle.metadata[replyMetadata];
  assert.equal(pending.answerOrigin.messageId, update.item.messageId);

  handle.setEpoch("restored");
  const earlier = entry(1710, "user_message", original.text);
  delete earlier.item.messageId;
  handle.entries.splice(0, handle.entries.length,
    entry(1700, "assistant_message", created.item.text), earlier,
    entry(2105, "assistant_message", update.item.text, "restored-turn", update.item.messageId));
  assert.equal(await makeReplyHandler()(handle, request(handle)), "pending");
  assert.equal(handle.sent.length, 1);
});

test("drops missing surfaces from previous replies through eight restored epochs", async () => {
  const handle = agent([entry(13243, "assistant_message", created.item.text)]);
  assert.equal(await makeReplyHandler()(handle, request(handle)), "sent");
  const retained = [];
  for (let index = 1; index <= 8; index++) {
    handle.setEpoch("restored-" + index);
    const id = "surface-" + index;
    handle.entries.splice(0, 1, entry(2105, "assistant_message", fenced([create(id, [question])])));
    assert.equal(await makeReplyHandler()(handle, request(handle, handle.entries, id)), "sent");
    retained.push(handle.metadata[replyMetadata].previous?.length ?? 0);
  }
  assert.deepEqual(retained, Array(8).fill(0));
});

test("keeps card A pending when an unidentified identical reply belongs to card B", async () => {
  const cardA = entry(13243, "assistant_message", created.item.text);
  const cardB = entry(1709, "assistant_message", fenced([create("new", [question])]));
  const handle = agent([cardA]);
  const original = request(handle);
  assert.equal(await makeReplyHandler()(handle, original), "sent");

  handle.setEpoch("restored");
  handle.entries.splice(0, 1,
    entry(1700, "assistant_message", cardA.item.text, "restored-turn", cardA.item.messageId), cardB);
  const newCard = request(handle, handle.entries, "new");
  assert.equal(newCard.text, original.text);
  assert.equal(await makeReplyHandler()(handle, newCard), "sent");

  handle.setEpoch("restored-again");
  const reply = entry(1710, "user_message", newCard.text);
  delete reply.item.messageId;
  handle.entries.push(reply, entry(2105, "assistant_message", fenced([create("third", [question])])));
  const remaining = unresolvedReplies(replayTimeline(handle.entries), "restored-again", handle.metadata[replyMetadata]);
  assert.equal(replyLock(remaining, "restored-again", "surface"), "surface");
  assert.equal(replyLock(remaining, "restored-again", "new"), undefined);
  assert.equal(await makeReplyHandler()(handle, request(handle, handle.entries, "third")), "sent");
  assert.deepEqual(handle.metadata[replyMetadata].previous.map(record => record.surfaceId), ["surface"]);
});

test("does not resend an unidentified last version based on an answer to its earlier version", async () => {
  const update = entry(13243, "assistant_message", fenced([data("surface", ["one"], "/value")]));
  delete update.item.messageId;
  const earlier = entry(3, "user_message", request(agent()).text);
  delete earlier.item.messageId;
  const handle = agent([created, earlier, update]);
  assert.equal(await makeReplyHandler()(handle, request(handle)), "sent");
  assert.equal(handle.metadata[replyMetadata].answerOrigin, undefined);

  handle.setEpoch("restored");
  handle.entries.splice(0, handle.entries.length, { ...created, seqStart: 1700, seqEnd: 1700 },
    { ...earlier, seqStart: 1710, seqEnd: 1710 }, { ...update, seqStart: 2105, seqEnd: 2105 });
  assert.equal(await makeReplyHandler()(handle, request(handle)), "pending");
  assert.equal(handle.sent.length, 1);
});

test("retires an identified older version after an update without allowing a retry of that version", async () => {
  const original = entry(13243, "assistant_message", created.item.text);
  const handle = agent([original]);
  assert.equal(await makeReplyHandler()(handle, request(handle)), "sent");

  handle.setEpoch("restored");
  handle.entries[0] = { ...original, seqStart: 1700, seqEnd: 1700 };
  const oldVersion = request(handle);
  assert.equal(await makeReplyHandler()(handle, oldVersion), "pending");
  handle.entries.push(entry(2105, "assistant_message", fenced([data("surface", ["one"], "/value")])));
  assert.equal(await makeReplyHandler()(handle, oldVersion), "stale");
  assert.equal(await makeReplyHandler()(handle, request(handle)), "sent");
  assert.equal(handle.metadata[replyMetadata].previous, undefined);
});

test("keeps an unidentified reply pending when another surface is updated before the user response", async () => {
  const sent = entry(13243, "assistant_message", created.item.text);
  const handle = agent([sent]);
  const original = request(handle);
  assert.equal(await makeReplyHandler()(handle, original), "sent");

  handle.setEpoch("restored");
  const other = entry(1699, "assistant_message", fenced([create("other", [question])]));
  const originalReplay = { ...sent, seqStart: 1700, seqEnd: 1700 };
  const otherUpdate = entry(1705, "assistant_message", fenced([data("other", ["one"], "/value")]));
  const answer = entry(1710, "user_message", original.text);
  delete answer.item.messageId;
  handle.entries.splice(0, handle.entries.length, other, originalReplay, otherUpdate, answer);
  assert.equal(await makeReplyHandler()(handle, request(handle)), "pending");
  assert.equal(handle.sent.length, 1);
});

test("keeps a refreshed surface locked when the sent version has no surviving origin", async () => {
  const handle = agent([entry(13243, "assistant_message", created.item.text)]);
  const original = request(handle);
  assert.equal(await makeReplyHandler()(handle, original), "sent");

  handle.setEpoch("restored");
  const answer = entry(1710, "user_message", original.text);
  delete answer.item.messageId;
  handle.entries.splice(0, 1, entry(1700, "assistant_message", created.item.text), answer,
    entry(2105, "assistant_message", fenced([data("surface", ["one"], "/value")])));
  assert.equal(await makeReplyHandler()(handle, request(handle)), "pending");
  assert.equal(handle.sent.length, 1);
});

test("leaves cross-epoch waiting to the persisted reply record", async () => {
  const state = createInteraction();
  const input = request(agent());
  for (const outcome of ["pending", "unknown", "sent"]) {
    await state.send(async () => outcome, input, 13243, "old");
    assert.equal(responsePending(state.snapshot(), 13240, "old"), true);
    assert.equal(responsePending(state.snapshot(), 2105, "restored"), false);
  }
});

test("unlocks after the SDK receives an explicit rejection with a reason", async () => {
  const handle = agent();
  const reply = makeReplyHandler();
  const input = request(handle);
  const client = new DaemonClient({ url: "ws://127.0.0.1:6869/ws", clientId: "rejection-fixture" });
  const deliver = handle.send;
  handle.send = (text, options) => client.sendAgentMessage(handle.id, text, options);
  try {
    const interaction = createInteraction();
    const flags = { available: true, busy: false, answered: false, pending: false };
    interaction.edits.set("field", { version: "field", value: ["one"] });
    const call = request => reply(handle, request);
    for (const error of ["합성 거부 사유", "", null]) {
      client.sendRequest = async () => ({ accepted: false, error });
      assert.equal(await reply(handle, input), "failed");
      assert.equal(handle.metadata[replyMetadata], null);
    }
    client.sendRequest = async () => ({ accepted: false, error: "합성 거부 사유" });
    await interaction.send(call, input, 2);
    assert.equal(actionDisabled(flags, interaction.snapshot(), 2), false);
    assert.deepEqual(interaction.edits.get("field").value, ["one"]);
    assert.match(interaction.snapshot().message, /다시 시도/);
    assert.equal(handle.sent.length, 0);

    handle.send = deliver;
    await interaction.send(call, input, 2);
    assert.equal(interaction.snapshot().kind, "waiting");
    assert.deepEqual(handle.sent.map(message => message.text), [input.text]);
  } finally {
    await client.close();
  }
});

test("lets a closed reply retry after a Paseo 0.18.1 resume rejection", async () => {
  const handle = agent();
  handle.state.status = "closed";
  const input = request(handle);
  const interaction = createInteraction();
  const flags = { available: true, busy: false, answered: false, pending: false };
  interaction.edits.set("field", { version: "field", value: ["one"] });

  const rejection = new Error("persisted session load failed");
  rejection.stack = `${rejection}\n    at DaemonClient.sendAgentMessage (file:///C:/example-app/node_modules/@getpaseo/client/dist/daemon-client.js:2736:19)`;
  const deliver = handle.send;
  let attempts = 0;
  handle.send = async (...args) => {
    if (++attempts === 1) throw rejection;
    return deliver(...args);
  };
  const reply = makeReplyHandler();
  const outcomes = [];
  const call = async input => {
    const outcome = await reply(handle, input);
    outcomes.push(outcome);
    return outcome;
  };

  await interaction.send(call, input, 2, "test");
  assert.deepEqual(outcomes, ["failed"]);
  assert.equal(handle.metadata[replyMetadata], null);
  assert.equal(actionDisabled(flags, interaction.snapshot(), 2, "test"), false);
  assert.deepEqual(interaction.edits.get("field").value, ["one"]);

  await interaction.send(call, input, 2, "test");
  assert.deepEqual(outcomes, ["failed", "sent"]);
  assert.equal(attempts, 2);
  assert.deepEqual(handle.sent.map(message => message.text), [input.text]);
});

test("retains the lock after timeouts, connection loss, and unclassified transport errors", async () => {
  const nearby = new Error("sendAgentMessage rejected");
  nearby.stack = `${nearby}\n    at DaemonClient.sendAgentMessage (file:///C:/example-app/node_modules/@getpaseo/client/dist/daemon-client.js:2735:19)`;
  const errors = [
    nearby,
    new DaemonConnectionError("No response", "DAEMON_REQUEST_TIMEOUT"),
    new DaemonConnectionError("Transport closed", "DAEMON_CONNECTION_LOST", { outcome: "unknown" }),
    new Error("sendAgentMessage rejected"),
  ];
  for (const error of errors) {
    const handle = agent();
    handle.state.status = "closed";
    const input = request(handle);
    let attempts = 0;
    handle.send = async () => { attempts++; throw error; };
    assert.equal(await makeReplyHandler()(handle, input), "unknown");
    assert.ok(handle.metadata[replyMetadata]);
    assert.equal(await makeReplyHandler()(handle, input), "pending");
    assert.equal(attempts, 1);
  }
});

test("rechecks activity and timeline after publishing the lock", async () => {
  for (const newer of ["turn", "user", "replacement", "rewind"]) {
    const handle = agent();
    const save = handle.setMetadata;
    handle.setMetadata = async patch => {
      await save(patch);
      if (!patch[replyMetadata]) return;
      if (newer === "turn") handle.state.status = "running";
      else if (newer === "user") handle.entries.push(entry(3, "user_message", "직접 답변"));
      else if (newer === "rewind") handle.entries.pop();
      else {
        const read = handle.timeline.refetch;
        handle.timeline.refetch = async options => ({ ...await read(options), epoch: "new" });
      }
    };
    assert.equal(await makeReplyHandler()(handle, request(handle)), newer === "turn" ? "busy" : "stale");
    assert.deepEqual(handle.sent, []);
    assert.equal(handle.metadata[replyMetadata], null);
  }
});

test("refuses a user reply recorded after the final idle status snapshot", async () => {
  const handle = agent();
  let reads = 0;
  handle.refresh = async () => {
    const snapshot = { ...handle.state };
    if (++reads === 2) {
      handle.state.status = "running";
      handle.entries.push(entry(3, "user_message", "새 합성 턴"));
    }
    return { agent: snapshot };
  };

  assert.equal(await makeReplyHandler()(handle, request(handle)), "stale");
  assert.deepEqual(handle.sent, []);
  assert.equal(handle.metadata[replyMetadata], null);
});

test("refuses a newly active turn already visible in the final timeline response", async () => {
  const handle = agent();
  const read = handle.timeline.refetch;
  handle.timeline.refetch = async options => ({
    ...await read(options),
    ...(options.limit === 1 ? { agent: { ...handle.state, status: "running" } } : {}),
  });
  assert.equal(await makeReplyHandler()(handle, request(handle)), "busy");
  assert.deepEqual(handle.sent, []);
  assert.equal(handle.metadata[replyMetadata], null);
});
