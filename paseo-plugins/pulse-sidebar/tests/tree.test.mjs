import assert from "node:assert/strict";
import test from "node:test";
import { getCollapseState } from "../shared/model/collapse.ts";
import { getProjectTileColor, getProjectTileInitial } from "../shared/model/project-avatar.ts";
import { buildSidebarTree } from "../shared/model/tree.ts";
import { agent, NOW, NOW_MS, OLD_PROMPT, workspace } from "./fixtures.mjs";

function host(id = "host", status = "online") {
  return { id, status, name: id };
}

function project(id = "project", name = "Tools", hostId = "host") {
  return { hostId, id, name };
}

function input(overrides = {}) {
  return {
    hosts: [host()],
    projects: [project()],
    workspaces: [],
    agents: [],
    settings: { status: "ready", values: {}, revision: "rev-1" },
    active: { workspace: null },
    search: "",
    nowMs: NOW_MS,
    ...overrides,
  };
}

function settingsWithCollapsed(...targets) {
  const { settings } = input();
  const keys = targets.map((target) => getCollapseState(settings, target).collapseKey);
  const values = Object.freeze(Object.fromEntries(keys.map((key) => [key, true])));
  return { ...settings, values };
}

test("AC9: a new prompt moves a project into active while selection alone does not", () => {
  const oldWorkspace = workspace({ lastPromptAt: OLD_PROMPT });
  const initial = input({ workspaces: [oldWorkspace] });
  assert.equal(buildSidebarTree(initial)[0].groups[0].group, "inactive");

  const selected = { ...initial, active: { workspace: { hostId: "host", id: oldWorkspace.id } } };
  const [inactive] = buildSidebarTree(selected)[0].groups;
  assert.equal(inactive.group, "inactive");
  assert.equal(inactive.projects[0].workspaces[0].isSelected, true);

  const prompted = { ...initial, workspaces: [{ ...oldWorkspace, lastPromptAt: NOW }] };
  assert.deepEqual(buildSidebarTree(prompted)[0].groups.map(({ group }) => group), ["active"]);
});

test("AC12: omits empty groups and counts projects, including projects with no workspaces", () => {
  const [mixed, activeOnly, empty] = buildSidebarTree(input({
    hosts: [host(), host("active-only"), host("empty")],
    projects: [project("inactive"), project(), project("alone", "Alone", "active-only"), project("beta")],
    workspaces: [
      workspace({ lastPromptAt: NOW }),
      workspace({ id: "second", projectId: "beta", lastPromptAt: NOW }),
      workspace({ hostId: "active-only", projectId: "alone", lastPromptAt: NOW }),
    ],
  }));
  assert.deepEqual(mixed.groups.map(({ group, count }) => [group, count]), [["active", 2], ["inactive", 1]]);
  assert.deepEqual(activeOnly.groups.map(({ group }) => group), ["active"]);
  assert.deepEqual(empty.groups, []);
  for (const group of [...mixed.groups, ...activeOnly.groups]) {
    assert.equal(group.count, group.projects.length);
  }
  assert.deepEqual(mixed.groups[1].projects[0].workspaces, []);
});

test("AC16: only collapsed projects collect unique workspace states in registry order", () => {
  const rows = ["unseen", "error", "permission", "duplicate"].map((id) =>
    workspace({ id, name: id }),
  );
  const snapshot = input({
    workspaces: rows,
    agents: [
      agent({ id: "unseen-agent", workspaceId: "unseen", attentionReason: "finished", requiresAttention: true }),
      agent({ id: "error-agent", workspaceId: "error", status: "error" }),
      agent({ id: "permission-agent", workspaceId: "permission", attentionReason: "permission" }),
      agent({ id: "duplicate-agent", workspaceId: "duplicate", attentionReason: "permission" }),
    ],
  });
  const closed = buildSidebarTree({
    ...snapshot,
    settings: settingsWithCollapsed({ kind: "project", hostId: "host", projectId: "project" }),
  })[0];
  assert.equal(closed.groups[0].projects[0].collapsed, true);
  assert.deepEqual(closed.groups[0].projects[0].statusCollection.map(({ id }) => id), [
    "permission", "error", "unseen-result",
  ]);
  assert.equal("statusCollection" in closed, false);

  const open = buildSidebarTree(snapshot)[0];
  assert.equal(open.groups[0].projects[0].collapsed, false);
  assert.deepEqual(open.groups[0].projects[0].statusCollection, []);
});

