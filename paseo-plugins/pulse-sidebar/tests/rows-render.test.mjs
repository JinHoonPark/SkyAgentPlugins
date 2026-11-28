import assert from "node:assert/strict";
import test from "node:test";
import { buildSidebarTree } from "../shared/model/tree.ts";
import { DEFAULT_STATUS_REGISTRY } from "../shared/model/status.ts";
import { NOW, NOW_MS, workspace } from "./fixtures.mjs";
import { colors, createRenderer, findAll, flattenStyle, keyEvent, textOf } from "./render-stubs.mjs";

const first = (tree, predicate) => findAll(tree, predicate)[0];
const ofType = (tree, type) => first(tree, (node) => node.type === type);
const icon = (tree, name) => first(tree, ({ type, props }) => type === "Icon" && props.name === name);
const byLabel = (tree, label) => first(tree, ({ props }) => props.accessibilityLabel === label);
const menuItem = (tree, title) =>
  first(tree, (node) => node.props.accessibilityRole === "menuitem" && textOf(node) === title);

function testTree() {
  return buildSidebarTree({
    hosts: [
      { id: "host", name: "개발 호스트", status: "online" },
      { id: "offline", name: "실험 호스트", status: "offline" },
    ],
    projects: [{ hostId: "host", id: "project", name: "Tools" }],
    workspaces: [workspace({ lastPromptAt: NOW })],
    agents: [],
    nowMs: NOW_MS,
    active: { workspace: null },
    search: "",
    settings: { status: "loading" },
  });
}

function sidebar(overrides = {}) {
  const view = createRenderer();
  const { SidebarContent } = view.load("client/components/sidebar-content.tsx");
  const tree = testTree();
  const actions = [];
  const collapses = [];
  const props = {
    tree, search: "", theme: { colors }, layout: { compact: true },
    hostDetails: new Map([["host", { icon: "Laptop", subtitle: "이 기기" }]]),
    onSearchChange: () => {},
    onCollapse: (...args) => collapses.push(args),
    onAction: (intent) => actions.push(intent),
    ...overrides,
  };
  return {
    view, tree, actions, collapses,
    render: (extra) => view.render(SidebarContent, { ...props, ...extra }),
  };
}

test("AC18: running workspaces replace the branch with throbber and public shimmer", () => {
  const view = createRenderer();
  const { WorkspaceRow } = view.load("client/components/workspace-row.tsx");
  const clock = { interpolate: (config) => config };
  const row = testTree()[0].groups[0].projects[0].workspaces[0];
  const props = { row, colors, clock, compact: false, menuOpen: false, onOpen() {}, onOpenMenu() {} };
  const settled = view.render(WorkspaceRow, props);
  assert.ok(icon(settled, "GitBranch"));
  assert.equal(textOf(ofType(settled, "Text")), "Main");
  assert.equal(ofType(settled, "Shimmer"), undefined);

  const permission = DEFAULT_STATUS_REGISTRY[0];
  const running = view.render(WorkspaceRow, {
    ...props, row: { ...row, isRunning: true, status: permission, match: { start: 0, length: 2 } },
  });
  assert.equal(icon(running, "GitBranch"), undefined);
  assert.equal(ofType(running, "Throbber").props.clock, clock);
  assert.equal(ofType(running, "Shimmer").props.clock, clock);
  assert.equal(ofType(running, "BlinkDot").props.clock, clock);
  assert.equal(textOf(ofType(running, "StatusMark")), "권한");
  const match = first(running, ({ props }) => flattenStyle(props.style).backgroundColor === colors.accent);
  assert.equal(textOf(match), "Ma");
});

