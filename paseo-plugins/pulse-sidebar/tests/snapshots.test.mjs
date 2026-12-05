import assert from "node:assert/strict";
import test from "node:test";
import {
  agentFromSnapshot, hostedSnapshotKey, hostFromSnapshot, projectFromSnapshot, workspaceFromSnapshot,
} from "../client/data/snapshots.ts";
import { NOW, OLD_PROMPT } from "./fixtures.mjs";

test("snapshot mappings preserve source IDs, name precedence, ISO times and attention fields", () => {
  assert.deepEqual(hostFromSnapshot({ serverId: "host", label: "Host", status: "offline" }),
    { id: "host", name: "Host", status: "offline" });
  assert.deepEqual(projectFromSnapshot({ ref: { id: "project" }, hostId: "host", displayName: "Project" }),
    { id: "project", hostId: "host", name: "Project" });

  const workspace = {
    id: "work", hostId: "host", projectId: "project", name: "directory",
    title: "Workspace Title", lastPromptAt: NOW,
  };
  assert.deepEqual(workspaceFromSnapshot(workspace), {
    id: "work", hostId: "host", projectId: "project", name: "Workspace Title", lastPromptAt: NOW,
  });
  assert.deepEqual(workspaceFromSnapshot({ ...workspace, title: null, lastPromptAt: null }), {
    id: "work", hostId: "host", projectId: "project", name: "directory", lastPromptAt: null,
  });

  const agent = {
    id: "agent", hostId: "host", workspaceId: "work", lastActivityAt: OLD_PROMPT,
    status: "running", requiresAttention: true, attentionReason: "permission", provider: "claude",
  };
  assert.deepEqual(agentFromSnapshot({ ...agent, title: "Ignored SDK fields" }), agent);
});

test("host-local IDs with delimiters cannot collide across hosts", () => {
  assert.notEqual(hostedSnapshotKey({ hostId: "a:b", id: "c" }), hostedSnapshotKey({ hostId: "a", id: "b:c" }));
});
