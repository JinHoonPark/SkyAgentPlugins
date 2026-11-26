import assert from "node:assert/strict";
import test from "node:test";
import { DaemonClient, DaemonConnectionError } from "@getpaseo/client/internal/daemon-client";
import { actionDisabled, createInteraction } from "../client/respond.ts";
import contribute from "../index.server.ts";
import { makeReplyHandler } from "../server/reply.ts";
import { answerState, replyMetadata, unresolvedReply } from "../shared/answer-state.ts";
import { sendReply } from "../shared/rpc.ts";
import { replayTimeline } from "../shared/timeline.ts";
import { create, data, entry, fenced, remove } from "./fixtures/a2ui.mjs";

const question = { id: "root", component: "ChoicePicker", label: "고를까요?", value: [],
  options: [{ label: "안", value: "one" }] };
const created = entry(2, "assistant_message", fenced([create("surface", [question])]));
const initial = () => [entry(1, "user_message", "합성 질문"), created];

function agent(entries = initial(), id = "agent") {
  const metadata = {};
  const sent = [];
  const state = { id, status: "idle", metadata };
  return {
    id, entries, metadata, sent, state,
    timeline: { async refetch(options) {
      return { epoch: "test", hasOlder: false, error: null, entries: entries.slice(-options.limit) };
    } },
    async refresh() { return { agent: state }; },
    async setMetadata(patch) { Object.assign(metadata, patch); },
    async send(text, options) { sent.push({ text, ...options }); },
  };
}

function request(handle, entries = handle.entries) {
  const history = replayTimeline(entries);
  const originKey = history.creationKeys.get("surface");
  return { agentId: handle.id, surfaceId: "surface", originKey, version: answerState(history, "surface", originKey)?.version,
    text: "고를까요? → 안" };
}

test("the reply RPC accepts only the scoped fields and uses its host agent", async () => {
  const original = agent();
  let call;
  const close = contribute({
    addHook: () => () => {}, on: () => () => {},
    handle(contract, handler) { assert.equal(contract, sendReply); call = handler; },
  });
  const input = request(original);
  assert.equal(sendReply.input.safeParse({ ...input, url: "https://example.invalid" }).success, false);
  const context = { paseo: { agents: { ref(id) { assert.equal(id, original.id); return original; } } } };
  assert.equal(await call(input, context), "sent");
  assert.deepEqual(original.sent.map(message => message.text), [input.text]);
  close();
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
  assert.ok(unresolvedReply(replayTimeline(handle.entries), handle.metadata[replyMetadata]));
  handle.entries.push(entry(3, "user_message", input.text));
  assert.equal(await send(handle, input), "answered");
  assert.equal(unresolvedReply(replayTimeline(handle.entries), handle.metadata[replyMetadata]), undefined);
  assert.equal(handle.sent.length, 1);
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

test("retains the lock after timeouts, connection loss, and unclassified transport errors", async () => {
  const errors = [
    new DaemonConnectionError("No response", "DAEMON_REQUEST_TIMEOUT"),
    new DaemonConnectionError("Transport closed", "DAEMON_CONNECTION_LOST", { outcome: "unknown" }),
    new Error("sendAgentMessage rejected"),
  ];
  for (const error of errors) {
    const handle = agent();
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
