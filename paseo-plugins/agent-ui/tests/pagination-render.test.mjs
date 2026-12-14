import assert from "node:assert/strict";
import test from "node:test";
import { createInteraction } from "../client/respond.ts";
import { action, clientRenderer } from "./fixtures/client-renderer.mjs";

test("navigates to the grouped validation error, collects answers across pages, and restores the complete answered tree", () => {
  const picker = id => ({ id, component: "ChoicePicker", label: id, options: [{ label: `select ${id}`, value: "yes" }], value: [] });
  const surface = { data: { required: [] }, components: [
    { id: "root", component: "Column", children: ["a", "b", "row", "g"] },
    { id: "row", component: "Row", children: ["c", "d", "e", "f"] },
    ...["a", "b", "c", "d", "e", "g"].map(picker),
    { ...picker("f"), value: { "@path": "/required" }, "@checks": [
      { condition: { "@call": "required", args: { value: { "@path": "/required" } } }, message: "select f first" },
    ] },
  ] };
  const app = clientRenderer("client/render.tsx");
  const interaction = createInteraction();
  const sent = [];
  const show = (answered = false, answerText, currentInteraction = interaction) => app.render(app.SurfaceView, {
    surface, surfaceId: "grouped", questionVersions: new Map(), colors: {}, interaction: currentInteraction,
    readiness: { available: true, busy: false, answered, pending: false }, lastHumanSeq: 1, epoch: "test", answerText,
    onAnswer: (kind, text) => sent.push({ kind, text }),
  });

  let nodes = show();
  assert.ok(nodes.includes("1/3 페이지"));
  assert.ok(nodes.includes("질문 1/7") && nodes.includes("질문 2/7"));
  assert.equal(action(nodes, "select c"), undefined);
  action(nodes, "select a").props.onPress();
  action(show(), "보내기").props.onPress();

  nodes = show();
  assert.equal(sent.length, 0);
  assert.ok(nodes.includes("2/3 페이지"));
  for (const id of ["c", "d", "e", "f"]) assert.ok(action(nodes, `select ${id}`));
  assert.ok(nodes.includes("질문 3/7") && nodes.includes("질문 6/7"));
  assert.ok(nodes.includes("select f first"));
  action(nodes, "select f").props.onPress();
  action(show(), "다음").props.onPress();

  nodes = show();
  assert.ok(nodes.includes("3/3 페이지") && nodes.includes("질문 7/7"));
  assert.equal(action(nodes, "select c"), undefined);
  action(nodes, "select g").props.onPress();
  action(show(), "보내기").props.onPress();
  assert.deepEqual(sent, [{ kind: "send", text: ["a → select a", "b → (미선택)", "c → (미선택)",
    "d → (미선택)", "e → (미선택)", "f → select f", "g → select g"].join("\n") }]);

  nodes = show(true, sent[0].text, createInteraction());
  assert.ok(nodes.includes("응답됨"));
  assert.ok(!nodes.some(node => typeof node === "string" && /\d\/\d 페이지/.test(node)));
  for (const id of ["a", "b", "c", "d", "e", "f", "g"]) {
    const option = action(nodes, `select ${id}`);
    assert.equal(option.props.accessibilityState.checked, ["a", "f", "g"].includes(id));
    assert.equal(option.props.disabled, true);
  }
});
