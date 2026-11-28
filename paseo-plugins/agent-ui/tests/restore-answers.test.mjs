import assert from "node:assert/strict";
import test from "node:test";
import { buttonLabel, collectAnswers, restoreAnswers } from "../client/answers.ts";
import { appendToComposer } from "../client/composer.ts";
import { displayInputValue, inputValue, setApproval, setInput, setVerdict } from "../client/input-state.ts";
import { composeAnswer } from "../shared/answer.ts";
import { surfaceTree } from "../shared/surface-tree.ts";
import { answerState } from "../shared/answer-state.ts";
import { replayTimeline } from "../shared/timeline.ts";
import { create, entry, fenced } from "./fixtures/a2ui.mjs";
import { expressFence, expressQuestion } from "./fixtures/express.mjs";

const examples = ["1. 질문 카드로 감싸기", "2. 항목을 행으로 바꾸기", "3. 선택지를 붙은 버튼 묶음으로", "4. 판정 여부 표시", "5. 하단 카운터 문구 정리"];
const picker = (id, label, labels, variant = "multipleSelection", value = []) => ({
  id, component: "ChoicePicker", label, variant, value, options: labels.map((text, index) => ({ label: text, value: String(index) })),
});
const check = (id, value) => ({ id, component: "CheckBox", label: id, value });

test("restores the sent choice after an Express creation or a JSON-to-Express update", () => {
  const id = "mixed";
  const jsonCreate = fenced([create(id, [picker("root", "고를까요?", ["안"], "mutuallyExclusive")])]);
  const expressUpdate = expressFence('surface("mixed", update=true)\n$/note = "변경"', "ui");
  for (const [source, value] of [[expressFence(expressQuestion(id)), "one"], [jsonCreate + expressUpdate, "0"]]) {
    const message = "고를까요? → 안";
    const history = replayTimeline([entry(1, "assistant_message", source), entry(2, "user_message", message)], true);
    const status = answerState(history, id, history.creationKeys.get(id));
    assert.equal(status.answered, true);
    assert.equal(status.answerText, message);
    const surface = history.surfaces.get(id);
    const root = surfaceTree(surface, history.questionVersions.get(id));
    const restored = restoreAnswers(root, surface.data, new Map(), status.answerText);
    assert.deepEqual(inputValue(root, surface.data, restored).value, [value]);
  }
});

test("restores the four choices from the reported answer after rebuilding the tree", () => {
  const data = {};
  const part = picker("root", "판정 목록에 어떤 개선을 적용할까요?", examples);
  const root = surfaceTree({ data, components: [part] });
  const chosen = new Map();
  setInput(chosen, root, ["3", "0", "2", "1"]);
  const text = "판정 목록에 어떤 개선을 적용할까요? → 1. 질문 카드로 감싸기, 2. 항목을 행으로 바꾸기, 3. 선택지를 붙은 버튼 묶음으로, 4. 판정 여부 표시";
  assert.equal(composeAnswer(collectAnswers(root, data, chosen).rows), text);

  const rebuilt = surfaceTree({ data, components: [part] });
  const restored = restoreAnswers(rebuilt, data, new Map(), text);
  assert.deepEqual(inputValue(rebuilt, data, restored).value, ["0", "1", "2", "3"]);
  assert.equal(composeAnswer(collectAnswers(rebuilt, data, restored).rows), text);
});

