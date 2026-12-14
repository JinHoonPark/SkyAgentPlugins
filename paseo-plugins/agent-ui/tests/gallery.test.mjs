import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { galleryParts, instructionExamples } from "../shared/examples.ts";
import { expressCatalog } from "../shared/express-catalog.ts";
import { validatePreview } from "../shared/preview.ts";
import { clientRenderer, action, actions, label } from "./fixtures/client-renderer.mjs";

test("opens the one gallery screen from settings and a slash command, and cleans them up", () => {
  const app = clientRenderer("index.client.tsx", { useSettings: () => ({ status: "loading" }) });
  const registrations = [];
  const opened = [];
  const removed = [];
  const contributions = {};
  const register = kind => contribution => {
    registrations.push(kind);
    contributions[kind] = contribution;
    return () => removed.push(kind);
  };
  const cleanup = app.default({
    addScreen: register("screen"), addSettingsScreen: register("settings"),
    addSidebarHeaderItem: register("sidebar"), addSlashCommand: register("slash"),
    addTimelineTransformer: register("transformer"), addTimelineRenderer: register("renderer"),
    openScreen: request => opened.push(request),
  });
  assert.deepEqual(registrations, ["transformer", "renderer", "renderer", "transformer", "renderer", "screen", "slash", "settings"]);
  assert.ok(!registrations.includes("sidebar"), "사이드바 항목을 등록하지 않는다");
  const screenId = contributions.screen.id;

  const nodes = app.render(contributions.settings.Component);
  assert.equal(nodes.filter(node => node?.props?.actionLabel === "갤러리 열기").length, 1);
  action(nodes, "갤러리 열기").props.onPress();
  assert.deepEqual(opened, [{ screenId }]);

  const { slash } = contributions;
  assert.equal(slash.name, "agent-ui-gallery");
  assert.equal(slash.context, "workspace");
  const before = opened.length;
  slash.onSubmit({ args: "무시되는 인자", openScreen: request => opened.push(request) });
  assert.deepEqual(opened.slice(before), [{ screenId }]);

  cleanup();
  assert.deepEqual(removed.toSorted(), registrations.toSorted());
});

const tabNames = ["예시와 부품", "Playground", "내 템플릿"];
const selectedTab = nodes => nodes.filter(node => node?.props?.accessibilityRole === "tab" && node.props.accessibilityState.selected)
  .map(node => node.props.children.props.children);
const sourceShown = (nodes, body) => nodes.some(node => node?.props?.selectable && node.props.children === body);

const combinations = instructionExamples.map(({ title, description, body }) => ({ name: title, description, body }));
const galleryItems = [...combinations, ...galleryParts];

test("gallery shows one of three tabs at a time, starting with the combination examples above the parts", () => {
  const app = clientRenderer("client/gallery.tsx", { useSettings: () => ({ status: "loading" }) });
  const show = () => app.render(app.GalleryScreen);
  let nodes = show();
  assert.deepEqual(nodes.filter(node => node?.props?.accessibilityRole === "tab").map(node => node.props.children.props.children), tabNames);
  assert.deepEqual(selectedTab(nodes), ["예시와 부품"]);
  assert.ok(nodes.indexOf("조합 예시") < nodes.indexOf("기본 부품"));
  assert.ok(nodes.indexOf(combinations.at(-1).name) < nodes.indexOf("기본 부품"));
  assert.ok(nodes.indexOf("기본 부품") < nodes.indexOf("전용 부품"));
  assert.ok(nodes.indexOf("CheckBox") < nodes.indexOf("전용 부품"));
  assert.ok(nodes.indexOf("ApprovalCard") > nodes.indexOf("전용 부품"));
  assert.ok(!label(nodes, "Express 문장") && !label(nodes, "템플릿 이름"));
  assert.deepEqual(galleryItems.filter(item => nodes.includes(item.description)).map(item => item.name), [combinations[0].name]);

  action(nodes, "Playground").props.onPress();
  nodes = show();
  assert.deepEqual(selectedTab(nodes), ["Playground"]);
  assert.ok(label(nodes, "Express 문장") && !label(nodes, "템플릿 이름"));
  assert.ok(action(nodes, "템플릿으로 저장") && !nodes.includes("기본 부품") && !action(nodes, "삭제"));
  action(nodes, "템플릿으로 저장").props.onPress();
  nodes = show();
  assert.ok(label(nodes, "템플릿 이름") && label(nodes, "언제 쓰는지") && action(nodes, "저장"));
  assert.ok(nodes.includes("Express 문장을 입력하세요."));

  action(nodes, "내 템플릿").props.onPress();
  nodes = show();
  assert.deepEqual(selectedTab(nodes), ["내 템플릿"]);
  assert.ok(!label(nodes, "템플릿 이름") && !label(nodes, "Express 문장") && !nodes.includes("기본 부품"));
  assert.ok(!action(nodes, "템플릿으로 저장") && !action(nodes, "저장 접기"));
  assert.ok(nodes.includes("템플릿을 읽는 중입니다."));
});

