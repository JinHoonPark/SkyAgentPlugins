import assert from "node:assert/strict";
import test from "node:test";
import { getProjectMenu, getWorkspaceMenu } from "../shared/model/menus.ts";

const labels = (items) => items.map((item) => item.kind === "separator" ? "구분선" : item.label);
const actions = (items) => items.filter((item) => item.kind === "action");

test("AC24: project menu order and toggle label reflect current collapse state", () => {
  for (const [collapsed, toggleLabel] of [[false, "접기"], [true, "펼치기"]]) {
    const menu = getProjectMenu(collapsed);
    assert.deepEqual(labels(menu), ["새 워크스페이스", "설정을 골라 새 워크스페이스…", "구분선", toggleLabel]);
    assert.deepEqual(actions(menu).map(({ actionId }) => actionId), [
      "create-workspace", "configure-workspace", "toggle-project",
    ]);
    for (const item of actions(menu)) {
      assert.match(item.icon, /^[A-Z][A-Za-z0-9]*$/);
      assert.equal(item.disabled, false);
      assert.equal(item.danger, false);
    }
  }
});

test("AC24: workspace menu distinguishes archive and disables agent creation on empty workspaces", () => {
  for (const hasAgents of [true, false]) {
    const menu = getWorkspaceMenu(hasAgents);
    assert.deepEqual(labels(menu), ["열기", "새 에이전트", "이름 변경", "구분선", "보관"]);
    assert.deepEqual(actions(menu).map(({ actionId }) => actionId), [
      "open-workspace", "create-agent", "rename-workspace", "archive-workspace",
    ]);
    for (const item of actions(menu)) {
      assert.match(item.icon, /^[A-Z][A-Za-z0-9]*$/);
      assert.equal(item.danger, item.actionId === "archive-workspace");
      assert.equal(item.disabled, item.actionId === "create-agent" && !hasAgents);
    }
  }
});
