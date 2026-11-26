import assert from "node:assert/strict";
import test from "node:test";
import { surfaceTree, walkTree } from "../shared/surface-tree.ts";
import { paginate } from "../client/pagination.ts";

const question = id => ({ id, component: "ChoicePicker", label: id, options: [], value: [] });

test("paginates only when more than three questions and keeps text and layout together", () => {
  for (const [count, expected] of [[0, [0]], [3, [3]], [4, [3, 1]], [7, [3, 3, 1]]]) {
    const questions = Array.from({ length: count }, (_, index) => question("q" + (index + 1)));
    const left = questions.slice(0, 3).map(part => part.id);
    const right = questions.slice(3).map(part => part.id);
    const makeText = id => ({ id, component: "Text", text: id });
    const root = surfaceTree({ data: {}, components: [
      { id: "root", component: "Card", child: "row" },
      { id: "row", component: "Row", children: ["lead", ...left, "bridge", ...right, "tail"] },
      makeText("lead"), makeText("bridge"), makeText("tail"), ...questions,
    ] });
    const { pages } = paginate(root);
    const ids = pages.map(page => [...walkTree(page)].map(node => node.part.id));
    assert.deepEqual(pages.map(page => [...walkTree(page)].filter(node => node.part.component === "ChoicePicker").length), expected);
    assert.ok(ids[0].includes("lead"));
    assert.ok(ids.at(-1).includes("tail"));
    assert.ok(ids[expected.length > 1 ? 1 : 0].includes("bridge"));
    for (const page of pages) {
      assert.equal(page.part.component, "Card");
      assert.equal(page.children[0].part.component, "Row");
    }
  }
});

test("preserves template item identities when projecting pages", () => {
  const root = surfaceTree({ data: { items: [0, 1, 2, 3, 4, 5, 6] }, components: [
    { id: "root", component: "Column", children: { componentId: "group", path: "/items" } },
    { id: "group", component: "Card", child: "question" }, question("question"),
  ] });
  const all = [...walkTree(root)].filter(node => node.part.id === "question").map(node => node.key);
  const { pages, pageByKey } = paginate(root);
  assert.deepEqual(pages.flatMap(page => [...walkTree(page)].filter(node => node.part.id === "question").map(node => node.key)), all);
  assert.deepEqual(all.map(key => pageByKey.get(key)), [0, 0, 0, 1, 1, 1, 2]);
});

test("projects a 20-item verdict list as one question on a single page", () => {
  const part = { id: "verdict", component: "VerdictList", question: "판정할까요?",
    options: [{ id: "keep", label: "반영" }],
    items: Array.from({ length: 20 }, (_, i) => ({ id: String(i), label: "항목 " + (i + 1) })),
  };
  const root = surfaceTree({ data: {}, components: [
    { id: "root", component: "Column", children: ["verdict", "a", "b", "c"] },
    part, ...["a", "b", "c"].map(question),
  ] });
  const { pages } = paginate(root);
  assert.deepEqual(pages.map(page => page.children.map(node => node.part.id)), [["verdict", "a", "b"], ["c"]]);
  assert.equal(pages[0].children[0].part.items.length, 20);
});

test("numbers questions across pages in tree order", () => {
  const verdict = { id: "verdict", component: "VerdictList", question: "판정할까요?",
    options: [{ id: "keep", label: "반영" }], items: [{ id: "0", label: "항목" }] };
  const root = surfaceTree({ data: {}, components: [
    { id: "root", component: "Column", children: ["a", "note", "verdict", "b", "c"] },
    { id: "note", component: "Text", text: "설명" }, verdict, ...["a", "b", "c"].map(question),
  ] });
  const { questionNumbers, questionCount } = paginate(root);
  const numberOf = id => questionNumbers.get([...walkTree(root)].find(node => node.part.id === id).key);
  assert.equal(questionCount, 4);
  assert.deepEqual(["a", "verdict", "b", "c", "note"].map(numberOf), [1, 2, 3, 4, undefined]);
});

test("puts a comparison table between the third and fourth questions on page two", () => {
  const table = { id: "table", component: "ComparisonTable", targets: ["대상"], rows: [{ criterion: "기준", cells: ["값"] }] };
  const root = surfaceTree({ data: {}, components: [
    { id: "root", component: "Column", children: ["a", "b", "c", "table", "d"] },
    ...["a", "b", "c", "d"].map(question), table,
  ] });
  assert.deepEqual(paginate(root).pages.map(page => page.children.map(node => node.part.id)), [["a", "b", "c"], ["table", "d"]]);
});