test("each example keeps its source folded until requested and opens it in the Playground tab", () => {
  const app = clientRenderer("client/gallery.tsx", { useSettings: () => ({ status: "loading" }) });
  const show = () => app.render(app.GalleryScreen);
  for (const item of galleryItems) {
    action(show(), "예시와 부품").props.onPress();
    action(show(), item.name).props.onPress();
    let nodes = show();
    assert.deepEqual(galleryItems.filter(other => nodes.includes(other.description)).map(other => other.name), [item.name]);
    assert.equal(actions(nodes, "원문 보기").length, 1);
    assert.ok(!sourceShown(nodes, item.body));
    action(nodes, "원문 보기").props.onPress();
    nodes = show();
    assert.ok(sourceShown(nodes, item.body));
    assert.equal(actions(nodes, "원문 접기").length, 1);
    action(nodes, "원문 접기").props.onPress();
    nodes = show();
    assert.ok(!sourceShown(nodes, item.body));
    action(nodes, "Playground에서 열기").props.onPress();
    const opened = show();
    assert.deepEqual(selectedTab(opened), ["Playground"]);
    assert.equal(label(opened, "Express 문장").props.value, item.body);
    assert.equal(validatePreview(item.body).kind, "surface");
    assert.ok(!opened.some(node => node?.props?.accessibilityRole === "alert"));
    action(opened, "예시와 부품").props.onPress();
    assert.ok(show().includes(item.description));
  }
});

const resizeTo = (show, width) =>
  show().find(node => node?.props?.onLayout).props.onLayout({ nativeEvent: { layout: { width } } });

test("narrow screens stack the part list above the preview and the Playground input above its preview", () => {
  const app = clientRenderer("client/gallery.tsx", { useSettings: () => ({ status: "loading" }) });
  const show = () => app.render(app.GalleryScreen);
  const partList = () => show().find(node => node?.props?.testID === "agent-ui-part-list");
  const sideList = () => partList().type === "ScrollView" && partList().props.style.width === 216;
  const stripList = () => partList().type === "View" && partList().props.style.borderBottomWidth === 1;
  const workDirection = () => {
    action(show(), "Playground").props.onPress();
    const direction = show().find(node => node?.props?.testID === "agent-ui-playground-work").props.style.flexDirection;
    action(show(), "예시와 부품").props.onPress();
    return direction;
  };
  assert.ok(sideList() && !stripList());
  assert.equal(workDirection(), "row");
  resizeTo(show, 500);
  assert.ok(!sideList() && stripList());
  assert.ok(show().indexOf("전용 부품") < show().indexOf(combinations[0].description));
  assert.equal(workDirection(), "column");
  // 좁은 화면은 그룹을 고른 뒤 그 그룹의 항목만 가로로 넘긴다.
  const chips = () => show().filter(node => node?.type === "Pressable" && node.props.accessibilityRole === "button" &&
    galleryItems.some(item => item.name === node.props.children?.props?.children)).map(node => node.props.children.props.children);
  assert.deepEqual(chips(), combinations.map(item => item.name));
  action(show(), "전용 부품").props.onPress();
  assert.deepEqual(chips(), galleryParts.slice(8).map(item => item.name));
  action(show(), "ApprovalCard").props.onPress();
  assert.ok(show().includes(galleryParts.find(part => part.name === "ApprovalCard").description));
  resizeTo(show, 1000);
  assert.ok(sideList());
  action(show(), "Text").props.onPress();
  resizeTo(show, 500);
  assert.deepEqual(chips(), galleryParts.slice(0, 8).map(item => item.name));
  assert.equal(action(show(), "Text").props.accessibilityState.selected, true);
});