test("AC17: retains host order and suppresses all groups from non-online hosts", () => {
  const statuses = ["error", "online", "idle", "offline", "connecting"];
  const hosts = statuses.map((status) => host(status, status));
  const rows = buildSidebarTree(input({
    hosts,
    projects: [project("project", "stale", "error"), project("project", "current", "online")],
    workspaces: [workspace({ hostId: "error", lastPromptAt: NOW })],
  }));

  assert.deepEqual(rows.map(({ id }) => id), statuses);
  assert.deepEqual(rows.map(({ isOnline }) => isOnline), [false, true, false, false, false]);
  assert.deepEqual(rows.map(({ canCollapse }) => canCollapse), [false, true, false, false, false]);
  assert.deepEqual(rows.map(({ groups }) => groups.length), [0, 1, 0, 0, 0]);
});

test("AC17: offline hosts do not read collapse values and reconnect with stored or default state", () => {
  const target = { kind: "host", hostId: "host" };
  const { collapseKey } = getCollapseState({ status: "loading" }, target);
  const values = Object.freeze({ [collapseKey]: true });
  const settings = { status: "ready", revision: "rev", values };
  const [initial] = buildSidebarTree(input({ settings }));
  assert.equal(initial.collapsed, true);

  let reads = 0;
  const monitoredValues = new Proxy(values, {
    get(document, key) {
      if (key === collapseKey) reads++;
      return document[key];
    },
  });
  const [offline] = buildSidebarTree(input({
    hosts: [host("host", "offline")], settings: { ...settings, values: monitoredValues },
  }));
  assert.equal(offline.canCollapse, false);
  assert.equal("collapseKey" in offline, false);
  assert.equal("collapsed" in offline, false);
  assert.equal(reads, 0);
  assert.deepEqual(values, { [collapseKey]: true });

  const reconnected = buildSidebarTree(input({
    hosts: [host(), host("other")], settings,
  }));
  assert.deepEqual(reconnected.map(({ canCollapse, collapsed }) => [canCollapse, collapsed]), [
    [true, true], [true, false],
  ]);
});

test("AC21: keeps matching branches, all children of matching projects and their original activity group", () => {
  const snapshot = input({
    hosts: [host(), host("unmatched"), host("offline", "offline")],
    projects: [
      project(),
      project("matched", "MAINTENANCE"),
      project("discarded", "Other"),
      project("empty-match", "main empty"),
      project("other", "Unmatched project", "unmatched"),
      project("project", "main offline", "offline"),
    ],
    workspaces: [
      workspace({ id: "current", name: "release", lastPromptAt: NOW }),
      workspace({ id: "old-match", name: "Repo/MaIn", lastPromptAt: OLD_PROMPT }),
      workspace({ id: "extra", projectId: "matched", name: "docs" }),
      workspace({ id: "main", projectId: "matched", name: "main" }),
      workspace({ id: "skip", projectId: "discarded", name: "archive" }),
    ],
    search: "main",
  });
  const result = buildSidebarTree(snapshot);
  assert.deepEqual(result.map(({ id }) => id), ["host"]);
  const [activeGroup, inactiveGroup] = result[0].groups;
  assert.equal(activeGroup.group, "active");
  assert.equal(activeGroup.count, 1);
  assert.deepEqual(activeGroup.projects[0].workspaces.map(({ id }) => id), ["old-match"]);
  assert.equal(inactiveGroup.group, "inactive");
  assert.equal(inactiveGroup.count, 2);
  assert.deepEqual(inactiveGroup.projects.find(({ id }) => id === "matched").workspaces.map(({ id }) => id), [
    "extra", "main",
  ]);
  assert.deepEqual(inactiveGroup.projects.find(({ id }) => id === "empty-match").workspaces, []);
  assert.deepEqual(buildSidebarTree({ ...snapshot, search: "absent" }), []);
});

test("AC22: search overrides collapse for display and clearing it restores the saved document", () => {
  const settings = settingsWithCollapsed(
    { kind: "host", hostId: "host" },
    { kind: "group", hostId: "host", group: "inactive" },
    { kind: "project", hostId: "host", projectId: "project" },
  );
  const documentBeforeSearch = { ...settings.values };
  const snapshot = input({ settings, workspaces: [workspace()] });
  const collapsedRows = (tree) => {
    const [hostRow] = tree;
    const [group] = hostRow.groups;
    return [hostRow.collapsed, group.collapsed, group.projects[0].collapsed];
  };

  assert.deepEqual(collapsedRows(buildSidebarTree(snapshot)), [true, true, true]);
  assert.deepEqual(collapsedRows(buildSidebarTree({ ...snapshot, search: "main" })), [false, false, false]);
  assert.deepEqual(settings.values, documentBeforeSearch);
  assert.deepEqual(collapsedRows(buildSidebarTree({ ...snapshot, search: "" })), [true, true, true]);
});

