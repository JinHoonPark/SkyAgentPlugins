import assert from "node:assert/strict";
import test from "node:test";
import { collectAnswers, buttonLabel } from "../client/answers.ts";
import { approvalValue, reconcileInputs, setApproval, setInput, setVerdict, verdictValues } from "../client/input-state.ts";
import { paginate } from "../client/pagination.ts";
import { surfaceTree, walkTree } from "../shared/surface-tree.ts";
import { composeAnswer } from "../shared/answer.ts";
import { agentUiCatalogId } from "../shared/a2ui.ts";
import { replayTimeline } from "../shared/timeline.ts";
import { components, create, data as updateData, entry, fenced } from "./fixtures/a2ui.mjs";

const assistant = (seq, ...messages) => entry(seq, "assistant_message", fenced(messages));

function extension(id, parts, data) {
  const message = create(id, parts, data);
  message.createSurface.catalogId = agentUiCatalogId;
  return message;
}

function view(entries, id) {
  const history = replayTimeline(entries, true);
  const surface = history.surfaces.get(id);
  assert.ok(surface);
  const root = surfaceTree(surface, history.questionVersions.get(id));
  assert.ok(root);
  return { history, surface, root };
}

test("composes all visible labels, partial answers, and optional button text in tree order", () => {
  const picker = (id, value) => ({ id, component: "ChoicePicker", label: id + " 질문?", value,
    variant: "multipleSelection", options: [{ label: "첫째", value: "a" }, { label: "둘째", value: "b" }] });
  const data = { button: "결정 확인" };
  const root = surfaceTree({ data, components: [
    { id: "root", component: "Column", children: ["q1", "q2", "check", "q3", "q4", "button"] },
    picker("q1", ["b", "a"]), picker("q2", []), picker("q3", []), picker("q4", ["b"]),
    { id: "check", component: "CheckBox", label: "확인?", value: false },
    { id: "button", component: "Button", child: "label", action: { event: { name: "ignored", userMessage: "무시됨" } } },
    { id: "label", component: "Text", text: { "@path": "/button" } },
  ] });
  const edits = new Map();
  const nodes = [...walkTree(root)];
  assert.deepEqual(collectAnswers(root, data, edits).rows[2], { label: "확인?", answers: [] });
  setInput(edits, nodes.find(node => node.part.id === "check"), false);
  const answer = collectAnswers(root, data, edits);
  assert.deepEqual([answer.selected, answer.total, answer.hasAnswer], [2, 4, true]);
  const expected = "q1 질문? → 첫째, 둘째\nq2 질문? → (미선택)\n확인? → 아니요\nq3 질문? → (미선택)\nq4 질문? → 둘째";
  for (const page of paginate(root).pages) {
    assert.ok(page);
    assert.equal(composeAnswer(collectAnswers(root, data, edits).rows), expected);
  }
  assert.equal(composeAnswer(answer.rows, buttonLabel(nodes.find(node => node.part.id === "button"), data)),
    expected + "\n버튼 → 결정 확인");
});

test("includes a single approval response and preserves its edit after rebuilding the tree", () => {
  const approval = { id: "approval", component: "ApprovalCard", question: "작업할까요?",
    operation: "갱신", target: "합성", reversible: true, count: 0, scale: "세 곳" };
  const surface = { data: {}, components: [
    { id: "root", component: "Column", children: ["a", "b", "c", "approval"] },
    ...["a", "b", "c"].map(id => ({ id, component: "ChoicePicker", label: id, value: [], options: [] })), approval,
  ] };
  const root = surfaceTree(surface);
  const node = root.children[3];
  const state = new Map();
  assert.match(composeAnswer(collectAnswers(root, surface.data, state).rows), /작업할까요\? → \(미선택\)/);
  setApproval(state, node, "approve");
  assert.match(composeAnswer(collectAnswers(root, surface.data, state).rows), /작업할까요\? → 승인/);
  setApproval(state, node, "hold");
  const next = surfaceTree({ ...surface, components: [...surface.components.slice(0, -1), { ...approval }] });
  reconcileInputs(next, state);
  const answer = collectAnswers(next, surface.data, state);
  assert.deepEqual([answer.total, answer.selected], [4, 1]);
  assert.match(composeAnswer(answer.rows), /작업할까요\? → 보류/);
  assert.equal(paginate(next).pages[1].children[0].part.id, "approval");
});

