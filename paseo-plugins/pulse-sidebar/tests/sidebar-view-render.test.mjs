import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { z } from "zod";
import { NOW, NOW_MS, agent } from "./fixtures.mjs";
import { colors, createRenderer, entityRef, fakeSnapshotSdk, findAll, textOf } from "./render-stubs.mjs";

const first = (tree, predicate) => findAll(tree, predicate)[0];
const content = (tree) => first(tree, ({ type }) => type === "SidebarContent");
const byLabel = (tree, label) => first(tree, ({ props }) => props.accessibilityLabel === label);
const menuItem = (tree, label) =>
  first(tree, (item) => item.props.accessibilityRole === "menuitem" && textOf(item) === label);

function setup(t) {
  const sdk = fakeSnapshotSdk();
  const queries = [];
  const actionCalls = [];
  const saveCalls = [];
  let added;
  let removed = 0;
  let tick;
  let cleared = false;
  let clock = NOW_MS;
  let failCreate = false;
  const save = async (values, revision) => { saveCalls.push([values, revision]); return true; };
  let settings = { status: "ready", values: {}, revision: "r1", saving: false, save };

  t.mock.method(Date, "now", () => clock);
  t.mock.method(globalThis, "setInterval", (callback, interval) => {
    assert.equal(interval, 60_000);
    tick = callback;
    return "timer";
  });
  t.mock.method(globalThis, "clearInterval", (timer) => {
    assert.equal(timer, "timer");
    cleared = true;
  });

  sdk.state.hosts = [
    { serverId: "a", label: "Alpha", status: "online" },
    { serverId: "b", label: "Beta", status: "online" },
    { serverId: "off", label: "Offline", status: "offline" },
  ];
  for (const [hostId, name, lastPromptAt] of [
    ["a", "Main on Alpha", "2026-11-25T12:00:30.000Z"], ["b", "Release on Beta", NOW],
  ]) {
    const project = entityRef("project", hostId, "project");
    const workspace = entityRef("workspace", hostId, "workspace");
    sdk.state.projects.push(project);
    sdk.state.workspaces.push(workspace);
    sdk.state.snapshots.project.set(project.key, { hostId, ref: project, displayName: `Project ${hostId}` });
    sdk.state.snapshots.workspace.set(workspace.key, {
      hostId, id: workspace.id, projectId: project.id, name, title: null, lastPromptAt,
    });
  }
  const agentRef = entityRef("agent", "b", "agent");
  sdk.state.agents = [agentRef];
  sdk.state.snapshots.agent.set(agentRef.key, agent({ hostId: "b" }));
  const navigation = {
    openWorkspace: (ref) => actionCalls.push(["open", ref]),
    openProject: (ref) => actionCalls.push(["configure", ref]),
  };
  const paseo = {
    projects: {
      ref: (ref) => ({ createWorkspace: async () => {
        actionCalls.push(["create", ref]);
        if (failCreate) throw new Error("offline while creating");
      } }),
    },
    workspaces: {
      ref: (ref) => ({
        agents: { create: async (options) => actionCalls.push(["agent", ref, options]) },
        setTitle: async (title) => actionCalls.push(["title", ref, title]),
      }),
    },
  };
  const renderer = createRenderer("web", {
    "@getpaseo/plugin": { defineSettings: (definition) => definition },
    "@getpaseo/plugin/client": {
      ...sdk.hooks,
      useSettings: () => settings,
      usePaseo: () => paseo,
      getPaseoClient: (hostId) => {
        queries.push(hostId);
        return { agents: { list: async () => {
          const entries = hostId === "b" ? [{ agent: { id: "agent", activeTurn: { turnId: "turn", startedAt: null } } }] : [];
          const result = { entries, pageInfo: { nextCursor: null } };
          return { ...result, subscription: { subscribe: () => () => {}, release: async () => {} } };
        } } };
      },
    },
    zod: { z },
  });
  const { default: contribute } = renderer.load("index.client.tsx");
  const addSidebarView = t.mock.fn((contribution) => {
    added = contribution;
    return () => removed++;
  });
  const cleanup = contribute({ addSidebarView });
  const props = {
    active: { workspace: sdk.state.workspaces[1], agent: null },
    theme: { colors }, layout: { compact: true }, navigation,
  };

  return {
    added, addSidebarView, cleanup, queries, sdk, props, actionCalls, saveCalls,
    get removed() { return removed; },
    get cleared() { return cleared; },
    failCreate: (fail) => { failCreate = fail; },
    updateSettings: (values, revision) => { settings = { ...settings, values, revision }; },
    advance: () => { clock += 60_000; tick(); },
    render() {
      renderer.render(added.Component, props);
      return renderer.render(added.Component, props);
    },
    unmount: renderer.unmount,
  };
}