test("AC23 (unit): reports the actual first match offsets in each display name", () => {
  const snapshot = input({
    projects: [project("project", "İ😀 MAIN Tools")],
    workspaces: [
      workspace({ name: "Repo/MaIn/main" }),
      workspace({ id: "extra", name: "release" }),
    ],
    search: "main",
  });
  const [row] = buildSidebarTree(snapshot)[0].groups[0].projects;
  assert.deepEqual(row.match, { start: 4, length: 4 });
  assert.deepEqual(
    Object.fromEntries(row.workspaces.map(({ id, match }) => [id, match])),
    { workspace: { start: 5, length: 4 }, extra: null },
  );

  const [literal] = buildSidebarTree(input({
    projects: [project("project", "source [v1].")],
    search: "[v1].",
  }))[0].groups[0].projects;
  assert.deepEqual(literal.match, { start: 7, length: 5 });
});

test("AC35: assembles hook-only data and isolates same IDs across hosts", () => {
  const snapshot = input({
    hosts: [host(), host("other")],
    projects: [project(), project("project", "Other tools", "other")],
    workspaces: [
      workspace(),
      workspace({ id: "permission", name: "permission" }),
      workspace({ id: "error", name: "error" }),
      workspace({ hostId: "other" }),
    ],
    agents: [
      agent({ status: "running", attentionReason: "finished", requiresAttention: true }),
      agent({ id: "permission-agent", workspaceId: "permission", attentionReason: "permission" }),
      agent({ id: "error-agent", workspaceId: "error", status: "error" }),
      agent({ hostId: "other", attentionReason: "finished", requiresAttention: true }),
    ],
    active: { workspace: { hostId: "host", id: "workspace" } },
  });
  const [first, second] = buildSidebarTree(snapshot);
  const [activeGroup] = first.groups;
  const [activeProject] = activeGroup.projects;
  const rows = new Map(activeProject.workspaces.map((row) => [row.id, row]));
  assert.equal(activeGroup.group, "active");
  assert.equal(activeProject.isRunning, true);
  assert.equal(rows.get("workspace").isRunning, true);
  assert.equal(rows.get("workspace").isSelected, true);
  assert.equal(rows.get("workspace").status, null);
  assert.equal(rows.get("permission").status.id, "permission");
  assert.equal(rows.get("error").status.id, "error");

  const [inactiveGroup] = second.groups;
  const [inactiveProject] = inactiveGroup.projects;
  const [unseen] = inactiveProject.workspaces;
  assert.equal(inactiveGroup.group, "inactive");
  assert.equal(inactiveProject.isRunning, false);
  assert.equal(unseen.isRunning, false);
  assert.equal(unseen.isSelected, false);
  assert.equal(unseen.status.id, "unseen-result");
});

test("AC38: project avatars hash the full name and select a Unicode letter or number", () => {
  for (const [name, color, initial] of [
    ["paseo-desktop", "#475569", "P"],
    ["pulse-sidebar", "#BE185D", "P"],
    ["블로그 리뉴얼", "#BE185D", "블"],
    ["  _atlas-api", "#4F46E5", "A"],
    ["9lives", "#9A3412", "9"],
    ["---", "#475569", "-"],
    ["", "#0E7490", "?"],
    [" 🧭_𐐀앱", "#4F46E5", "𐐀"],
    ["🧭", "#4F46E5", "🧭"],
    ["#٠project", "#9A3412", "٠"],
    ["_Ⅷ", "#BE185D", "Ⅷ"],
  ]) {
    assert.equal(getProjectTileColor(name), color, JSON.stringify(name));
    assert.equal(getProjectTileInitial(name), initial, JSON.stringify(name));
  }
  assert.equal(getProjectTileInitial(" \t "), "?");
});

test("AC38: equal display names have identical avatars across hosts", () => {
  const rows = buildSidebarTree(input({
    hosts: [host(), host("other")],
    projects: [project("first", "pulse-sidebar"), project("second", "pulse-sidebar", "other")],
  }));
  assert.deepEqual(rows.map((row) => row.groups[0].projects[0].avatar), [
    { color: "#BE185D", initial: "P" },
    { color: "#BE185D", initial: "P" },
  ]);
});
