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
    latest = useDeviceCollapse();
    return null;
  }
  return {
    calls,
    state: (next) => { sdk = { saving: false, save, ...next }; },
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
    data.onCollapse(getCollapseState(data.settings, target("a")).collapseKey, true);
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
  data.onCollapse(keyA, true);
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
  onCollapse(keyA, true);
  onCollapse(keyB, true);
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
