import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { setImmediate } from "node:timers/promises";
import { isAgentRunning } from "../shared/model/activity.ts";
import { agent, NOW } from "./fixtures.mjs";
import { createRenderer } from "./render-stubs.mjs";

const online = (id) => ({ id, name: id, status: "online" });
const turn = (turnId) => ({ turnId, startedAt: null });
const row = (id, activeTurn) => ({
  id, ...(activeTurn === undefined ? {} : { activeTurn }),
});
const list = (agents, nextCursor = null) => ({
  entries: agents.map((agent) => ({ agent })), pageInfo: { nextCursor },
});

function owned(initial) {
  let observer;
  const handle = {
    released: 0,
    detached: 0,
    subscribe(listener) {
      observer = listener;
      listener.snapshot(initial);
      return () => handle.detached++;
    },
    async release() { handle.released++; },
    update(agent) { observer.update({ type: "agent_update", payload: { kind: "upsert", agent } }); },
    remove(agentId) { observer.update({ type: "agent_update", payload: { kind: "remove", agentId } }); },
    snapshot(data) { observer.snapshot(data); },
    error() { observer.error(new Error("stream interrupted")); },
  };
  return { ...initial, subscription: handle };
}

function setup(clients) {
  const calls = [];
  const view = createRenderer("web", { "@getpaseo/plugin/client": {
    getPaseoClient(hostId) {
      calls.push(hostId);
      return { agents: { list: clients[hostId] } };
    },
  } });
  const { mergeActiveTurns, useActiveTurnSubscriptions } = view.load("client/data/active-turns.ts");
  let output;
  function View({ hosts, agents }) {
    const { turnsByHost, subscriptions } = useActiveTurnSubscriptions(hosts);
    output = mergeActiveTurns(agents, turnsByHost);
    return createElement("View", null, subscriptions);
  }
  return {
    calls,
    unmount: view.unmount,
    render(hosts, agents) {
      view.render(View, { hosts, agents });
      return output;
    },
  };
}

test("online streams enrich matching hook agents only, distinguishing null, an object and omitted", async () => {
  const active = { turnId: "new", startedAt: NOW };
  const a = owned(list([row("agent", null), row("only-direct", active), row("without-turn")]));
  const b = owned(list([row("agent", active)]));
  const view = setup({
    a: async (options) => { assert.deepEqual(options, { subscribe: {} }); return a; },
    b: async (options) => { assert.deepEqual(options, { subscribe: {} }); return b; },
  });
  const hosts = [online("a"), { ...online("off"), status: "offline" }, online("b")];
  const running = agent({ hostId: "a", status: "running", provider: "claude", attentionReason: "permission" });
  const idle = agent({ hostId: "b" });
  const omitted = agent({ hostId: "a", id: "without-turn", status: "running" });
  const agents = [running, idle, omitted];
  view.render(hosts, agents);
  await setImmediate();

  assert.deepEqual(view.calls, ["a", "b"]);
  assert.deepEqual(view.render(hosts, agents), [{ ...running, activeTurn: null }, { ...idle, activeTurn: active }, omitted]);
  assert.deepEqual(view.render(hosts, agents).map(isAgentRunning), [false, true, true]);
  a.subscription.update(row("agent"));
  b.subscription.update(row("agent", null));
  assert.deepEqual(view.render(hosts, agents).map(isAgentRunning), [true, false, true]);
  a.subscription.update(row("agent", active));
  a.subscription.remove("agent");
  assert.equal(view.render(hosts, agents)[0], running);
  view.unmount();
  assert.equal(a.subscription.detached, 1);
  assert.equal(b.subscription.released, 1);
});

