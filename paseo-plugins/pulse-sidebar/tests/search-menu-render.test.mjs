import assert from "node:assert/strict";
import test from "node:test";
import { getWorkspaceMenu } from "../shared/model/menus.ts";
import { colors, createRenderer, findAll, flattenStyle, keyEvent, textOf } from "./render-stubs.mjs";

const first = (tree, predicate) => findAll(tree, predicate)[0];

test("AC23: renders only the original match with accent background and the row font size", () => {
  const view = createRenderer();
  const { HighlightedName } = view.load("client/components/highlighted-name.tsx");
  for (const fontSize of [13.5, 13]) {
    const tree = view.render(HighlightedName, {
      name: "😀/MaIn/tools", match: { start: 3, length: 4 }, colors, color: colors.foreground, fontSize,
    });
    const highlighted = findAll(tree, ({ props }) => flattenStyle(props.style).backgroundColor === colors.accent);
    assert.deepEqual(highlighted.map(textOf), ["MaIn"]);
    assert.equal(flattenStyle(highlighted[0].props.style).fontSize, fontSize);
    assert.equal(textOf(tree), "😀/MaIn/tools");
  }
});

test("AC23: displays the query in the no-match message", () => {
  const view = createRenderer();
  const { EmptySearch } = view.load("client/components/empty-search.tsx");
  assert.equal(textOf(view.render(EmptySearch, { query: "MAIN", colors })),
    "'MAIN'와 일치하는 프로젝트·워크스페이스가 없습니다");
  assert.equal(textOf(view.render(EmptySearch, { query: "", colors })), "");
});

test("search input exposes focus and change, and clears with the X button or Escape", () => {
  const view = createRenderer();
  const { SearchInput } = view.load("client/components/search-input.tsx");
  const changes = [];
  const inputRef = { current: null };
  const props = { value: "main", colors, inputRef, onChange: (value) => changes.push(value) };
  const tree = view.render(SearchInput, props);
  const input = first(tree, ({ type }) => type === "TextInput");
  assert.equal(input.props.placeholder, "프로젝트·워크스페이스 검색");
  assert.ok(first(tree, ({ type, props }) => type === "Icon" && props.name === "Search"));
  inputRef.current.focus();
  assert.deepEqual(view.focus, ["TextInput"]);
  input.props.onChangeText("release");
  const slash = keyEvent("/");
  input.props.onKeyPress(slash);
  assert.equal(slash.propagationStopped, true);
  assert.equal(slash.defaultPrevented, undefined);
  input.props.onKeyPress(keyEvent("Escape"));
  const clear = first(tree, ({ props }) => props.accessibilityLabel === "검색어 지우기");
  assert.ok(first(clear, ({ type, props }) => type === "Icon" && props.name === "X"));
  clear.props.onPress();
  assert.deepEqual(changes, ["release", "", ""]);
  assert.equal(first(view.render(SearchInput, { ...props, value: "" }),
    ({ props }) => props.accessibilityLabel === "검색어 지우기"), undefined);
});

test("row menu uses the model, sends action IDs, and closes on outside press or Escape", () => {
  const view = createRenderer();
  const { RowMenu } = view.load("client/components/row-menu.tsx");
  const actions = [];
  let closes = 0;
  const tree = view.render(RowMenu, {
    title: "Main", items: getWorkspaceMenu(false), colors,
    onSelect: (action) => actions.push(action), onClose: () => closes++,
  });
  assert.ok(first(tree, ({ type, children }) => type === "Text" && children[0] === "Main"));
  assert.ok(first(tree, ({ type, props }) => type === "View" && flattenStyle(props.style).height === 1));
  const buttons = findAll(tree, ({ props }) => props.accessibilityRole === "menuitem");
  assert.deepEqual(buttons.map(textOf), ["열기", "새 에이전트", "이름 변경", "보관"]);
  assert.equal(buttons[1].props.disabled, true);
  assert.equal(buttons[1].props.onPress, undefined);
  assert.equal(first(buttons[3], ({ type }) => type === "Text").props.style.color, colors.statusDanger);
  buttons[3].props.onPress();
  assert.deepEqual(actions, ["archive-workspace"]);
  first(tree, ({ props }) => props.accessibilityLabel === "메뉴 닫기").props.onPress();
  first(tree, ({ props }) => props.onKeyDown).props.onKeyDown(keyEvent("Escape"));
  assert.equal(closes, 2);
});

test("inline rename sends the submitted draft and cancels Escape without saving", () => {
  const view = createRenderer();
  const { InlineRename } = view.load("client/components/inline-rename.tsx");
  const saved = [];
  let cancels = 0;
  const props = { initialName: "Main", onConfirm: (title) => saved.push(title), onCancel: () => cancels++, colors };
  const input = () => first(view.render(InlineRename, props), ({ type }) => type === "TextInput");
  assert.equal(input().props.value, "Main");
  input().props.onChangeText("New name");
  assert.equal(input().props.value, "New name");
  input().props.onKeyPress(keyEvent("Escape"));
  assert.equal(cancels, 1);
  assert.deepEqual(saved, []);
  view.unmount();
  assert.equal(input().props.value, "Main");
  input().props.onSubmitEditing({ nativeEvent: { text: "Confirmed name" } });
  assert.deepEqual(saved, ["Confirmed name"]);
});