test("catalogue loading cannot replace the Playground body while an agent request is pending", async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const next = 'surface("agent")\nroot = Text("답변")';
  const app = clientRenderer("client/gallery.tsx", {
    useSettings: () => ({ status: "loading" }),
    useRpc: () => async () => "mock",
    usePaseo: () => ({ agents: { create: async () => ({ id: "mock", run: () => pending }) } }),
  });
  const show = () => app.render(app.GalleryScreen);
  const staleOpen = action(show(), "Playground에서 열기");
  action(show(), "Playground").props.onPress();
  const before = 'surface("before")\nroot = Text("지시 전")';
  label(show(), "Express 문장").props.onChangeText(before);
  label(show(), "에이전트 지시문").props.onChangeText("요청");
  const running = action(show(), "에이전트에게 지시").props.onPress();
  staleOpen.props.onPress();
  assert.equal(label(show(), "Express 문장").props.value, before, "요청 시작 직후의 이전 불러오기 핸들러도 막는다");
  action(show(), "예시와 부품").props.onPress();
  const open = action(show(), "Playground에서 열기");
  assert.equal(open.props.disabled, true);
  open.props.onPress();
  assert.deepEqual(selectedTab(show()), ["예시와 부품"]);
  action(show(), "Playground").props.onPress();
  assert.equal(label(show(), "Express 문장").props.value, before);
  assert.equal(label(show(), "Express 문장").props.editable, false);
  finish({ status: "idle", lastMessage: "```a2ui-express\n" + next + "\n```" });
  await running;
  assert.match(label(show(), "Express 문장").props.value, /답변/);
  action(show(), "예시와 부품").props.onPress();
  assert.equal(action(show(), "Playground에서 열기").props.disabled, false);
  action(show(), "Playground에서 열기").props.onPress();
  assert.equal(label(show(), "Express 문장").props.value, combinations[0].body);
});

test("previews keep their answer and selection across tab and width changes until the body changes", () => {
  const app = clientRenderer("client/gallery.tsx", { useSettings: () => ({ status: "loading" }) });
  const show = () => app.render(app.GalleryScreen);
  const answer = () => {
    action(show(), "먼저 시험").props.onPress();
    action(show(), "보내기").props.onPress();
  };
  const kept = () => {
    const nodes = show();
    return nodes.some(node => node?.props?.testID === "agent-ui-preview-result") && nodes.includes("1/1 선택됨");
  };
  const roundTrip = here => {
    action(show(), here === "예시와 부품" ? "Playground" : "예시와 부품").props.onPress();
    action(show(), here).props.onPress();
    assert.ok(kept(), here + " 탭 왕복");
    for (const width of [500, 1000]) {
      resizeTo(show, width);
      assert.ok(kept(), here + " 너비 " + width);
    }
  };
  const example = combinations[0];
  action(show(), example.name).props.onPress();
  answer();
  assert.ok(kept());
  roundTrip("예시와 부품");

  action(show(), "Playground").props.onPress();
  label(show(), "Express 문장").props.onChangeText(example.body);
  assert.ok(!kept());
  answer();
  assert.ok(kept());
  // 저장 양식을 열고 접어도 미리보기 트리는 다시 마운트되지 않는다.
  action(show(), "템플릿으로 저장").props.onPress();
  assert.ok(show().some(node => node?.props?.testID === "agent-ui-template-save") && kept(), "양식 열기");
  for (const width of [500, 1000]) {
    resizeTo(show, width);
    assert.ok(kept(), "양식 연 채 너비 " + width);
  }
  action(show(), "저장 접기").props.onPress();
  assert.ok(!show().some(node => node?.props?.testID === "agent-ui-template-save") && kept(), "양식 접기");
  roundTrip("Playground");
  label(show(), "Express 문장").props.onChangeText(example.body + " ");
  label(show(), "Express 문장").props.onChangeText(example.body);
  assert.ok(!show().some(node => node?.props?.testID === "agent-ui-preview-result") && !show().includes("1/1 선택됨"));
});