test("keeps one verdict per item, reports partial answers, and counts only fully answered lists", () => {
  const part = { id: "root", component: "VerdictList", question: "항목별로 어떻게 판정할까요?",
    options: [{ id: "keep", label: "반영" }, { id: "hold", label: "보류" }],
    items: Array.from({ length: 5 }, (_, i) => ({ id: "i" + i, label: "항목 " + (i + 1), description: "합성 설명" })),
  };
  const data = {};
  const state = new Map();
  const creation = assistant(1, extension("verdict", [part], data));
  const { root } = view([creation], "verdict");
  setVerdict(state, root, "i0", "hold");
  setVerdict(state, root, "i0", "keep");
  const partial = collectAnswers(root, data, state);
  assert.deepEqual([partial.total, partial.selected, partial.hasAnswer], [1, 0, true]);
  assert.equal(composeAnswer(partial.rows),
    ["항목별로 어떻게 판정할까요?", "항목 1 → 반영", ...[2, 3, 4, 5].map(i => "항목 " + i + " → (미선택)")].join("\n"));
  for (const { id } of part.items.slice(1)) setVerdict(state, root, id, "hold");
  const full = collectAnswers(root, data, state);
  assert.equal(full.selected, 1);
  const refreshed = view([creation], "verdict").root;
  reconcileInputs(refreshed, state);
  assert.equal(verdictValues(state, refreshed).get("i0").id, "keep");
  const reverse = assistant(2, components("verdict", [{ ...part, items: [...part.items].reverse() }]));
  const next = view([creation, reverse], "verdict").root;
  assert.equal(verdictValues(state, next).size, 0);
  assert.match(composeAnswer(collectAnswers(next, data, state).rows), /항목 5 → \(미선택\)[\s\S]*항목 1 → \(미선택\)/);
  reconcileInputs(next, state);
  assert.equal(verdictValues(state, root).get("i0"), undefined);
});

test("clears approval before rendering or composing an answer from updated execution data", () => {
  const card = { id: "root", component: "ApprovalCard", question: { "@path": "/question" },
    operation: { "@path": "/operation" }, target: { "@path": "/target" },
    reversible: { "@path": "/reversible" }, count: 0, scale: { "@path": "/scale" } };
  const original = { question: "초안을 열까요?", operation: "열기", target: "초안", reversible: true, scale: "한 곳" };
  const creation = assistant(1, extension("approval", [card], original));
  const { root } = view([creation], "approval");
  const unchanged = assistant(2, updateData("approval", "무관한 값", "/notice"));
  const preserved = new Map();
  setApproval(preserved, root, "approve");
  const same = view([creation, unchanged], "approval");
  assert.equal(same.history.answers[1].blocks[0].result.kind, "update");
  reconcileInputs(same.root, preserved);
  assert.equal(approvalValue(preserved, same.root)?.id, "approve");

  const replacement = { question: "다른 기록을 변경할까요?", operation: "변경", target: "다른 기록", reversible: false };
  const dataChanges = [replacement, { question: replacement.question }, { operation: replacement.operation },
    { target: replacement.target }, { reversible: false }, { scale: "세 곳" }];
  const componentChanges = [{ count: 2 }, { count: undefined }, { scale: undefined }];
  const cases = [
    ...dataChanges.map(change => [change, updateData("approval", { ...original, ...change }, "")]),
    ...componentChanges.map(change => [change, components("approval", [{ ...card, ...change }])]),
  ];
  for (const [changed, update] of cases) {
    const state = new Map();
    setApproval(state, root, "approve");
    const updated = view([creation, assistant(2, update)], "approval");
    assert.equal(updated.history.answers[1].blocks[0].result.kind, "update");
    assert.equal(approvalValue(state, updated.root), undefined, JSON.stringify(changed));
    const answer = collectAnswers(updated.root, updated.surface.data, state);
    assert.deepEqual([answer.total, answer.selected, answer.hasAnswer], [1, 0, false]);
    assert.equal(composeAnswer(answer.rows), (changed.question ?? original.question) + " → (미선택)");
    reconcileInputs(updated.root, state);
    assert.equal(approvalValue(state, root), undefined, "a later restoration cannot revive a discarded approval");
    setApproval(state, updated.root, "hold");
    assert.deepEqual(collectAnswers(updated.root, updated.surface.data, state).rows[0].answers, ["보류"]);
  }
});