test("round-trips all supported inputs, partial verdicts and the button suffix", async () => {
  const data = { item: "행 → 제목", option: "반영, 확인" };
  const surface = { data, components: [
    { id: "root", component: "Column", children: ["choice", "off", "on", "approval", "verdict", "button"] },
    picker("choice", "방법 → 선택", ["하나, 둘", "셋"], "mutuallyExclusive"),
    check("off", true), check("on", false),
    { id: "approval", component: "ApprovalCard", question: "작업할까요?", operation: "갱신", target: "초안", reversible: true },
    { id: "verdict", component: "VerdictList", question: "판정할까요?", options: [{ id: "keep", label: { "@path": "/option" } }],
      items: [{ id: "first", label: { "@path": "/item" } }, { id: "second", label: "보류할 행" }] },
    { id: "button", component: "Button", child: "buttonText", action: { event: { name: "send" } } },
    { id: "buttonText", component: "Text", text: "완료" },
  ] };
  const root = surfaceTree(surface);
  const [choice, off, on, approval, verdict, button] = root.children;
  const edits = new Map();
  setInput(edits, choice, ["0"]);
  setInput(edits, off, false);
  setInput(edits, on, true);
  setApproval(edits, approval, "hold");
  setVerdict(edits, verdict, "first", "keep");

  const rows = collectAnswers(root, data, edits).rows;
  for (const text of [composeAnswer(rows), composeAnswer(rows, buttonLabel(button, data))]) {
    assert.deepEqual(restoreAnswers(surfaceTree(surface), data, new Map(), text), edits);
  }

  let text;
  await appendToComposer([{ context: "agent", prompt: "기존 초안", setPrompt: value => { text = value; }, focus() {} }], composeAnswer(rows));
  assert.deepEqual(restoreAnswers(surfaceTree(surface), data, new Map(), text), edits);
});

test("keeps an answer row that happens to match the button suffix in a draft", () => {
  const root = surfaceTree({ data: {}, components: [
    { id: "root", component: "Column", children: ["choice", "button"] },
    picker("choice", "버튼", ["완료"]),
    { id: "button", component: "Button", child: "label", action: { event: { name: "send" } } },
    { id: "label", component: "Text", text: "완료" },
  ] });
  const chosen = new Map();
  setInput(chosen, root.children[0], ["0"]);
  const rows = collectAnswers(root, {}, chosen).rows;
  for (const button of [undefined, "완료"]) {
    const text = "기존 초안\n\n" + composeAnswer(rows, button);
    assert.deepEqual(restoreAnswers(root, {}, new Map(), text), chosen);
  }
});

test("matches comma-containing labels uniquely and rejects edits, ambiguous sequences and duplicate labels", () => {
  const root = surfaceTree({ data: {}, components: [
    picker("root", "골라 주세요", ["하나, 둘", "둘", "셋", "중복", "중복"]),
  ] });
  const chosen = new Map();
  setInput(chosen, root, ["0", "2"]);
  const text = composeAnswer(collectAnswers(root, {}, chosen).rows);
  assert.equal(text, "골라 주세요 → 하나, 둘, 셋");
  assert.deepEqual(restoreAnswers(root, {}, new Map(), text), chosen);
  for (const message of [
    "셋으로 수정해서 보냅니다.", text.replace("셋", "셋으로 수정"), text.replace("골라 주세요", "선택했습니다"),
    "골라 주세요 → 하나, 셋", "골라 주세요 → 중복",
  ]) assert.equal(restoreAnswers(root, {}, new Map(), message).size, 0, message);

  const ambiguous = surfaceTree({ data: {}, components: [picker("root", "선택", ["하나, 둘", "하나", "둘"])] });
  assert.equal(restoreAnswers(ambiguous, {}, new Map(), "선택 → 하나, 둘").size, 0);
});

test("keeps version-matched local edits and restores only matching rows without mutating local state", () => {
  const root = surfaceTree({ data: {}, components: [
    { id: "root", component: "Column", children: ["clear", "check", "edited", "restore"] },
    picker("clear", "선택", ["가"]), check("check", true), picker("edited", "편집", ["나"]), picker("restore", "복원", ["다"]),
  ] });
  const [choice, checkbox, edited, missing] = root.children;
  const local = new Map();
  setInput(local, choice, []);
  setInput(local, checkbox, false);
  setInput(local, missing, []);
  missing.questionVersion = "latest";
  const text = ["선택 → 가", "check → 예", "편집 → 바꾼 답", "복원 → 다"].join("\n");
  const restored = restoreAnswers(root, {}, local, text);
  assert.deepEqual(inputValue(choice, {}, restored).value, []);
  assert.equal(inputValue(checkbox, {}, restored).value, false);
  assert.deepEqual(inputValue(edited, {}, restored).value, []);
  assert.deepEqual(inputValue(missing, {}, restored).value, ["0"]);
  assert.deepEqual(inputValue(missing, {}, local).value, []);
});


