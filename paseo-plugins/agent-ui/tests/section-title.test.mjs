import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { galleryParts, instructionExamples } from "../shared/examples.ts";
import { clientRenderer, action } from "./fixtures/client-renderer.mjs";

const tabNames = ["예시와 부품", "Playground", "내 템플릿"];
const titleColor = "#8fb4ff";
const dividerColor = "#3a3d4b";
const childrenOf = node => React.Children.toArray(node?.props?.children);
const parentOf = (nodes, child) => nodes.find(node => childrenOf(node).some(item => item?.props === child.props));
const headers = (nodes, title) => nodes.filter(node => node?.type === "Text" && node.props.accessibilityRole === "header" &&
  childrenOf(node).join("") === title);

/** 섹션 이름 글자 → 이름 줄 → 섹션 묶음. 이름은 카드 바깥 바로 위에 있어야 한다. */
function sectionOf(nodes, title) {
  const [header] = headers(nodes, title);
  assert.ok(header, title + " 섹션 이름");
  const row = parentOf(nodes, header);
  const section = parentOf(nodes, row);
  assert.equal(childrenOf(section)[0].props, row.props, title + ": 이름 줄이 섹션의 첫 줄");
  return { header, section, below: nodes.slice(nodes.indexOf(section) + 1) };
}

const boxStyle = node => node?.props?.style?.borderWidth ? node : undefined;

test("tab bar is a 52px bar with icons, a filled selected tab and a 3px underline", () => {
  const app = clientRenderer("client/gallery.tsx", { useSettings: () => ({ status: "loading" }) });
  const nodes = app.render(app.GalleryScreen);
  const bar = nodes.find(node => node?.props?.accessibilityRole === "tablist");
  assert.equal(bar.props.style.height, 52);
  assert.equal(bar.props.style.borderBottomWidth, 1);
  const tabs = nodes.filter(node => node?.props?.accessibilityRole === "tab" && node.props.style.borderBottomWidth === 3);
  assert.equal(tabs.length, 3);
  assert.deepEqual(tabs.map(tab => tab.props.accessibilityState.selected), [true, false, false]);
  assert.notEqual(tabs[0].props.style.borderColor, "transparent");
  assert.equal(tabs[1].props.style.borderColor, "transparent");
  assert.ok(tabs[0].props.style.backgroundColor !== "transparent" && tabs[1].props.style.backgroundColor === "transparent");
  const icons = nodes.filter(node => node?.type === "Icon" && node.props.size === 17).map(node => node.props.name);
  assert.deepEqual(icons, ["LayoutGrid", "Code", "Bookmark"]);
  assert.ok(nodes.some(node => node?.type === "Text" && node.props.style?.fontSize === 15 && childrenOf(node).join("") === "Playground"));
});

test("detail head shows a 32px title, the description and a divider before the first section", () => {
  const app = clientRenderer("client/gallery.tsx", { useSettings: () => ({ status: "loading" }) });
  for (const item of [...instructionExamples.map(example => ({ name: example.title, description: example.description })), ...galleryParts]) {
    action(app.render(app.GalleryScreen), item.name).props.onPress();
    const nodes = app.render(app.GalleryScreen);
    const head = nodes.find(node => node?.props?.testID === "agent-ui-detail-head");
    assert.equal(head.props.style.borderBottomWidth, 1);
    assert.equal(head.props.style.borderColor, dividerColor);
    const [title, description] = childrenOf(head);
    assert.equal(title.props.style.fontSize, 32);
    assert.equal(title.props.style.fontWeight, "800");
    assert.equal(childrenOf(title).join(""), item.name);
    assert.equal(childrenOf(description).join(""), item.description);
    assert.ok(nodes.indexOf(head) < nodes.indexOf(headers(nodes, "미리보기")[0]), item.name);
  }
});

test("section names sit outside the card in the accent color and the preview is one box", () => {
  const app = clientRenderer("client/gallery.tsx", { useSettings: () => ({ status: "loading" }) });
  action(app.render(app.GalleryScreen), "Row").props.onPress();
  const nodes = app.render(app.GalleryScreen);
  for (const title of ["미리보기", "Express 원문", "속성"]) {
    const { header, section } = sectionOf(nodes, title);
    assert.equal(header.props.style.color, titleColor, title);
    assert.equal(header.props.style.fontSize, 20, title);
    assert.equal(header.props.style.fontWeight, "700", title);
    assert.ok(!boxStyle(section), title + ": 섹션 묶음 자체는 카드가 아니다");
    assert.equal(section.props.style.gap, 10, title);
  }
  // 미리보기: 섹션 묶음과 무대 사이에 테두리 상자가 없고, 무대 밖에 다른 상자도 없다.
  const { below } = sectionOf(nodes, "미리보기");
  const stage = below.find(node => node?.props?.testID === "agent-ui-preview-stage");
  const boxes = below.slice(0, below.indexOf(stage) + 1).filter(boxStyle);
  assert.deepEqual(boxes, [stage]);
});

