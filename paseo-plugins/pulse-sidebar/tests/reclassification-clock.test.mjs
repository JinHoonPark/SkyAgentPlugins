import assert from "node:assert/strict";
import test from "node:test";
import { getProjectActivity, getWorkspaceActivity } from "../shared/model/activity.ts";
import { NOW_MS, workspace } from "./fixtures.mjs";
import { createRenderer } from "./render-stubs.mjs";

test("AC10: a 60-second tick reclassifies unchanged data and the timer stops on unmount", (t) => {
  const view = createRenderer();
  const { useReclassificationClock, RECLASSIFICATION_INTERVAL_MS } = view.load("client/data/reclassification-clock.ts");
  const handle = { timer: "reclassify" };
  let now = NOW_MS;
  let tick;
  let cleared = false;
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "setInterval", (callback, interval) => {
    assert.equal(interval, 60_000);
    assert.equal(interval, RECLASSIFICATION_INTERVAL_MS);
    tick = callback;
    return handle;
  });
  t.mock.method(globalThis, "clearInterval", (timer) => {
    assert.equal(timer, handle);
    cleared = true;
  });

  const row = workspace({ lastPromptAt: "2026-11-25T12:00:30.000Z" });
  let sampled;
  function App() {
    sampled = useReclassificationClock();
    return null;
  }
  const groupAt = (time) => getProjectActivity([getWorkspaceActivity(row, [], time)], time).group;
  view.render(App);
  assert.equal(sampled, NOW_MS);
  assert.equal(groupAt(sampled), "active");
  now += 60_000;
  tick();
  view.render(App);
  assert.equal(sampled, NOW_MS + 60_000);
  assert.equal(groupAt(sampled), "inactive");
  view.unmount();
  assert.equal(cleared, true);
});