test("AC18: an unseen workspace has a bold name and success dot; selection uses theme colors", () => {
  const view = createRenderer();
  const { WorkspaceRow } = view.load("client/components/workspace-row.tsx");
  const row = testTree()[0].groups[0].projects[0].workspaces[0];
  const props = { colors, compact: false, menuOpen: false, onOpen() {}, onOpenMenu() {} };
  const unseen = view.render(WorkspaceRow, { ...props, row: { ...row, status: DEFAULT_STATUS_REGISTRY[2] } });
  assert.equal(flattenStyle(ofType(unseen, "Text").props.style).fontWeight, "600");
  const dot = ofType(ofType(unseen, "StatusMark"), "View");
  assert.equal(dot.props.style.width, 7);
  assert.equal(dot.props.style.backgroundColor, colors.statusSuccess);

  const selected = view.render(WorkspaceRow, { ...props, row: { ...row, isSelected: true } });
  assert.equal(ofType(selected, "Pressable").props.style.backgroundColor, colors.surface2);
  assert.equal(flattenStyle(ofType(selected, "Text").props.style).color, colors.foreground);
  assert.equal(byLabel(selected, "Main").props.accessibilityState.selected, true);
});

test("AC19: shows online and offline headers, and suppresses offline descendants", () => {
  const setup = sidebar();
  const [online, offline] = setup.tree;
  const tree = setup.render({ tree: [online, { ...offline, groups: online.groups }] });
  const [onlineRow, offlineRow] = findAll(tree, ({ type }) => type === "HostRow");
  assert.match(textOf(onlineRow), /개발 호스트이 기기온라인/);
  assert.match(textOf(offlineRow), /실험 호스트오프라인/);
  assert.ok(icon(onlineRow, "Laptop"));
  assert.ok(icon(offlineRow, "Server"));
  assert.ok(ofType(onlineRow, "GroupRow"));
  assert.equal(ofType(offlineRow, "GroupRow"), undefined);
});

test("AC20: compact project buttons stay visible and expanded chevrons rotate 90 degrees", () => {
  const setup = sidebar();
  const tree = setup.render();
  const project = ofType(tree, "ProjectRow");
  assert.ok(icon(project, "Plus"));
  assert.ok(icon(project, "Ellipsis"));
  assert.deepEqual(ofType(ofType(project, "CollapseChevron"), "View").props.style.transform, [{ rotate: "90deg" }]);
  assert.equal(byLabel(project, "Tools").props.style.paddingLeft, 12);
  const workspace = ofType(project, "WorkspaceRow");
  assert.equal(byLabel(workspace, "Main").props.style.paddingLeft, 44);
  assert.ok(first(project, ({ props }) => props.style?.width === 1 && props.style.backgroundColor === colors.border));
});

test("AC26: project and workspace ellipses open target menus and forward the selected intent", () => {
  const setup = sidebar();
  const tree = setup.render();
  const workspaceEllipsis = byLabel(tree, "워크스페이스 메뉴");
  const projectEllipsis = byLabel(tree, "프로젝트 메뉴");
  for (const button of [workspaceEllipsis, projectEllipsis]) {
    assert.equal(button.type, "Pressable");
    assert.equal(typeof button.props.onPress, "function");
    assert.ok(icon(button, "Ellipsis"));
  }

  projectEllipsis.props.onPress();
  let menu = ofType(setup.render(), "RowMenu");
  assert.equal(menu.props.title, "Tools");
  menuItem(menu, "설정을 골라 새 워크스페이스…").props.onPress();
  assert.deepEqual(setup.actions.pop(), { actionId: "configure-workspace", hostId: "host", id: "project" });
  assert.equal(ofType(setup.render(), "RowMenu"), undefined);

  byLabel(setup.render(), "워크스페이스 메뉴").props.onPress();
  menu = ofType(setup.render(), "RowMenu");
  assert.equal(menu.props.title, "Main");
  menuItem(menu, "이름 변경").props.onPress();
  let editor = byLabel(setup.render(), "워크스페이스 이름 변경");
  editor.props.onChangeText("Draft");
  editor.props.onKeyPress(keyEvent("Escape"));
  assert.equal(setup.actions.length, 0);
  assert.equal(textOf(ofType(ofType(setup.render(), "WorkspaceRow"), "HighlightedName")), "Main");

  byLabel(setup.render(), "워크스페이스 메뉴").props.onPress();
  menuItem(ofType(setup.render(), "RowMenu"), "이름 변경").props.onPress();
  editor = byLabel(setup.render(), "워크스페이스 이름 변경");
  editor.props.onSubmitEditing({ nativeEvent: { text: "New name" } });
  assert.deepEqual(setup.actions.pop(), { actionId: "rename-workspace", hostId: "host", id: "workspace", title: "New name" });
});