test("folded source is a single dim line in one card beside the buttons, and opening shows the full text", () => {
  const app = clientRenderer("client/gallery.tsx", { useSettings: () => ({ status: "loading" }) });
  const body = instructionExamples[0].body;
  const card = nodes => nodes.find(node => node?.props?.testID === "agent-ui-source-card");
  const head = nodes => nodes.find(node => node?.props?.testID === "agent-ui-source-head");
  let nodes = app.render(app.GalleryScreen);
  assert.equal(head(nodes).props.numberOfLines, 1);
  assert.equal(childrenOf(head(nodes)).join(""), body.trim().replace(/\s*\n\s*/g, "  "));
  assert.ok(!head(nodes).props.selectable);
  const inside = nodes.slice(nodes.indexOf(card(nodes)));
  assert.ok(inside.indexOf(head(nodes)) > 0 && inside.indexOf(action(nodes, "원문 보기")) > inside.indexOf(head(nodes)));
  assert.ok(inside.indexOf(action(nodes, "Playground에서 열기")) > inside.indexOf(action(nodes, "원문 보기")));
  // 원문 카드 안쪽에는 테두리 상자가 더 없다(카드 하나, 그 안은 한 줄과 버튼).
  assert.deepEqual(inside.slice(0, inside.indexOf(action(nodes, "Playground에서 열기"))).filter(boxStyle), [card(nodes)]);
  action(nodes, "원문 보기").props.onPress();
  nodes = app.render(app.GalleryScreen);
  assert.equal(head(nodes), undefined);
  assert.ok(nodes.some(node => node?.props?.selectable && node.props.children === body));
});

test("Playground and template tabs use the same section name look", () => {
  const app = clientRenderer("client/gallery.tsx", { useSettings: () => ({ status: "loading" }) });
  action(app.render(app.GalleryScreen), "Playground").props.onPress();
  const nodes = app.render(app.GalleryScreen);
  for (const title of ["Express 원문", "미리보기", "에이전트에게 지시"]) {
    const { header, section } = sectionOf(nodes, title);
    assert.equal(header.props.style.color, titleColor, title);
    assert.equal(header.props.style.fontSize, 20, title);
    assert.ok(!boxStyle(section), title);
  }
  const { below } = sectionOf(nodes, "에이전트에게 지시");
  assert.equal(below.find(boxStyle).props.style.borderRadius, 12, "지시 입력은 이름 아래 카드 안에 있다");
});

test("narrow widths shrink the tabs to share the bar so all three stay reachable", () => {
  const app = clientRenderer("client/gallery.tsx", { useSettings: () => ({ status: "loading" }) });
  const show = () => app.render(app.GalleryScreen);
  const tabs = nodes => nodes.filter(node => node?.props?.accessibilityRole === "tab" && node.props.style.borderBottomWidth === 3);
  const wide = tabs(show());
  assert.ok(wide.every(tab => tab.props.style.flex === undefined && tab.props.style.paddingHorizontal === 18));
  show().find(node => node?.props?.onLayout).props.onLayout({ nativeEvent: { layout: { width: 360 } } });
  const nodes = show();
  const narrow = tabs(nodes);
  assert.equal(narrow.length, 3);
  assert.ok(narrow.every(tab => tab.props.style.flex === 1 && tab.props.style.minWidth === 0 && tab.props.style.paddingHorizontal === 4));
  const bar = nodes.find(node => node?.props?.accessibilityRole === "tablist");
  assert.equal(bar.props.style.height, 52);
  assert.equal(bar.props.style.paddingHorizontal, 4);
  assert.equal(bar.props.style.gap, 0);
  // 필요 너비 추정(라벨 약 88·90·73px): 360px 막대에서 탭 하나가 받는 폭 안에 아이콘과 가장 긴 라벨이 들어간다.
  const share = (360 - 2 * bar.props.style.paddingHorizontal) / 3;
  assert.ok(share >= 2 * 4 + 15 + 6 + 90 * 14 / 15, "탭당 " + share + "px");
  const labels = nodes.filter(node => node?.type === "Text" && node.props.numberOfLines === 1 && tabNames.includes(childrenOf(node).join("")));
  assert.equal(labels.length, 3);
  assert.ok(labels.every(text => text.props.style.fontSize === 14 && text.props.style.flexShrink === 1));
  assert.deepEqual(nodes.filter(node => node?.type === "Icon" && node.props.size === 15 && ["LayoutGrid", "Code", "Bookmark"].includes(node.props.name)).length, 3);
  action(nodes, "내 템플릿").props.onPress();
  assert.equal(tabs(show()).find(tab => tab.props.accessibilityState.selected) !== undefined, true);
  assert.equal(tabs(show())[2].props.accessibilityState.selected, true);
});
