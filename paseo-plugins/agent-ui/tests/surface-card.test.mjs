import assert from "node:assert/strict";
import test from "node:test";
import { cardHeaderTint, questionHeading, resultCardStatus } from "../client/card-header.ts";
import { paginate } from "../client/pagination.ts";
import { surfaceTree } from "../shared/surface-tree.ts";

test("uses accent for active questions and muted foreground for answered questions", () => {
  for (const component of ["ChoicePicker", "CheckBox", "VerdictList"]) {
    assert.equal(cardHeaderTint({ component, past: false }), "accent");
    assert.equal(cardHeaderTint({ component, past: true }), "foregroundMuted");
  }
});

test("uses danger for irreversible approvals until they are answered", () => {
  for (const reversible of [false, true]) {
    assert.equal(cardHeaderTint({ component: "ApprovalCard", past: false, reversible }), reversible ? "accent" : "statusDanger");
    assert.equal(cardHeaderTint({ component: "ApprovalCard", past: true, reversible }), "foregroundMuted");
  }
});

test("uses a surface token for neutral display cards and prioritizes result failures over warnings", () => {
  assert.equal(cardHeaderTint({ component: "Diagram" }), "surface2");
  const kinds = ["failure", "warning", "success", "info"];
  for (let mask = 1; mask < 2 ** kinds.length; mask++) {
    const items = kinds.filter((_, index) => mask & (1 << index)).map(kind => ({ kind }));
    const expected = mask & 1 ? { status: "실패 1건", tint: "statusDanger" } :
      mask & 2 ? { status: "경고 1건", tint: "statusWarning" } : { status: items.length + "건", tint: "surface2" };
    assert.deepEqual(resultCardStatus(items), expected);
  }
  assert.deepEqual(resultCardStatus([{ kind: "failure" }, { kind: "failure" }, { kind: "warning" }]),
    { status: "실패 2건", tint: "statusDanger" });
  assert.deepEqual(resultCardStatus([{ kind: "warning" }, { kind: "warning" }, { kind: "info" }]),
    { status: "경고 2건", tint: "statusWarning" });
});

test("detects an authored card ancestor across layouts, even when the same part appears outside it", () => {
  const root = surfaceTree({ data: {}, components: [
    { id: "root", component: "Column", children: ["checkbox", "card"] },
    { id: "checkbox", component: "CheckBox", label: "확인", value: false },
    { id: "card", component: "Card", child: "group" },
    { id: "group", component: "Row", children: ["checkbox", "nested"] },
    { id: "nested", component: "Card", child: "checkbox" },
  ] });
  const [outside, card] = root.children;
  const [inside, nested] = card.children[0].children;
  assert.equal(outside.insideCard, false);
  assert.equal(card.insideCard, false);
  assert.equal(inside.insideCard, true);
  assert.equal(nested.children[0].insideCard, true);
});

test("includes checkboxes in heading numbers while preserving the existing pagination", () => {
  const nodes = ["a", "b", "c"].map(id => ({ id, component: "ChoicePicker", label: id, options: [], value: [] }));
  const root = surfaceTree({ data: {}, components: [
    { id: "root", component: "Column", children: ["a", "check", "b", "c"] },
    { id: "check", component: "CheckBox", label: "확인", value: false }, ...nodes,
  ] });
  const { pages, questionCount, questionNumbers } = paginate(root);
  const number = questionNumbers.get(root.children[1].key);
  assert.equal(pages.length, 1);
  assert.deepEqual(root.children.map(node => questionNumbers.get(node.key)), [1, 2, 3, 4]);
  assert.equal(questionHeading(number, questionCount, "확인란"), "확인란 · 질문 2/4");
  assert.equal(questionHeading(1, 1, "확인란"), "확인란");
});
