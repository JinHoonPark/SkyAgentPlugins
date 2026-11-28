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

test("AC18: both row types keep the centered icon and render a shared-clock ring only while running", () => {
  const view = createRenderer();
  const { WorkspaceRow } = view.load("client/components/workspace-row.tsx");
  const { ProjectRow } = view.load("client/components/project-row.tsx");
  const clock = { interpolate: (config) => config };
  const project = testTree()[0].groups[0].projects[0];
  const theme = { ...colors, foreground: "#fafafa", foregroundMuted: "#a1a5a4", statusDotRunning: "running" };
  const props = { colors: theme, clock, compact: false, menuOpen: false };
  const cases = [
    { component: WorkspaceRow, row: project.workspaces[0], iconName: "GitBranch", fontSize: 13, weight: "400", base: theme.foregroundMuted },
    { component: ProjectRow, row: project, iconName: "Folder", fontSize: 13.5, weight: "600", base: "#bfc1c1ff" },
  ];

  for (const { component, row, iconName, fontSize, weight, base } of cases) {
    const settled = view.render(component, { ...props, row });
    const idleSlot = ofType(ofType(settled, "RowTypeIcon"), "View");
    const slotStyle = flattenStyle(idleSlot.props.style);
    assert.deepEqual([slotStyle.width, slotStyle.height, slotStyle.alignItems, slotStyle.justifyContent],
      [20, 20, "center", "center"]);
    assert.equal(icon(idleSlot, iconName).props.size, 14);
    assert.equal(ofType(idleSlot, "RunningRing"), undefined);
    assert.equal(ofType(settled, "Shimmer"), undefined);
    assert.equal(textOf(ofType(settled, "Text")), row.name);

    const updated = {
      ...row, isRunning: true, match: { start: 0, length: 2 },
      status: DEFAULT_STATUS_REGISTRY[0],
    };
    const running = view.render(component, { ...props, row: updated });
    const slot = ofType(ofType(running, "RowTypeIcon"), "View");
    assert.deepEqual(flattenStyle(slot.props.style), slotStyle);
    assert.equal(icon(slot, iconName).props.size, 14);
    const ring = ofType(slot, "RunningRing");
    assert.equal(ring.props.clock, clock);
    const arc = flattenStyle(ofType(ring, "Animated.View").props.style);
    assert.deepEqual(
      [arc.width, arc.height, arc.position, arc.top, arc.left, arc.borderWidth, arc.borderRadius],
      [20, 20, "absolute", 0, 0, 1.5, 10],
    );
    assert.deepEqual([arc.borderColor, arc.borderTopColor, arc.borderRightColor], ["transparent", "running", "running"]);
    assert.equal(arc.borderBottomColor, undefined);
    assert.equal(arc.borderLeftColor, undefined);
    assert.equal(arc.transform[0].rotate.clock, clock);
    const track = flattenStyle(ofType(ring, "View").props.style);
    assert.deepEqual([track.width, track.height, track.position, track.borderWidth, track.borderColor, track.opacity],
      [20, 20, "absolute", 1.5, "running", 0.18]);

    const shimmer = ofType(running, "Shimmer");
    assert.equal(shimmer.props.clock, clock);
    assert.equal(shimmer.props.baseColor, base);
    assert.equal(shimmer.props.lightColor, theme.foreground);
    const shimmerText = flattenStyle(ofType(shimmer, "Animated.Text").props.style);
    assert.deepEqual([shimmerText.fontSize, shimmerText.fontWeight, shimmerText.opacity], [fontSize, weight, undefined]);
    const match = first(running, ({ props }) => flattenStyle(props.style).backgroundColor === colors.accent);
    assert.equal(textOf(match), row.name.slice(0, 2));
    assert.equal(flattenStyle(match.props.style).fontSize, fontSize);
    if (iconName === "GitBranch") {
      assert.equal(ofType(running, "BlinkDot").props.clock, clock);
      assert.equal(textOf(ofType(running, "StatusMark")), "권한");
    }
  }
});

