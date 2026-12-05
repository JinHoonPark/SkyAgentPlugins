import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { buildSidebarTree } from "../shared/model/tree.ts";
import { NOW, NOW_MS, agent } from "./fixtures.mjs";
import { createRenderer, entityRef, fakeSnapshotSdk } from "./render-stubs.mjs";

test("keyed SDK subscriptions update and remove model data while retaining original host-local refs", () => {
  const sdk = fakeSnapshotSdk();
  const { state } = sdk;
  state.hosts = [
    { serverId: "b", label: "Second host", status: "online" },
    { serverId: "a", label: "First host", status: "online" },
    { serverId: "off", label: "Offline", status: "offline" },
  ];
  for (const { serverId: hostId } of state.hosts) {
    const project = entityRef("project", hostId, "project");
    const workspace = entityRef("workspace", hostId, "workspace");
    const agentRef = entityRef("agent", hostId, "agent");
    state.projects.push(project);
    state.workspaces.push(workspace);
    state.agents.push(agentRef);
    state.snapshots.project.set(project.key, { ref: project, hostId, displayName: `Project ${hostId}` });
    state.snapshots.workspace.set(workspace.key, {
      id: workspace.id, hostId, projectId: project.id, name: "Directory", title: `Workspace ${hostId}`, lastPromptAt: NOW,
    });
    state.snapshots.agent.set(agentRef.key, agent({ hostId, status: "running" }));
  }

  const renderer = createRenderer("web", { "@getpaseo/plugin/client": sdk.hooks });
  const { useSnapshotSubscriptions } = renderer.load("client/data/snapshot-subscriptions.tsx");
  let model;
  function TestView() {
    const data = useSnapshotSubscriptions();
    model = data.model;
    return createElement("View", null, data.subscriptions);
  }

  const update = () => {
    renderer.render(TestView);
    renderer.render(TestView);
    return buildSidebarTree({
      ...model, nowMs: NOW_MS, active: { workspace: null }, settings: { status: "loading" }, search: "",
    });
  };
  const first = update();
  assert.deepEqual(first.map(({ id }) => id), ["b", "a", "off"]);
  assert.deepEqual(first[2].groups, []);
  assert.deepEqual(model.projects.map(({ name }) => name), ["Project b", "Project a"]);
  assert.deepEqual(model.workspaces.map(({ name }) => name), ["Workspace b", "Workspace a"]);
  assert.deepEqual(model.agents.map(({ hostId, status }) => [hostId, status]), [["b", "running"], ["a", "running"]]);
  assert.ok(sdk.reads.every(({ hostId }) => hostId !== "off"));
  for (const index of [0, 1]) {
    assert.equal(model.projectRefs.get(state.projects[index].key), state.projects[index]);
    assert.equal(model.workspaceRefs.get(state.workspaces[index].key), state.workspaces[index]);
  }

  const [workB, workA] = state.workspaces;
  const originalB = state.snapshots.workspace.get(workB.key);
  state.snapshots.workspace.set(workB.key, { ...originalB, title: "Renamed" });
  assert.equal(update()[0].groups[0].projects[0].workspaces[0].name, "Renamed");

  state.snapshots.workspace.delete(workB.key);
  assert.deepEqual(update()[0].groups[0].projects[0].workspaces, []);
  assert.equal(model.workspaceRefs.has(workB.key), false);
  state.snapshots.workspace.set(workB.key, originalB);
  state.workspaces = [workA];
  assert.deepEqual(update()[0].groups[0].projects[0].workspaces, []);
  assert.equal(model.workspaceRefs.has(workB.key), false);

  state.hosts = state.hosts.map((host) =>
    host.serverId === "a" ? { ...host, status: "offline" } : host,
  );
  assert.deepEqual(update()[1].groups, []);
  assert.equal(model.workspaceRefs.has(workA.key), false);
  assert.equal(model.projectRefs.has(state.projects[1].key), false);
  renderer.unmount();
});
