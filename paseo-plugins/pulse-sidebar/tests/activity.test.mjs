import assert from "node:assert/strict";
import test from "node:test";
import { getProjectActivity, getWorkspaceActivity } from "../shared/model/activity.ts";
import { compareProjects, compareWorkspaces } from "../shared/model/sorting.ts";
import { agent, NOW_MS, OLD_PROMPT, workspace } from "./fixtures.mjs";

test("AC7: workspace activity uses the latest prompt, agent activity or injected time", () => {
  const prompted = workspace({ lastPromptAt: OLD_PROMPT });
  const scheduledAt = "2026-11-28T05:00:00.000Z";
  assert.equal(getWorkspaceActivity(prompted, [], NOW_MS).lastActivityAtMs, Date.parse(OLD_PROMPT));

  const scheduled = getWorkspaceActivity(prompted, [
    agent({ lastActivityAt: scheduledAt }),
    agent({ id: "older" }),
  ], NOW_MS);
  assert.equal(scheduled.lastActivityAtMs, Date.parse(scheduledAt));
  assert.equal(getProjectActivity([scheduled], NOW_MS).group, "active");

  const running = getWorkspaceActivity(prompted, [agent({ status: "running" })], NOW_MS);
  assert.equal(running.lastActivityAtMs, NOW_MS);
  assert.equal(getProjectActivity([running], NOW_MS).group, "active");
  assert.equal(getWorkspaceActivity(workspace(), [], NOW_MS).lastActivityAtMs, null);
});

test("AC8: 72 hours is inclusive, older or missing activity is inactive", () => {
  const atBoundary = getWorkspaceActivity(
    workspace({ lastPromptAt: "2026-11-25T21:00:00.000+09:00" }), [], NOW_MS,
  );
  const beforeBoundary = getWorkspaceActivity(
    workspace({ lastPromptAt: "2026-11-25T11:59:00.000Z" }), [], NOW_MS,
  );
  const noActivity = getWorkspaceActivity(workspace(), [], NOW_MS);
  assert.equal(getProjectActivity([noActivity, atBoundary], NOW_MS).group, "active");
  assert.equal(getProjectActivity([beforeBoundary], NOW_MS).group, "inactive");
  assert.equal(getProjectActivity([noActivity, noActivity], NOW_MS).group, "inactive");
  assert.equal(getProjectActivity([], NOW_MS).group, "inactive");
});

test("AC10 (unit): advancing only now by 73 hours reclassifies the same data", () => {
  const row = workspace({ lastPromptAt: "2026-11-28T12:00:00.000Z" });
  const classifyAt = (nowMs) => getProjectActivity([getWorkspaceActivity(row, [], nowMs)], nowMs);

  assert.equal(classifyAt(NOW_MS).group, "active");
  assert.equal(classifyAt(Date.parse("2026-12-01T13:00:00.000Z")).group, "inactive");
});

test("AC11: sorts project names with Korean base collation", () => {
  const names = ["web", "Atlas", "가나", "beta"];
  const projects = names.map((name) => ({ hostId: "host", id: name, name }));
  const expected = names.toSorted((left, right) =>
    left.localeCompare(right, "ko", { sensitivity: "base" }),
  );
  assert.deepEqual(projects.toSorted(compareProjects).map(({ name }) => name), expected);
  assert.equal(compareProjects({ ...projects[0], name: "atlas" }, projects[1]), 0);
});

test("AC11: sorts workspaces by instant then name, keeping old and undated workspaces", () => {
  const rows = [
    workspace({ name: "empty" }),
    workspace({ name: "Zulu", lastPromptAt: "2026-11-27T03:00:00.000Z" }),
    workspace({ name: "old", lastPromptAt: "2026-11-16T12:00:00.000Z" }),
    workspace({ name: "alpha", lastPromptAt: "2026-11-27T12:00:00.000+09:00" }),
    workspace({ name: "latest", lastPromptAt: "2026-11-28T00:00:00.000Z" }),
  ];
  assert.deepEqual(rows.toSorted(compareWorkspaces).map(({ name }) => name), [
    "latest", "alpha", "Zulu", "old", "empty",
  ]);
});

test("AC14: activeTurn overrides status for workspace and project running activity", () => {
  const row = workspace({ lastPromptAt: OLD_PROMPT });
  const cases = [
    [agent({ status: "running" }), true],
    [agent({ status: "idle" }), false],
    [agent({ status: "running", activeTurn: null }), false],
    [agent({ status: "idle", activeTurn: { turnId: "turn", startedAt: null } }), true],
  ];
  const idleWorkspace = getWorkspaceActivity(workspace(), [], NOW_MS);
  for (const [candidate, isRunning] of cases) {
    const activity = getWorkspaceActivity(row, [agent(), candidate], NOW_MS);
    assert.equal(activity.isRunning, isRunning);
    assert.equal(activity.lastActivityAtMs, isRunning ? NOW_MS : Date.parse(OLD_PROMPT));
    assert.equal(getProjectActivity([idleWorkspace, activity], NOW_MS).isRunning, isRunning);
  }
});
