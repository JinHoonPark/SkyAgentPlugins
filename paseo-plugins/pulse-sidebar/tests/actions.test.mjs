import assert from "node:assert/strict";
import test from "node:test";
import { runSidebarAction } from "../client/actions/sidebar-actions.ts";
import { agent } from "./fixtures.mjs";

const project = { kind: "project", key: "project-key", hostId: "host", id: "project" };
const workspace = { kind: "workspace", key: "workspace-key", hostId: "host", id: "workspace" };

function fakeApi({ archiveError = null, creationError } = {}) {
  const calls = [];
  return {
    calls,
    navigation: {
      openWorkspace: (ref) => calls.push(["openWorkspace", ref]),
      openProject: (ref) => calls.push(["openProject", ref]),
    },
    paseo: {
      projects: {
        ref: (ref) => ({
          createWorkspace: async (...args) => {
            if (creationError) throw creationError;
            calls.push(["createWorkspace", ref, ...args]);
          },
        }),
      },
      workspaces: {
        ref: (ref) => ({
          agents: { create: async (...args) => calls.push(["agents.create", ref, ...args]) },
          setTitle: async (...args) => calls.push(["setTitle", ref, ...args]),
          archive: async (...args) => {
            calls.push(["archive", ref, ...args]);
            return { error: archiveError };
          },
        }),
      },
    },
  };
}

test("AC25: routes all six actions with unchanged refs and the target's latest provider", async () => {
  const api = fakeApi();
  const agents = [
    agent({ provider: "old", lastActivityAt: "2026-11-28T11:00:00+09:00" }),
    agent({ provider: "latest", lastActivityAt: "2026-11-28T03:00:00Z" }),
    agent({ hostId: "other", provider: "other-host", lastActivityAt: "2026-11-28T05:00:00Z" }),
    agent({ workspaceId: "other", provider: "other-workspace", lastActivityAt: "2026-11-28T06:00:00Z" }),
  ];
  const cases = [
    [{ actionId: "open-workspace", ref: workspace }, ["openWorkspace", workspace]],
    [{ actionId: "configure-workspace", ref: project }, ["openProject", project]],
    [{ actionId: "create-workspace", ref: project }, ["createWorkspace", project]],
    [{ actionId: "create-agent", ref: workspace, agents }, ["agents.create", workspace, { config: { provider: "latest" } }]],
    [{ actionId: "rename-workspace", ref: workspace, title: "New name" }, ["setTitle", workspace, "New name"]],
    [{ actionId: "archive-workspace", ref: workspace }, ["archive", workspace]],
  ];
  for (const [action] of cases) assert.deepEqual(await runSidebarAction(api, action), { ok: true });
  assert.deepEqual(api.calls, cases.map(([, expected]) => expected));
  for (const [index, [action]] of cases.entries()) assert.equal(api.calls[index][1], action.ref);
});

test("AC25: returns display errors and logs the original exception or archive diagnostic", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const exception = new Error("underlying API exception");
  const failedCreate = await runSidebarAction(fakeApi({ creationError: exception }),
    { actionId: "create-workspace", ref: project });
  const failedArchive = await runSidebarAction(fakeApi({ archiveError: "archive refused" }),
    { actionId: "archive-workspace", ref: workspace });

  assert.deepEqual(failedCreate, { ok: false, message: "워크스페이스를 만들지 못했습니다." });
  assert.deepEqual(failedArchive, { ok: false, message: "워크스페이스를 보관하지 못했습니다." });
  assert.equal(log.mock.calls[0].arguments[1], exception);
  assert.equal(log.mock.calls[1].arguments[1], "archive refused");
});