test("AC3: registers a single lazy Pulse Sidebar view and returns its cleanup", (t) => {
  const app = setup(t);
  assert.equal(app.addSidebarView.mock.callCount(), 1);
  assert.equal(app.added.id, "pulse-sidebar");
  assert.equal(app.added.title, "펄스 사이드바");
  assert.equal(typeof app.added.Component, "function");
  assert.deepEqual(app.sdk.reads, []);
  assert.deepEqual(app.queries, []);
  app.cleanup();
  assert.equal(app.removed, 1);
});

test("registered view composes hooks, selection, direct turns, search, device collapse and the timer", async (t) => {
  const app = setup(t);
  let tree = app.render();
  await setImmediate();
  tree = app.render();
  const rows = content(tree).props.tree;
  assert.deepEqual(rows.map(({ id }) => id), ["a", "b", "off"]);
  assert.deepEqual(rows[2].groups, []);
  assert.equal(rows[0].groups[0].projects[0].workspaces[0].isSelected, false);
  const beta = rows[1].groups[0].projects[0].workspaces[0];
  assert.equal(beta.isSelected, true);
  assert.equal(beta.isRunning, true);
  assert.deepEqual(app.queries, ["a", "b"]);

  first(tree, ({ type }) => type === "TextInput").props.onChangeText("mAiN");
  tree = app.render();
  assert.deepEqual(content(tree).props.tree.map(({ id }) => id), ["a"]);
  assert.match(textOf(tree), /Main on Alpha/);
  assert.equal(app.saveCalls.length, 0);
  byLabel(tree, "검색어 지우기").props.onPress();
  tree = app.render();
  assert.deepEqual(content(tree).props.tree.map(({ id }) => id), ["a", "b", "off"]);

  const collapseKey = rows[0].groups[0].projects[0].collapseKey;
  byLabel(tree, "Project a").props.onPress();
  app.render();
  assert.deepEqual(app.saveCalls, [[{ [collapseKey]: true }, "r1"]]);
  app.updateSettings({ [collapseKey]: true }, "r2");
  await setImmediate();
  assert.equal(content(app.render()).props.tree[0].groups[0].projects[0].collapsed, true);

  app.advance();
  tree = app.render();
  assert.equal(content(tree).props.tree[0].groups[0].group, "inactive");
  assert.equal(content(tree).props.tree[1].groups[0].group, "active");
  app.unmount();
  assert.equal(app.cleared, true);
});

test("surface intents call the correct host SDK ref and render failures until a successful action", async (t) => {
  const app = setup(t);
  const [workA] = app.sdk.state.workspaces;
  const [, projectB] = app.sdk.state.projects;
  const log = t.mock.method(console, "error", () => {});
  const tree = app.render();
  const savedActionHandler = content(tree).props.onAction;
  const [, hostB] = findAll(tree, ({ type }) => type === "HostRow");
  app.failCreate(true);
  byLabel(hostB, "새 워크스페이스").props.onPress();
  await setImmediate();
  assert.equal(app.actionCalls[0][1], projectB);
  assert.equal(log.mock.callCount(), 1);
  assert.match(textOf(app.render()), /워크스페이스를 만들지 못했습니다/);

  byLabel(app.render(), "Main on Alpha").props.onPress();
  await setImmediate();
  assert.equal(app.actionCalls[1][1], workA);
  assert.equal(first(app.render(), ({ props }) => props.accessibilityRole === "alert"), undefined);

  app.sdk.state.workspaces = app.sdk.state.workspaces.slice(1);
  app.render();
  await savedActionHandler({ actionId: "open-workspace", hostId: workA.hostId, id: workA.id });
  assert.equal(app.actionCalls.length, 2);
  assert.match(textOf(app.render()), /대상이 더 이상 목록에 없습니다/);
  app.unmount();
});

test("workspace menu and inline editing pass the chosen ref, provider and submitted title", async (t) => {
  const app = setup(t);
  const [, target] = app.sdk.state.workspaces;
  function openBetaMenu() {
    const [, beta] = findAll(app.render(), ({ type }) => type === "HostRow");
    byLabel(beta, "워크스페이스 메뉴").props.onPress();
    return app.render();
  }

  menuItem(openBetaMenu(), "새 에이전트").props.onPress();
  await setImmediate();
  assert.deepEqual(app.actionCalls[0], ["agent", target, { config: { provider: "codex" } }]);
  assert.equal(app.actionCalls[0][1], target);

  menuItem(openBetaMenu(), "이름 변경").props.onPress();
  const editor = byLabel(app.render(), "워크스페이스 이름 변경");
  editor.props.onSubmitEditing({ nativeEvent: { text: "Release v2" } });
  await setImmediate();
  assert.deepEqual(app.actionCalls[1], ["title", target, "Release v2"]);
  assert.equal(app.actionCalls[1][1], target);
  app.unmount();
});