test("clears prior verdicts when the question, an option, or an item changes under the same IDs", () => {
  const part = { id: "root", component: "VerdictList", question: { "@path": "/question" },
    options: [{ id: "pass", label: { "@path": "/option" } }],
    items: [{ id: "i0", label: { "@path": "/item" }, description: { "@path": "/description" } },
      { id: "i1", label: "항목 2" }] };
  const data = { question: "판정할까요?", option: "반영", item: "항목 1", description: "합성 설명" };
  const creation = assistant(1, extension("verdict", [part], data));
  const { root } = view([creation], "verdict");
  for (const [field, value] of Object.entries({ question: "지금 판정할까요?", option: "폐기",
    item: "다른 항목", description: "다른 설명" })) {
    const state = new Map();
    setVerdict(state, root, "i0", "pass");
    setVerdict(state, root, "i1", "pass");
    const { root: next, surface } = view([creation, assistant(2, updateData("verdict", value, "/" + field))], "verdict");
    const answer = collectAnswers(next, surface.data, state);
    assert.deepEqual([answer.total, answer.selected, answer.hasAnswer], [1, 0, false], field);
    assert.match(composeAnswer(answer.rows), /→ \(미선택\)\n항목 2 → \(미선택\)$/);
    reconcileInputs(next, state);
    assert.equal(verdictValues(state, root).get("i0"), undefined);
  }
});

test("clears changed choice and checkbox text while preserving answers to unchanged questions", () => {
  const data = { question: "어느 초안인가요?", option: "초안 A", confirm: "초안을 확인했나요?" };
  const parts = [
    { id: "root", component: "Column", children: ["choice", "check", "other"] },
    { id: "choice", component: "ChoicePicker", label: { "@path": "/question" }, value: [],
      options: [{ value: "a", label: { "@path": "/option" } }] },
    { id: "check", component: "CheckBox", label: { "@path": "/confirm" }, value: false },
    { id: "other", component: "ChoicePicker", label: "그대로인가요?", value: [],
      options: [{ value: "b", label: "예" }] },
  ];
  const creation = assistant(1, create("mixed", parts, data));
  const { root } = view([creation], "mixed");
  for (const [field, value] of Object.entries({ question: "어느 기록인가요?", option: "기록 B", confirm: "기록을 변경했나요?" })) {
    const state = new Map();
    setInput(state, root.children[0], ["a"]);
    setInput(state, root.children[1], true);
    setInput(state, root.children[2], ["b"]);
    const { root: next, surface } = view([creation, assistant(2, updateData("mixed", value, "/" + field))], "mixed");
    const expected = [field === "confirm" ? ["초안 A"] : [], field === "confirm" ? [] : ["예"], ["예"]];
    assert.deepEqual(collectAnswers(next, surface.data, state).rows.map(row => row.answers), expected);
    reconcileInputs(next, state);
    assert.deepEqual(collectAnswers(root, data, state).rows.map(row => row.answers), expected);
  }
});

test("does not restore an approval when unseen updates return the card to its previous data", () => {
  const card = { id: "root", component: "ApprovalCard", question: "초안을 열까요?",
    operation: "열기", target: { "@path": "/target" }, reversible: true };
  const creation = assistant(1, extension("approval", [card], { target: "초안" }));
  const { root } = view([creation], "approval");
  const change = updateData("approval", "다른 기록", "/target");
  const restore = updateData("approval", "초안", "/target");
  const runs = [
    [[assistant(2, change), assistant(3, restore)], ["create", "update", "update"]],
    [[entry(2, "assistant_message", fenced([change]) + fenced([restore]))], ["create", "update", "update"]],
    [[assistant(2, change, restore)], ["create", "update"]],
  ];
  for (const [updates, kinds] of runs) {
    const state = new Map();
    setApproval(state, root, "approve");
    const { history, surface, root: next } = view([creation, ...updates], "approval");
    assert.deepEqual(history.answers.flatMap(answer => answer.blocks.map(({ result }) => result.kind)), kinds);
    assert.equal(approvalValue(state, next), undefined);
    const answer = collectAnswers(next, surface.data, state);
    assert.equal(answer.hasAnswer, false);
    assert.equal(composeAnswer(answer.rows), "초안을 열까요? → (미선택)");
  }
  const state = new Map();
  setApproval(state, root, "approve");
  const invalid = assistant(2, change, updateData("approval", false, "/target"));
  const rejected = view([creation, invalid], "approval");
  assert.equal(rejected.history.answers[1].blocks[0].result.kind, "error");
  assert.equal(approvalValue(state, rejected.root)?.id, "approve");
});