test("AC18: an unseen workspace has a bold foreground name and success dot", () => {
  const view = createRenderer();
  const { WorkspaceRow } = view.load("client/components/workspace-row.tsx");
  const row = testTree()[0].groups[0].projects[0].workspaces[0];
  const props = { colors, compact: false, menuOpen: false, onOpen() {}, onOpenMenu() {} };
  const unseen = view.render(WorkspaceRow, { ...props, row: { ...row, status: DEFAULT_STATUS_REGISTRY[2] } });
  const nameStyle = flattenStyle(ofType(unseen, "Text").props.style);
  assert.deepEqual([nameStyle.fontWeight, nameStyle.color], ["600", colors.foreground]);
  const dot = ofType(ofType(unseen, "StatusMark"), "View");
  assert.equal(dot.props.style.width, 7);
  assert.equal(dot.props.style.backgroundColor, colors.statusSuccess);
});

for (const platform of ["web", "ios"]) {
  for (const selected of [true, false]) {
    const state = selected ? "selected" : "unseen";
    test(`AC18/AC36: running ${state} workspace keeps foreground and a visible sweep (${platform})`, () => {
      const view = createRenderer(platform);
      const { WorkspaceRow } = view.load("client/components/workspace-row.tsx");
      const { useMotionClock } = view.load("client/motion/clock.ts");
      const workspace = testTree()[0].groups[0].projects[0].workspaces[0];
      const theme = { ...colors, foreground: "#fafafa", foregroundMuted: "#a1a5a4", surface0: "#181b1a", surface2: "#272a29" };
      const row = {
        ...workspace, isRunning: true, isSelected: selected,
        status: selected ? null : DEFAULT_STATUS_REGISTRY[2],
      };
      function App() {
        return WorkspaceRow({
          row, colors: theme, clock: useMotionClock(), compact: false, menuOpen: false, onOpen() {}, onOpenMenu() {},
        });
      }

      let tree = view.render(App);
      const shimmer = ofType(tree, "Shimmer");
      assert.equal(shimmer.props.baseColor, theme.foreground);
      assert.equal(shimmer.props.lightColor, theme.foreground);
      assert.equal(ofType(tree, "Pressable").props.style.backgroundColor, selected ? theme.surface2 : undefined);
      assert.equal(shimmer.props.textStyle.fontWeight, selected ? "400" : "600");

      view.frames.advance(16);
      view.frames.advance(500);
      if (platform === "web") {
        const style = flattenStyle(ofType(shimmer, "Animated.Text").props.style);
        assert.equal(style.backgroundClip, "text");
        assert.match(style.backgroundImage, /#fafafa 36%.*#fafafa 48%, #fafafa 52%.*#fafafa 64%/);
        assert.match(style.backgroundImage, /#fafafac7 43%.*#fafafac7 57%/, "contrast surrounds the bright crest");
        const position = style.backgroundPosition.read();
        view.frames.advance(16);
        assert.notEqual(style.backgroundPosition.read(), position);
      } else {
        const clipped = first(shimmer, ({ props }) => flattenStyle(props.style).overflow === "hidden");
        clipped.props.onLayout({ nativeEvent: { layout: { width: 80 } } });
        tree = view.render(App);
        const native = ofType(tree, "NativeShimmer");
        const style = flattenStyle(ofType(native, "Text").props.style);
        assert.equal(style.color, theme.foreground);
        const band = ofType(native, "Animated.View");
        const bandStyle = flattenStyle(band.props.style);
        const rowSurface = selected ? theme.surface2 : theme.surface0;
        const litLayer = first(band, ({ props }) =>
          props.style?.backgroundColor === theme.foreground && props.style.opacity > 0,
        );
        assert.notEqual(litLayer.props.style.backgroundColor, rowSurface);
        assert.equal(bandStyle.opacity.read(), 1);
        const translate = bandStyle.transform[0].translateX;
        const position = translate.read();
        view.frames.advance(16);
        assert.ok(translate.read() > position);
      }
      view.unmount();
    });
  }
}

test("AC19: full-width host bands keep their section spacing and offline hosts are static", () => {
  const setup = sidebar();
  const [online, offline] = setup.tree;
  const tree = setup.render({
    tree: [online, { ...offline, groups: online.groups }],
    hostDetails: new Map([
      ["host", { icon: "Laptop", subtitle: "이 기기" }],
      ["offline", { icon: "Server", subtitle: "원격 기기" }],
    ]),
  });
  const scroller = ofType(tree, "ScrollView");
  const scrollStyle = scroller.props.contentContainerStyle;
  assert.equal(scrollStyle.gap, 12);
  assert.equal(scrollStyle.paddingHorizontal, undefined);
  const [onlineRow, offlineRow] = findAll(scroller, ({ type }) => type === "HostRow");
  assert.match(textOf(onlineRow), /개발 호스트이 기기온라인/);
  assert.match(textOf(offlineRow), /실험 호스트원격 기기오프라인/);
  assert.ok(ofType(onlineRow, "GroupRow"));
  assert.equal(ofType(offlineRow, "GroupRow"), undefined);

  const getBand = (row) => first(row, ({ props }) => flattenStyle(props.style).height === 34);
  const onlineBand = getBand(onlineRow);
  const offlineBand = getBand(offlineRow);
  for (const band of [onlineBand, offlineBand]) {
    const style = flattenStyle(band.props.style);
    assert.deepEqual([style.backgroundColor, style.borderColor, style.borderTopWidth, style.borderBottomWidth],
      [colors.surface1, colors.border, 1, 1]);
    for (const margin of [style.margin, style.marginHorizontal, style.marginLeft, style.marginRight]) {
      assert.equal(margin ?? 0, 0);
    }
    assert.equal(style.borderRadius, undefined);
    const [name, subtitle] = findAll(band, ({ type }) => type === "Text");
    assert.deepEqual([name.props.style.fontSize, name.props.style.fontWeight, name.props.style.color],
      [12.5, "700", colors.foreground]);
    assert.equal(subtitle.props.style.fontSize, 11);
    assert.equal(subtitle.props.style.color, colors.foregroundMuted);
  }

  assert.equal(onlineBand.type, "Pressable");
  assert.equal(onlineBand.props.accessibilityState.expanded, true);
  assert.ok(icon(onlineBand, "ChevronRight"));
  assert.equal(icon(onlineBand, "Laptop").props.color, colors.foreground);
  onlineBand.props.onPress();
  assert.deepEqual(setup.collapses, [[online.collapseKey, true, online.id]]);
  assert.equal(offlineBand.type, "View");
  assert.equal(offlineBand.props.onPress, undefined);
  assert.equal(offlineBand.props.accessibilityState?.expanded, undefined);
  assert.equal(icon(offlineBand, "ChevronRight"), undefined);
  assert.equal(offlineBand.children[0].props.style.width, onlineBand.children[0].props.style.width);
  assert.equal(offlineBand.children[0].children.length, 0);
  const dimmed = first(offlineBand, ({ props }) => flattenStyle(props.style).opacity === 0.55);
  assert.ok(icon(dimmed, "Server"));
  assert.match(textOf(dimmed), /실험 호스트원격 기기/);
  assert.doesNotMatch(textOf(dimmed), /오프라인/);
});

test("AC20: compact project buttons stay visible and expanded chevrons rotate 90 degrees", () => {
  const setup = sidebar();
  const project = ofType(setup.render(), "ProjectRow");
  assert.ok(icon(project, "Plus"));
  assert.ok(icon(project, "Ellipsis"));
  assert.deepEqual(ofType(ofType(project, "CollapseChevron"), "View").props.style.transform, [{ rotate: "90deg" }]);
});

test("AC36: rows have distinct heights and typography, selected surface and aligned icon slots", () => {
  const setup = sidebar();
  const tree = setup.render();
  const project = ofType(tree, "ProjectRow");
  const workspace = ofType(project, "WorkspaceRow");
  const projectButton = byLabel(project, "Tools");
  const workspaceButton = byLabel(workspace, "Main");
  const describeName = (row) => flattenStyle(ofType(ofType(row, "HighlightedName"), "Text").props.style);
  const projectName = describeName(project);
  const workspaceName = describeName(workspace);
  assert.equal(ofType(project, "Pressable").props.style.height, 30);
  assert.equal(ofType(workspace, "Pressable").props.style.height, 28);
  assert.deepEqual([projectName.fontSize, projectName.fontWeight, projectName.color], [13.5, "600", colors.foreground]);
  assert.deepEqual([workspaceName.fontSize, workspaceName.fontWeight, workspaceName.color], [13, "400", colors.foregroundMuted]);
  assert.equal(workspaceName.opacity ?? 1, 1);

  const chevron = flattenStyle(projectButton.children[0].props.style);
  const projectIconStart = projectButton.props.style.paddingLeft + chevron.width + chevron.marginRight;
  const projectSlot = flattenStyle(ofType(ofType(projectButton, "RowTypeIcon"), "View").props.style);
  const workspaceSlot = flattenStyle(ofType(ofType(workspaceButton, "RowTypeIcon"), "View").props.style);
  assert.equal(workspaceButton.props.style.paddingLeft, projectIconStart + projectSlot.width);
  assert.deepEqual([projectSlot.marginRight, workspaceSlot.marginRight], [6, 6]);
  const guide = first(project, ({ props }) => props.style?.width === 1 && props.style.backgroundColor === colors.border);
  assert.equal(guide.props.style.left, projectIconStart + projectSlot.width / 2);

  const view = createRenderer();
  const { WorkspaceRow } = view.load("client/components/workspace-row.tsx");
  const row = setup.tree[0].groups[0].projects[0].workspaces[0];
  const selected = view.render(WorkspaceRow, {
    row: { ...row, isSelected: true }, colors, compact: false, menuOpen: false, onOpen() {}, onOpenMenu() {},
  });
  assert.equal(ofType(selected, "Pressable").props.style.backgroundColor, colors.surface2);
  assert.equal(describeName(selected).color, colors.foreground);
  assert.equal(byLabel(selected, "Main").props.accessibilityState.selected, true);
});

test("AC37: one full-width group header handles collapse and changes only its label on hover or press", () => {
  const view = createRenderer();
  const { GroupRow } = view.load("client/components/group-row.tsx");
  const row = testTree()[0].groups[0];
  let presses = 0;
  const render = (collapsed = false) => view.render(GroupRow, {
    row: { ...row, collapsed }, colors, onToggle: () => presses++,
  });
  const header = (tree) => ofType(tree, "Pressable");
  const label = (tree) => ofType(tree, "Text");
  const idle = render();
  const [title, count] = findAll(idle, ({ type }) => type === "Text");
  assert.equal(findAll(idle, ({ type }) => type === "Pressable").length, 1);
  assert.deepEqual([header(idle).props.style.width, header(idle).props.style.height], ["100%", 24]);
  assert.deepEqual([title.props.style.fontSize, title.props.style.fontWeight, textOf(title)], [11, "600", "활성"]);
  assert.equal(title.props.style.color, colors.foregroundMuted);
  assert.deepEqual([textOf(count), count.props.style.opacity], [String(row.count), 0.7]);
  assert.equal(icon(idle, "ChevronRight").props.size, 10);
  const line = first(idle, ({ props }) => props.style?.height === 1 && props.style.backgroundColor === colors.border);
  assert.equal(line.props.style.flex, 1);
  assert.equal(header(idle).props.accessibilityState.expanded, true);
  header(idle).props.onPress();
  assert.equal(presses, 1);
  assert.equal(header(render(true)).props.accessibilityState.expanded, false);

  header(idle).props.onHoverIn();
  const hovered = render();
  assert.equal(label(hovered).props.style.color, colors.foreground);
  header(hovered).props.onHoverOut();
  header(hovered).props.onPressIn();
  const pressed = render();
  assert.equal(label(pressed).props.style.color, colors.foreground);
  for (const state of [idle, hovered, pressed]) assert.equal(header(state).props.style.backgroundColor, undefined);
  header(pressed).props.onPressOut();
  assert.equal(label(render()).props.style.color, colors.foregroundMuted);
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
  assert.deepEqual(setup.collapses, [
    [host.collapseKey, true, host.id], [group.collapseKey, true, host.id], [project.collapseKey, true, host.id],
  ]);
  byLabel(tree, "새 워크스페이스").props.onPress();
  byLabel(tree, "Main").props.onPress();
  assert.deepEqual(setup.actions, [
    { actionId: "create-workspace", hostId: "host", id: "project" },
    { actionId: "open-workspace", hostId: "host", id: "workspace" },
  ]);
  byLabel(tree, "프로젝트 메뉴").props.onPress();
  menuItem(ofType(setup.render(), "RowMenu"), "접기").props.onPress();
  assert.deepEqual(setup.collapses.at(-1), [project.collapseKey, true, host.id]);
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