test("desktop hover reveals buttons, keeps them during handoff to a child and while its menu is open", () => {
  const setup = sidebar({ layout: { compact: false } });
  const project = () => ofType(setup.render(), "ProjectRow");
  assert.equal(byLabel(project(), "프로젝트 메뉴"), undefined);

  const outer = ofType(project(), "Pressable");
  outer.props.onHoverIn();
  const menuButton = byLabel(project(), "프로젝트 메뉴");
  outer.props.onHoverOut();
  menuButton.props.onHoverIn();
  assert.ok(byLabel(project(), "프로젝트 메뉴"));
  menuButton.props.onHoverOut();
  assert.equal(byLabel(project(), "프로젝트 메뉴"), undefined);

  outer.props.onHoverIn();
  byLabel(project(), "프로젝트 메뉴").props.onPress();
  outer.props.onHoverOut();
  assert.ok(byLabel(project(), "프로젝트 메뉴"));
  assert.equal(byLabel(project(), "프로젝트 메뉴").props.accessibilityState.expanded, true);
});

test("sidebar wires collapse, add, open, keyboard search, empty results and errors", () => {
  const setup = sidebar();
  const tree = setup.render({ errorMessage: "동작에 실패했습니다." });
  assert.equal(textOf(first(tree, ({ props }) => props.accessibilityRole === "alert")), "동작에 실패했습니다.");
  const slash = keyEvent("/");
  first(tree, ({ props }) => props.onKeyDown).props.onKeyDown(slash);
  assert.equal(slash.defaultPrevented, true);
  assert.deepEqual(setup.view.focus, ["TextInput"]);

  const [host] = setup.tree;
  const [group] = host.groups;
  const [project] = group.projects;
  ofType(ofType(tree, "HostRow"), "Pressable").props.onPress();
  ofType(ofType(tree, "GroupRow"), "Pressable").props.onPress();
  byLabel(tree, "Tools").props.onPress();
  assert.deepEqual(setup.collapses, [[host.collapseKey, true], [group.collapseKey, true], [project.collapseKey, true]]);
  byLabel(tree, "새 워크스페이스").props.onPress();
  byLabel(tree, "Main").props.onPress();
  assert.deepEqual(setup.actions, [
    { actionId: "create-workspace", hostId: "host", id: "project" },
    { actionId: "open-workspace", hostId: "host", id: "workspace" },
  ]);
  byLabel(tree, "프로젝트 메뉴").props.onPress();
  menuItem(ofType(setup.render(), "RowMenu"), "접기").props.onPress();
  assert.deepEqual(setup.collapses.at(-1), [project.collapseKey, true]);
  assert.match(textOf(setup.render({ tree: [], search: "없음" })), /'없음'와 일치하는 프로젝트·워크스페이스가 없습니다/);
});

test("collapsed projects render collected states in the model order without workspace rows", () => {
  const base = testTree()[0];
  const [group] = base.groups;
  const [project] = group.projects;
  const collection = DEFAULT_STATUS_REGISTRY.map(({ id, display }) => ({ id, display }));
  const tree = [{ ...base, groups: [{ ...group, projects: [{ ...project, collapsed: true, statusCollection: collection }] }] }];
  const rendered = sidebar({ tree }).render();
  const marks = findAll(rendered, ({ type }) => type === "StatusMark");
  assert.deepEqual(marks.map(({ props }) => props.status.id), ["permission", "error", "unseen-result"]);
  assert.ok(icon(marks[1], "CircleAlert"));
  assert.equal(ofType(rendered, "WorkspaceRow"), undefined);
});