test("each part shows a property table from the Express catalog and combination examples show none", () => {
  const app = clientRenderer("client/gallery.tsx", { useSettings: () => ({ status: "loading" }) });
  const show = () => app.render(app.GalleryScreen);
  const tableRows = nodes => nodes.filter(node => node?.props?.testID === "agent-ui-property-row")
    .map(node => React.Children.toArray(node.props.children).map(cell => [cell.props.children].flat().join("")));
  for (const item of combinations) {
    action(show(), item.name).props.onPress();
    assert.ok(!show().includes("속성"), item.name);
    assert.deepEqual(tableRows(show()), [], item.name);
  }
  for (const part of galleryParts) {
    action(show(), part.name).props.onPress();
    const nodes = show();
    const { properties, required } = expressCatalog.components[part.name];
    const names = Object.keys(properties).filter(name => name !== "id" && name !== "weight");
    assert.deepEqual(tableRows(nodes).filter(([name]) => !/[.[]/.test(name)).map(([name, need]) => [name, need]),
      names.map(name => [name, required.includes(name) ? "필수" : "선택"]), part.name);
    assert.ok(tableRows(nodes).every(([, , value]) => value.length > 0), part.name);
    assert.ok(nodes.indexOf("Playground에서 열기") < nodes.indexOf("속성"), part.name);
  }
  const table = name => {
    action(show(), name).props.onPress();
    return Object.fromEntries(tableRows(show()).map(([property, need, value]) => [property, need + " " + value]));
  };
  const steps = table("Steps");
  assert.equal(steps["items[].status"], "필수 done · current · pending · failed");
  assert.equal(steps["items[].detail"], "선택 문자열 또는 함수 또는 $/경로");
  assert.ok(table("Column").children.includes("_template"));
  const chart = table("Chart");
  assert.equal(chart["series[].points[].x"], "필수 문자열");
  assert.equal(chart["series[].points[].y"], "필수 숫자");
  const card = table("Card");
  assert.equal(card.value, "선택 $/경로");
  assert.equal(card.option, "선택 문자열");
  assert.equal(card.label, "선택 문자열");
  assert.ok(card.checks.includes('?required("실패 문구")'));
  const picker = table("ChoicePicker");
  assert.equal(picker["options[].label"], "필수 문자열 또는 함수 또는 $/경로");
  assert.equal(picker["options[].value"], "필수 문자열");
  assert.equal(picker.value, "필수 목록(각 항목: 문자열) 또는 $/경로");
  assert.ok(picker.checks.includes('?required($/경로, "실패 문구")') && picker.checks.includes('?required("실패 문구")'));
  assert.equal(table("ComparisonTable").targets, "필수 목록(각 항목: 문자열 또는 함수 또는 $/경로)");
  const button = table("Button");
  assert.equal(button["action.event.name"], "필수 문자열");
  assert.ok(button.checks.includes('?required($/경로, "실패 문구")') && !button.checks.includes('?required("실패 문구")'));
});

test("both check forms the property table describes compile to a check on the bound path", () => {
  const preview = validatePreview(`surface("checks")
$/scope = []
root = Column(children=["picker", "confirm"])
picker = ChoicePicker(label="고르세요", options=[{label: "가", value: "a"}], value=$/scope, ?required("하나 고르세요."))
confirm = Button(child="caption", action={event: {name: "확인"}}, ?required($/scope, "먼저 고르세요."))
caption = Text("확인")`);
  assert.equal(preview.kind, "surface");
  const condition = { "@call": "required", args: { value: { "@path": "/scope" } } };
  assert.deepEqual(preview.surface.components.filter(part => part["@checks"]).map(part => [part.component, part["@checks"]]), [
    ["ChoicePicker", [{ condition, message: "하나 고르세요." }]],
    ["Button", [{ condition, message: "먼저 고르세요." }]],
  ]);
});