test("restores a cleared picker and hides its default when the submitted row cannot be read", () => {
  const root = surfaceTree({ data: {}, components: [
    { id: "root", component: "Column", children: ["choice", "check"] },
    picker("choice", "Question", ["A"], "multipleSelection", ["0"]), check("check", false),
  ] });
  const [choice, checkbox] = root.children;
  const submitted = new Map();
  setInput(submitted, choice, []);
  setInput(submitted, checkbox, true);
  const text = composeAnswer(collectAnswers(root, {}, submitted).rows);
  assert.equal(text, "Question → (미선택)\ncheck → 예");

  const cleared = restoreAnswers(root, {}, new Map(), text);
  assert.deepEqual(cleared.get(choice.key)?.value, []);

  for (const message of [text.replace("Question → (미선택)", "Question = changed"), "다시 작성했습니다."]) {
    const edited = restoreAnswers(root, {}, new Map(), message);
    assert.equal(edited.has(choice.key), false);
    assert.deepEqual(displayInputValue(choice, { data: {}, edits: edited, past: true }).value, []);
    assert.deepEqual(inputValue(choice, {}, edited).value, ["0"]);
  }
});

test("matches a repeated value only when all of its options occur in display order", () => {
  const node = picker("root", "Question", []);
  node.options = [
    { label: "A", value: "a" }, { label: "A, B", value: "b" },
    { label: "B", value: "a" }, { label: "C", value: "b" },
  ];
  const root = surfaceTree({ data: {}, components: [node] });
  for (const [value, text] of [
    [["a"], "Question → A, B"],
    [["b"], "Question → A, B, C"],
    [["a", "b"], "Question → A, A, B, B, C"],
  ]) {
    const submitted = new Map();
    setInput(submitted, root, value);
    assert.equal(composeAnswer(collectAnswers(root, {}, submitted).rows), text);
    assert.deepEqual(inputValue(root, {}, restoreAnswers(root, {}, new Map(), text)).value, value);
  }
  assert.equal(restoreAnswers(root, {}, new Map(), "Question → A, C").size, 0);
  node.options.push({ label: "A, B", value: "c" });
  assert.equal(restoreAnswers(root, {}, new Map(), "Question → A, B").size, 0);
});

test("restores verdict lists as a unit while keeping valid unselected rows and local edits", () => {
  const root = surfaceTree({ data: {}, components: [
    { id: "root", component: "VerdictList", question: "Verdict",
      options: [{ id: "keep", label: "Keep" }, { id: "hold", label: "Hold" }],
      items: [{ id: "first", label: "First" }, { id: "second", label: "Second" }] },
  ] });
  const chosen = new Map();
  setVerdict(chosen, root, "first", "keep");
  const partial = composeAnswer(collectAnswers(root, {}, chosen).rows);
  assert.equal(partial, "Verdict\nFirst → Keep\nSecond → (미선택)");
  assert.deepEqual(restoreAnswers(root, {}, new Map(), partial), chosen);
  setVerdict(chosen, root, "second", "hold");
  const full = composeAnswer(collectAnswers(root, {}, chosen).rows);
  assert.deepEqual(restoreAnswers(root, {}, new Map(), full), chosen);

  const local = new Map();
  setVerdict(local, root, "second", "keep");
  const mixed = new Map(local);
  setVerdict(mixed, root, "first", "keep");
  assert.deepEqual(restoreAnswers(root, {}, local, full), mixed);
  for (const edited of [full.replace("Hold", "Hold with changes"), full.replace("Second →", "Second =")]) {
    assert.equal(restoreAnswers(root, {}, new Map(), edited).size, 0);
    assert.deepEqual(restoreAnswers(root, {}, local, edited), local);
  }
});