test("discards both prior answers when a choice question changes from multiple to single selection", () => {
  const picker = { id: "root", component: "ChoicePicker", label: "어느 안을 고를까요?", value: [],
    variant: "multipleSelection", options: [{ value: "b", label: "안 B" }, { value: "a", label: "안 A" }] };
  const creation = assistant(1, create("choice", [picker]));
  const { root, surface: first } = view([creation], "choice");
  const state = new Map();
  setInput(state, root, ["b", "a"]);
  assert.equal(composeAnswer(collectAnswers(root, first.data, state).rows), "어느 안을 고를까요? → 안 B, 안 A");
  const change = assistant(2, components("choice", [{ ...picker, variant: "mutuallyExclusive" }]));
  const { history, surface, root: next } = view([creation, change], "choice");
  assert.equal(history.answers[1].blocks[0].result.kind, "update");
  const answer = collectAnswers(next, surface.data, state);
  assert.deepEqual([answer.total, answer.selected, answer.hasAnswer], [1, 0, false]);
  assert.equal(composeAnswer(answer.rows), "어느 안을 고를까요? → (미선택)");
  reconcileInputs(next, state);
  setInput(state, next, ["a"]);
  assert.equal(composeAnswer(collectAnswers(next, surface.data, state).rows), "어느 안을 고를까요? → 안 A");
  const { root: restored, surface: last } = view([creation, change, assistant(3, components("choice", [picker]))], "choice");
  assert.equal(composeAnswer(collectAnswers(restored, last.data, state).rows), "어느 안을 고를까요? → (미선택)");
});

test("distinguishes successive affected blocks within the same recorded answer", () => {
  const part = { id: "root", component: "ChoicePicker", label: "계속할까요?", value: [],
    options: [{ value: "yes", label: "예" }] };
  const creation = assistant(1, create("ordinal", [part]));
  const firstBlock = fenced([components("ordinal", [part])]);
  const unrelated = fenced([updateData("ordinal", "무관", "/notice")]);
  const samePart = fenced([components("ordinal", [part])]);
  const first = view([creation, entry(2, "assistant_message", firstBlock)], "ordinal");
  const state = new Map();
  setInput(state, first.root, ["yes"]);
  const longerAnswer = { ...entry(2, "assistant_message", firstBlock + unrelated), seqEnd: 3 };
  const unchanged = view([creation, longerAnswer], "ordinal");
  assert.equal(collectAnswers(unchanged.root, unchanged.surface.data, state).selected, 1);
  const next = view([creation, { ...entry(2, "assistant_message", firstBlock + unrelated + samePart), seqEnd: 4 }], "ordinal");
  assert.equal(collectAnswers(next.root, next.surface.data, state).hasAnswer, false);
});

test("keeps questions scoped to their bindings when an update is unrelated, identical, or shifts array rows", () => {
  const question = { id: "choice", component: "ChoicePicker",
    label: { "@call": "formatString", args: { value: { "@path": "template" } } },
    value: { "@path": "selection" }, options: [{ value: "a", label: "예" }] };
  const row = { template: "초안 ${name}을 고를까요?", name: "A", note: "", selection: [] };
  const creation = assistant(1, create("scoped", [
    { id: "root", component: "Column", children: { path: "/rows", componentId: "choice" } }, question,
  ], { rows: [row, { ...row, name: "B" }, { ...row, name: "C" }] }));
  const { root } = view([creation], "scoped");
  const state = new Map();
  for (const node of root.children) setInput(state, node, ["a"]);
  const note = assistant(2, updateData("scoped", "무관", "/rows/1/note"));
  const unchanged = view([creation, note], "scoped");
  assert.equal(collectAnswers(unchanged.root, unchanged.surface.data, state).selected, 3);
  const sameName = assistant(3, updateData("scoped", "B", "/rows/1/name"));
  const affected = view([creation, note, sameName], "scoped");
  assert.deepEqual(collectAnswers(affected.root, affected.surface.data, state).rows.map(row => row.answers),
    [["예"], [], ["예"]]);
  const sameSelection = assistant(4, updateData("scoped", [], "/rows/0/selection"));
  const boundValue = view([creation, note, sameSelection], "scoped");
  assert.deepEqual(collectAnswers(boundValue.root, boundValue.surface.data, state).rows.map(row => row.answers),
    [[], ["예"], ["예"]]);
  const removal = assistant(5, updateData("scoped", null, "/rows/1"));
  const shifted = view([creation, note, removal], "scoped");
  assert.deepEqual(collectAnswers(shifted.root, shifted.surface.data, state).rows.map(row => row.answers), [["예"], []]);
});
