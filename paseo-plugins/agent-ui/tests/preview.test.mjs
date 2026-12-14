import assert from "node:assert/strict";
import test from "node:test";
import { componentNames } from "../shared/a2ui.ts";
import { galleryExamples, galleryParts } from "../shared/examples.ts";
import { validatePreview } from "../shared/preview.ts";
import { clientRenderer, action, label } from "./fixtures/client-renderer.mjs";

test("every gallery example creates a surface and each part's own example centers on that part", () => {
  const checked = new Map(galleryExamples.map(example => {
    const preview = validatePreview(example.body);
    assert.equal(preview.kind, "surface", JSON.stringify(preview));
    return [example, preview.surface.components.map(part => part.component)];
  }));
  assert.deepEqual(new Set([...checked.values()].flat()), new Set(componentNames));
  assert.deepEqual(galleryParts.map(part => part.name), componentNames);
  const layout = new Set(["Column", "Row", "Card", "Text"]);
  for (const part of galleryParts) {
    assert.ok(part.description, part.name);
    const names = checked.get(part);
    assert.ok(names.includes(part.name), part.name);
    assert.deepEqual(names.filter(name => name !== part.name && !layout.has(name)), [], part.name);
  }
});

test("shared surface composes answers locally for both actions and permits repeated input", () => {
  const app = clientRenderer("client/preview.tsx");
  const show = () => app.render(app.ExpressPreview, { body: galleryExamples[0].body, colors: {} });
  let nodes = show();
  action(nodes, "먼저 시험").props.onPress();
  nodes = show();
  assert.ok(nodes.includes("1/1 선택됨"));
  action(nodes, "보내기").props.onPress();
  nodes = show();
  assert.ok(nodes.some(node => node?.props?.testID === "agent-ui-preview-result"));
  const first = nodes.find(node => typeof node === "string" && node.includes("먼저 시험") && node.includes("어느 방식"));
  assert.ok(first);
  assert.equal(action(nodes, "보내기").props.disabled, false);
  assert.ok(!nodes.includes("응답됨"));
  action(nodes, "입력창에 담기").props.onPress();
  assert.ok(show().includes(first));
  action(show(), "기타").props.onPress();
  label(show(), "어느 방식으로 진행할까요? 기타 답변").props.onChangeText("직접 답변");
  action(show(), "입력창에 담기").props.onPress();
  assert.ok(show().some(node => typeof node === "string" && node.includes("직접 답변")));
  assert.deepEqual(Object.values(app.calls), [0, 0, 0, 0, 0]);
});

test("preview shows each button's answer in its own box, without trial banners, and never sends", () => {
  const app = clientRenderer("client/preview.tsx");
  const show = () => app.render(app.ExpressPreview, { body: galleryExamples[0].body, colors: {} });
  const result = nodes => nodes.find(node => node?.props?.testID === "agent-ui-preview-result");
  const boxText = nodes => result(nodes).props.children.props.children;
  let nodes = show();
  assert.ok(nodes.some(node => node?.props?.testID === "agent-ui-preview-stage"));
  assert.ok(!nodes.some(node => typeof node === "string" && (node.includes("시험용") || node.includes("보내지 않습니다"))));
  assert.equal(result(nodes), undefined);

  action(nodes, "먼저 시험").props.onPress();
  action(show(), "보내기").props.onPress();
  nodes = show();
  const sent = boxText(nodes);
  assert.ok(sent.includes("먼저 시험") && sent.includes("어느 방식"));
  assert.ok(nodes.indexOf(action(nodes, "보내기")) < nodes.indexOf(result(nodes)), "결과 상자는 버튼 아래에 따로 놓인다");
  assert.ok(!nodes.includes("보내면 에이전트가 받을 문장") && !nodes.includes("입력창에 담길 문장"));

  action(nodes, "입력창에 담기").props.onPress();
  assert.equal(boxText(show()), sent);
  assert.deepEqual(Object.values(app.calls), [0, 0, 0, 0, 0]);
});

test("empty and invalid previews show one muted line or the real errors", () => {
  const app = clientRenderer("client/preview.tsx");
  const show = body => app.render(app.ExpressPreview, { body, colors: {} });
  let nodes = show("");
  assert.ok(nodes.some(node => node?.props?.testID === "agent-ui-preview-empty"));
  assert.ok(nodes.includes("Express 문장을 입력하세요."));
  nodes = show('surface("p1")\nroot = Text(');
  assert.ok(nodes.some(node => node?.props?.testID === "agent-ui-preview-errors"));
  assert.ok(nodes.some(node => typeof node === "string" && /^검증 오류 \d+건$/.test(node)));
});

test("preview keeps pagination available, resets inputs on body changes, and renders inert digest links", () => {
  const app = clientRenderer("client/preview.tsx");
  const parts = Array.from({ length: 5 }, (_, index) => "q" + index);
  const body = ['surface("pages")', "root = Column(children=" + JSON.stringify(parts) + ")",
    ...parts.map(part => part + ' = ChoicePicker(label="' + part + '?", options=[{label: "가", value: "a"}], value=[])')].join("\n");
  const show = source => app.render(app.ExpressPreview, { body: source, colors: {} });
  let nodes = show(body);
  assert.ok(nodes.includes("1/2 페이지"));
  action(nodes, "가").props.onPress();
  action(show(body), "다음").props.onPress();
  nodes = show(body);
  assert.ok(nodes.includes("2/2 페이지"));
  assert.ok(nodes.includes("1/5 선택됨"));
  nodes = show(galleryExamples[7].body);
  assert.ok(nodes.includes("원문"));
  assert.ok(!nodes.some(node => node?.props?.accessibilityRole === "link"));
  assert.deepEqual(Object.values(app.calls), [0, 0, 0, 0, 0]);
  assert.ok(show(body).includes("0/5 선택됨"));
});
