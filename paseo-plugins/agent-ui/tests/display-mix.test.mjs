import assert from "node:assert/strict";
import test from "node:test";
import { validatePreview } from "../shared/preview.ts";
import { clientRenderer, action } from "./fixtures/client-renderer.mjs";
import { displayParts, interactiveParts } from "./fixtures/express.mjs";

test("all four display parts allow each of the five interactive parts in Express", () => {
  for (const display of displayParts) for (const control of [
    ...interactiveParts,
    'ApprovalCard("승인?", "초안 작성", "문서", true)',
    'VerdictList("판정?", [{id: "yes", label: "반영"}], [{id: "draft", label: "초안"}])',
  ]) {
    const source = 'surface("mix")\nroot = Column([display, control])\ncaption = Text("확인")\ndisplay = ' + display + '\ncontrol = ' + control;
    const result = validatePreview(source);
    assert.equal(result.kind, "surface", JSON.stringify(result));
  }
});

test("StatTiles and ChoicePicker render together and send the collected answer", () => {
  const body = 'surface("mix")\nroot = Column([stats, choice])\nstats = StatTiles([{value: "7", label: "완료 건수"}])\nchoice = ChoicePicker("진행할까요?", [{label: "진행", value: "yes"}], [])';
  const app = clientRenderer("client/preview.tsx");
  const show = () => app.render(app.ExpressPreview, { body, colors: {} });
  let nodes = show();
  assert.ok(nodes.includes("완료 건수"));
  assert.equal(action(nodes, "보내기").props.disabled, true);
  action(nodes, "진행").props.onPress();
  nodes = show();
  assert.ok(nodes.includes("1/1 선택됨"));
  assert.equal(action(nodes, "보내기").props.disabled, false);
  action(nodes, "보내기").props.onPress();
  const result = show().find(node => node?.props?.testID === "agent-ui-preview-result");
  assert.match(result.props.children.props.children, /진행할까요\?.*진행/s);
});

test("Chart renders with an authored Button that sends its label", () => {
  const body = 'surface("mix")\nroot = Column([chart, button])\nchart = Chart("bar", "시간", [{label: "초", points: [{x: "전", y: 1}]}])\nbutton = Button(caption, Event("apply"))\ncaption = Text("확인")';
  const app = clientRenderer("client/preview.tsx");
  const show = () => app.render(app.ExpressPreview, { body, colors: {} });
  const nodes = show();
  assert.ok(nodes.includes("시간"));
  action(nodes, "확인").props.onPress();
  const result = show().find(node => node?.props?.testID === "agent-ui-preview-result");
  assert.match(result.props.children.props.children, /확인/);
});