test("pagination keeps newer upserts and removals and drops pages from a replaced snapshot", async () => {
  const initial = owned(list([row("first", turn("initial"))], "page-2"));
  const second = Promise.withResolvers();
  const replaced = Promise.withResolvers();
  const calls = [];
  const view = setup({
    a: async (options) => {
      calls.push(options);
      if (options.subscribe) return initial;
      if (options.page.cursor === "page-2") return second.promise;
      return replaced.promise;
    },
  });
  const hosts = [online("a")];
  const agents = ["first", "update", "removed", "new", "stale"].map((id) => agent({ hostId: "a", id }));
  view.render(hosts, agents);
  await setImmediate();
  initial.subscription.update(row("update", turn("latest")));
  initial.subscription.remove("removed");
  second.resolve(list([
    row("update", turn("old")), row("removed", turn("old")), row("new", turn("page")), row("first", null),
  ], "page-3"));
  await setImmediate();

  assert.deepEqual(view.render(hosts, agents).map(({ activeTurn }) => activeTurn?.turnId), [
    "initial", "latest", undefined, "page", undefined,
  ]);
  assert.deepEqual(calls, [{ subscribe: {} }, { page: { limit: 100, cursor: "page-2" } }, { page: { limit: 100, cursor: "page-3" } }]);
  initial.subscription.snapshot(list([row("first", null)]));
  replaced.resolve(list([row("stale", turn("stale"))]));
  await setImmediate();
  assert.deepEqual(view.render(hosts, agents), [{ ...agents[0], activeTurn: null }, ...agents.slice(1)]);
  view.unmount();
});

test("query and stream errors fall back to hooks without disturbing another host", async () => {
  const a = owned(list([row("agent", null)]));
  const b = owned(list([row("agent", turn("b"))]));
  const view = setup({
    a: async () => a,
    b: async () => b,
    error: async () => { throw new Error("direct query failed"); },
  });
  const hosts = ["a", "b", "error"].map(online);
  const agents = hosts.map(({ id }) => agent({ hostId: id, status: "running" }));
  view.render(hosts, agents);
  await setImmediate();
  assert.deepEqual(view.render(hosts, agents).map(({ activeTurn }) => activeTurn), [null, turn("b"), undefined]);

  a.subscription.error();
  a.subscription.update(row("agent", null));
  assert.deepEqual(view.render(hosts, agents).map(({ activeTurn }) => activeTurn), [undefined, turn("b"), undefined]);
  assert.equal(a.subscription.released, 1);
  assert.equal(a.subscription.detached, 1);
  assert.equal(b.subscription.released, 0);
  view.unmount();
  assert.equal(a.subscription.released, 1);
});

test("disconnect and unmount release late queries, and reconnect owns a separate stream", async () => {
  const pending = Promise.withResolvers();
  const pendingOnClose = Promise.withResolvers();
  const late = owned(list([row("agent", turn("late"))]));
  const fresh = owned(list([row("agent", null)]));
  const lateOnClose = owned(list([row("agent", turn("too late"))]));
  const keep = owned(list([row("agent", turn("keep"))]));
  let attempt = 0;
  const view = setup({
    a: async () => [pending.promise, fresh, pendingOnClose.promise][attempt++],
    b: async () => keep,
  });
  const hosts = [online("a"), online("b")];
  const offline = [{ ...hosts[0], status: "offline" }, hosts[1]];
  const agents = hosts.map(({ id }) => agent({ hostId: id }));
  view.render(hosts, agents);
  view.render(offline, agents);
  view.render(hosts, agents);
  await setImmediate();
  pending.resolve(late);
  await setImmediate();

  assert.deepEqual(view.calls, ["a", "b", "a"]);
  assert.equal(late.subscription.released, 1);
  assert.deepEqual(view.render(hosts, agents).map(({ activeTurn }) => activeTurn), [null, turn("keep")]);
  view.render(offline, agents);
  assert.equal(fresh.subscription.detached, 1);
  assert.equal(fresh.subscription.released, 1);
  fresh.subscription.update(row("agent", turn("stale")));
  view.render(hosts, agents);
  assert.deepEqual(view.render(hosts, agents).map(({ activeTurn }) => activeTurn), [undefined, turn("keep")]);
  view.unmount();
  pendingOnClose.resolve(lateOnClose);
  await setImmediate();
  assert.equal(lateOnClose.subscription.released, 1);
  assert.equal(keep.subscription.released, 1);
});