test("uses the same display-value policy for an answered checkbox and picker", () => {
  const node = surfaceTree({ data: {}, components: [check("root", true)] });
  const lookup = (edits, past) => displayInputValue(node, { data: {}, edits, past }).value;
  const empty = new Map();
  const changed = restoreAnswers(node, {}, empty, "고쳐 쓴 응답");
  assert.equal(lookup(changed, true), false);
  assert.equal(lookup(changed, false), true);
  for (const [answer, value] of [["예", true], ["아니요", false]]) {
    const restored = restoreAnswers(node, {}, empty, "root → " + answer);
    assert.equal(lookup(restored, true), value);
  }
  const local = new Map();
  setInput(local, node, false);
  assert.equal(lookup(restoreAnswers(node, {}, local, "root → 예"), true), false);
});

test("restores the reviewed 40-option grouped choice within 50ms", () => {
  const values = Array.from({ length: 20 }, (_, index) => String(index));
  const part = picker("root", "Question", []);
  part.options = [
    ...values.map(value => ({ value, label: "A" })),
    ...values.map(value => ({ value, label: "Detail " + value })),
  ];
  const root = surfaceTree({ data: {}, components: [part] });
  const chosen = new Map();
  setInput(chosen, root, values.slice(0, 15));
  const text = composeAnswer(collectAnswers(root, {}, chosen).rows);
  assert.equal(text.length, 209);
  const start = performance.now();
  const restored = restoreAnswers(root, {}, new Map(), text);
  const elapsed = performance.now() - start;
  assert.deepEqual(restored, chosen);
  assert.ok(elapsed <= 50, `Restoration took ${elapsed.toFixed(2)}ms`);
  console.log(`Restoration took ${elapsed.toFixed(2)}ms`);
});


test("stops an exact-cover-shaped search within 50ms without displaying an unverified choice", () => {
  const sets = [];
  for (let pair = 0; pair < 10; pair++) {
    const members = ["Pair " + pair + " first", "Pair " + pair + " second"];
    sets.push({ value: "left-" + pair, members }, { value: "right-" + pair, members });
  }
  const cycle = ["Cycle A", "Cycle B", "Cycle C"];
  for (let index = 0; index < cycle.length; index++) {
    sets.push({ value: "edge-" + index, members: [cycle[index], cycle[(index + 1) % cycle.length]] });
  }
  const labels = [...new Set(sets.flatMap(set => set.members))];
  sets.unshift({ value: "all", members: labels });
  // The independent pairs can be covered in many ways, but the odd cycle has no exact cover.
  // The value that covers all elements can only be returned after ruling out every alternative.
  const choice = picker("choice", "Question", [], "multipleSelection", ["left-0"]);
  choice.options = labels.flatMap(label => sets.filter(set => set.members.includes(label))
    .map(({ value }) => ({ label, value })));
  const root = surfaceTree({ data: {}, components: [
    { id: "root", component: "Column", children: ["choice", "check"] }, choice, check("check", false),
  ] });
  const [question, checkbox] = root.children;
  const edits = new Map();
  setInput(edits, question, ["all"]);
  setInput(edits, checkbox, true);
  const text = composeAnswer(collectAnswers(root, {}, edits).rows);
  const start = performance.now();
  const restored = restoreAnswers(root, {}, new Map(), text);
  const elapsed = performance.now() - start;
  assert.ok(elapsed <= 50, `Exact cover restoration took ${elapsed.toFixed(2)}ms`);
  assert.equal(restored.has(question.key), false);
  assert.deepEqual(displayInputValue(question, { data: {}, edits: restored, past: true }).value, []);
  assert.equal(displayInputValue(checkbox, { data: {}, edits: restored, past: true }).value, true);
  console.log(`Exact cover restoration took ${elapsed.toFixed(2)}ms`);
});
