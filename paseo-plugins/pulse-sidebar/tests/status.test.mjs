import assert from "node:assert/strict";
import test from "node:test";
import {
  collectProjectStatuses,
  DEFAULT_STATUS_REGISTRY,
  getStatusDisplay,
  resolveWorkspaceStatus,
} from "../shared/model/status.ts";
import { agent } from "./fixtures.mjs";

const unselected = { isSelected: false };
const permission = agent({ attentionReason: "permission" });
const error = agent({ status: "error" });
const unseen = agent({ requiresAttention: true, attentionReason: "finished" });
const resolve = (...agents) => resolveWorkspaceStatus(agents, unselected);

test("AC15: resolves each state and its display, and skips seen or selected results", () => {
  assert.deepEqual(resolve(permission), {
    id: "permission",
    display: { kind: "badge", colorToken: "statusWarning", label: "권한", blinkDot: true },
  });
  assert.deepEqual(resolve(error), {
    id: "error",
    display: { kind: "icon", colorToken: "statusDanger", icon: "CircleAlert" },
  });
  assert.equal(resolve(agent({ attentionReason: "error" })).id, "error");
  assert.deepEqual(resolve(unseen), {
    id: "unseen-result",
    display: { kind: "dot", colorToken: "statusSuccess", emphasizeName: true },
  });
  assert.equal(resolve({ ...unseen, requiresAttention: false }), null);
  assert.equal(resolve(agent({ requiresAttention: true })), null);
  assert.equal(resolve(), null);
  assert.equal(resolveWorkspaceStatus([unseen], { isSelected: true }), null);
  assert.equal(resolveWorkspaceStatus([unseen, permission], { isSelected: true }).id, "permission");
  assert.equal(resolveWorkspaceStatus([unseen, error], { isSelected: true }).id, "error");
});

test("AC15: prioritizes permission, then error, across all agents", () => {
  assert.equal(resolve(unseen, error, permission).id, "permission");
  assert.equal(resolve(unseen, error).id, "error");
  assert.equal(resolve({ ...permission, status: "error" }).id, "permission");
  assert.equal(resolve({ ...unseen, status: "error" }).id, "error");
});

test("AC33: an extra registry entry sets its own matcher, priority, collection order and display", () => {
  const entry = {
    id: "initializing",
    matches: (candidate) => candidate.status === "initializing",
    priority: 0.5,
    collectionOrder: 1.5,
    display: { kind: "icon", colorToken: "statusWarning", icon: "Clock" },
  };
  const registry = [...DEFAULT_STATUS_REGISTRY, entry];
  const initializing = agent({ status: "initializing" });
  const resolveWithExtension = (...agents) => resolveWorkspaceStatus(agents, unselected, registry);

  assert.equal(resolve(initializing), null);
  assert.equal(resolveWithExtension(error, initializing, unseen).id, entry.id);
  assert.equal(resolveWithExtension(initializing, permission).id, "permission");
  assert.deepEqual(
    collectProjectStatuses([
      resolveWithExtension(unseen),
      resolveWithExtension(initializing),
      resolveWithExtension(error),
      resolveWithExtension(permission),
      resolveWithExtension(initializing),
    ], registry).map(({ id }) => id),
    ["permission", "error", entry.id, "unseen-result"],
  );
  assert.deepEqual(getStatusDisplay(entry.id, registry), entry.display);
});
