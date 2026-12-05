import assert from "node:assert/strict";
import test from "node:test";
import { getCollapseSaveArgs, getCollapseState } from "../shared/model/collapse.ts";

const targets = [
  { kind: "host", hostId: "host" },
  { kind: "group", hostId: "host", group: "active" },
  { kind: "group", hostId: "host", group: "inactive" },
  { kind: "project", hostId: "host", projectId: "inactive" },
];
const unready = ["loading", "error", "invalid"].map((status) => ({ status }));
const emptySettings = { status: "ready", values: {}, revision: "rev-1" };

test("AC13 (unit): defaults only the inactive group to collapsed until a value is saved", () => {
  for (const settings of [...unready, emptySettings]) {
    assert.deepEqual(
      targets.map((target) => getCollapseState(settings, target).collapsed),
      [false, false, true, false],
    );
  }
});

test("AC13 (unit): collapse keys distinguish kinds and isolate same-named host-local projects", () => {
  const keys = targets.map((target) => getCollapseState(emptySettings, target).collapseKey);
  assert.equal(new Set(keys).size, targets.length);

  const project = targets[3];
  const savedSettings = { ...emptySettings, values: { [keys[3]]: true } };
  const otherHost = getCollapseState(savedSettings, { ...project, hostId: "other" });
  assert.equal(getCollapseState(savedSettings, project).collapsed, true);
  assert.equal(otherHost.collapsed, false);
  assert.notEqual(otherHost.collapseKey, keys[3]);
});

test("AC13 (unit): a fake save receives the full updated document and original revision only when ready", () => {
  const { collapseKey } = getCollapseState(emptySettings, targets[2]);
  const { collapseKey: hostKey } = getCollapseState(emptySettings, targets[0]);
  const original = Object.freeze({ [hostKey]: true, [collapseKey]: true });
  const settings = { status: "ready", values: original, revision: "rev-2" };
  const saved = [];
  const save = (...args) => saved.push(args);

  for (const state of unready) {
    const args = getCollapseSaveArgs(state, collapseKey, false);
    if (args) save(...args);
  }
  assert.deepEqual(saved, []);

  const args = getCollapseSaveArgs(settings, collapseKey, false);
  save(...args);
  assert.deepEqual(saved, [[{ [hostKey]: true, [collapseKey]: false }, "rev-2"]]);
  assert.deepEqual(original, { [hostKey]: true, [collapseKey]: true });
  assert.equal(getCollapseState({ ...settings, values: saved[0][0] }, targets[2]).collapsed, false);
});
