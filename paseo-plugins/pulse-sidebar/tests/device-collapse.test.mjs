import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { z } from "zod";
import { getCollapseState } from "../shared/model/collapse.ts";
import { createRenderer } from "./render-stubs.mjs";

function setup() {
  const calls = [];
  let nextSave;
  const save = (...args) => {
    calls.push(args);
    return nextSave;
  };
  let sdk = { status: "loading", saving: false, save };
  let hosts = ["a", "b"].map((id) => ({ id, name: id, status: "online" }));
  const view = createRenderer("web", {
    "@getpaseo/plugin": { defineSettings: (value) => value },
    "@getpaseo/plugin/client": {
      useSettings(definition) {
        assert.equal(definition.id, "collapse");
        assert.equal(definition.scope, "device");
        assert.equal(definition.version, 1);
        assert.deepEqual(definition.schema.parse({ x: true }), { x: true });
        assert.equal(definition.schema.safeParse({ x: "false" }).success, false);
        return sdk;
      },
    },
    zod: { z },
  });
  const { useDeviceCollapse } = view.load("client/data/collapse-settings.ts");
  let latest;
  function App() {
    latest = useDeviceCollapse(hosts);
    return null;
  }
  return {
    calls,
    state: (next) => { sdk = { saving: false, save, ...next }; },
    setHostStatus: (id, status) => {
      hosts = hosts.map((host) => host.id === id ? { ...host, status } : host);
    },
    waitForSave: (promise) => { nextSave = promise; },
    render() { view.render(App); return latest; },
  };
}

const target = (hostId) => ({ kind: "project", hostId, projectId: "same" });

test("AC13: device settings preserve defaults and call save only with a ready document", async () => {
  const view = setup();
  const defaultTargets = [
    { kind: "host", hostId: "a" }, { kind: "group", hostId: "a", group: "active" },
    { kind: "group", hostId: "a", group: "inactive" }, target("a"),
  ];
  for (const status of ["loading", "error", "invalid"]) {
    view.state({ status });
    const data = view.render();
    assert.deepEqual(defaultTargets.map((item) => getCollapseState(data.settings, item).collapsed),
      [false, false, true, false]);
    data.onCollapse(getCollapseState(data.settings, target("a")).collapseKey, true, "a");
    view.render();
  }
  assert.deepEqual(view.calls, []);

  const values = { existing: true };
  view.state({ status: "ready", values, revision: "r1" });
  const data = view.render();
  assert.equal(data.settings.values, values);
  const keyA = getCollapseState(data.settings, target("a")).collapseKey;
  const keyB = getCollapseState(data.settings, target("b")).collapseKey;
  assert.notEqual(keyA, keyB);
  view.waitForSave(Promise.resolve(true));
  data.onCollapse(keyA, true, "a");
  view.render();
  assert.deepEqual(view.calls, [[{ existing: true, [keyA]: true }, "r1"]]);
  assert.deepEqual(values, { existing: true });
  await setImmediate();

  view.state({ status: "ready", values: { existing: true, [keyA]: true }, revision: "r2" });
  const refreshed = view.render();
  assert.equal(getCollapseState(refreshed.settings, target("a")).collapsed, true);
  assert.equal(getCollapseState(refreshed.settings, target("b")).collapsed, false);
});

test("AC13: serializes requests and waits for the SDK to publish its next revision", async () => {
  const view = setup();
  const first = Promise.withResolvers();
  view.waitForSave(first.promise);
  view.state({ status: "ready", values: {}, revision: "r1" });
  const { onCollapse, settings } = view.render();
  const keyA = getCollapseState(settings, target("a")).collapseKey;
  const keyB = getCollapseState(settings, target("b")).collapseKey;
  onCollapse(keyA, true, "a");
  onCollapse(keyB, true, "b");
  view.render();
  view.render();
  assert.deepEqual(view.calls, [[{ [keyA]: true }, "r1"]]);

  first.resolve(true);
  await setImmediate();
  view.render();
  assert.equal(view.calls.length, 1);
  view.waitForSave(Promise.resolve(true));
  view.state({ status: "ready", values: { [keyA]: true, external: false }, revision: "r2" });
  view.render();
  assert.deepEqual(view.calls[1], [{ [keyA]: true, [keyB]: true, external: false }, "r2"]);
  await setImmediate();
});

test("AC17: drops queued offline host writes and keeps the stored value on reconnect", async () => {
  const view = setup();
  const first = Promise.withResolvers();
  view.waitForSave(first.promise);
  const hostB = { kind: "host", hostId: "b" };
  const keyB = getCollapseState({ status: "loading" }, hostB).collapseKey;
  const settings = { status: "ready", values: { [keyB]: true }, revision: "r1" };
  view.state(settings);
  const data = view.render();
  const keyA = getCollapseState(data.settings, target("a")).collapseKey;
  data.onCollapse(keyA, true, "a");
  data.onCollapse(keyB, false, "b");
  view.render();
  assert.deepEqual(view.calls, [[{ [keyA]: true, [keyB]: true }, "r1"]]);

  view.setHostStatus("b", "offline");
  view.render().onCollapse(keyB, false, "b");
  view.render();
  first.resolve(true);
  await setImmediate();
  view.state({ ...settings, values: { [keyA]: true, [keyB]: true }, revision: "r2" });
  view.render();
  assert.equal(view.calls.length, 1);

  view.setHostStatus("b", "online");
  assert.equal(getCollapseState(view.render().settings, hostB).collapsed, true);
  assert.equal(view.calls.length, 1);
});
