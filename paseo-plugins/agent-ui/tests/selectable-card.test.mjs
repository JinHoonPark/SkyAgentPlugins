import assert from "node:assert/strict";
import test from "node:test";
import { instructionExamples } from "../shared/examples.ts";
import { validatePreview } from "../shared/preview.ts";
import { surfaceTree, walkTree } from "../shared/surface-tree.ts";
import { collectAnswers, restoreAnswers } from "../client/answers.ts";
import { inputErrors, setInput, reconcileInputs } from "../client/input-state.ts";
import { composeAnswer } from "../shared/answer.ts";
import { paginate } from "../client/pagination.ts";
import { createInteraction } from "../client/respond.ts";
import { action, clientRenderer, label } from "./fixtures/client-renderer.mjs";
import { validateBlock } from "../shared/validate.ts";
import { segmentAnswer } from "../shared/segment.ts";
import { applyQuestionChanges } from "../shared/question-versions.ts";

const example = instructionExamples.find(entry => entry.title === "선택 카드").body;
const cardGroup = root => [...walkTree(root)].find(node => node.cardGroup).cardGroup;
const picker = id => `${id} = ChoicePicker(label="${id}", options=[{label: "선택 ${id}", value: "yes"}], value=[])`;
const paged = example.replace('root = Row(children=["a", "b"])',
  'root = Column(children=["q1", "q2", "a", "q3", "q4", "b", "q5"])') +
  ["q1", "q2", "q3", "q4", "q5"].map(picker).join("\n");
const preview = body => {
  const result = validatePreview(body);
  assert.equal(result.kind, "surface", JSON.stringify(result.errors));
  return result;
};

test("selectable cards compile with ordinary nested content and count once in answers and pages", () => {
  const result = preview(paged);
  const root = surfaceTree(result.surface, result.questionVersions);
  const { input, members } = cardGroup(root);
  const edits = new Map();
  const { pages, pageByKey, questionNumbers, questionCount } = paginate(root);
  assert.equal(questionCount, 6);
  assert.equal(questionNumbers.get(input.key), 3);
  assert.equal(pageByKey.get(members[0].key), pageByKey.get(members[1].key));
  assert.ok(pages.length > 1);
  assert.equal(collectAnswers(root, result.surface.data, edits).total, 6);
  assert.equal(inputErrors(root, result.surface.data, edits).get(members[0].key), "안을 골라 주세요.");
  setInput(edits, input, ["안 A"]);
  setInput(edits, input, ["안 B"]);
  assert.equal(inputErrors(root, result.surface.data, edits).size, 0);
  const answers = collectAnswers(root, result.surface.data, edits);
  assert.equal(answers.selected, 1);
  assert.equal(answers.hasAnswer, true);
  assert.deepEqual(answers.rows[2], { label: "어느 안?", answers: ["안 B"] });
  const restored = restoreAnswers(root, result.surface.data, new Map(), composeAnswer(answers.rows));
  assert.deepEqual(collectAnswers(root, result.surface.data, restored), answers);
});

test("a whole card is a radio, with centred control below its border and checked title accent; no other", () => {
  const result = preview(example);
  const app = clientRenderer("client/render.tsx");
  const interaction = createInteraction();
  const sends = [];
  const colors = { accent: "#abc", border: "#def", foreground: "#123", foregroundMuted: "#456", surface1: "#789" };
  const show = (answered = false, answerText, current = interaction) => app.render(app.SurfaceView, {
    surface: result.surface, surfaceId: result.id, colors, questionVersions: result.questionVersions, interaction: current,
    readiness: { available: true, busy: false, answered, pending: false }, lastHumanSeq: 1, epoch: "test", answerText,
    onAnswer: (kind, text) => sends.push({ kind, text }),
  });
  let nodes = show();
  assert.equal(nodes.filter(node => node === "어느 안?").length, 1);
  assert.ok(nodes.indexOf("어느 안?") < nodes.indexOf("안 A"));
  const row = nodes.find(node => node?.props?.style?.flexDirection === "row" &&
    node.props.children.length === 2 && node.props.children.every(child => child.props.style?.flexBasis === 0));
  assert.ok(row, "two equally weighted card choices remain in a single row");
  assert.deepEqual(row.props.children.map(child => child.props.style.flexGrow), [1, 1]);
  const question = nodes.find(node => node?.type === "Text" && node.props.children === "어느 안?");
  assert.equal(question.props.style.fontSize, 16);
  assert.equal(question.props.style.fontWeight, "700");
  const card = label(nodes, "안 A");
  assert.equal(card.props.accessibilityRole, "radio");
  const [border, radio] = card.props.children;
  assert.equal(border.props.style.borderColor, colors.border);
  assert.equal(radio.props.style.alignItems, "center");
  assert.equal(border.props.children[0].props.style.color, colors.foreground);
  // Before choosing, the radio ring matches a ChoicePicker radio and the card reads as pressable.
  const ring = radio.props.children;
  assert.equal(ring.props.style.borderColor, colors.foregroundMuted);
  assert.equal(ring.props.style.borderWidth, 1.5);
  assert.equal(card.props.style.cursor, "pointer");
  card.props.onHoverIn();
  const hovered = label(show(), "안 A");
  assert.equal(hovered.props.children[0].props.style.borderColor, colors.foregroundMuted);
  assert.equal(hovered.props.children[1].props.children.props.style.borderColor, colors.foreground);
  hovered.props.onHoverOut();
  // Each line of the card body is its own item; the option name is shown once as the title.
  assert.ok(["사용자 인터뷰로 시작", "화면 구조를 새로 설계", "시험 배포 뒤 전체 적용"].every(line => nodes.includes(line)));
  assert.ok(!nodes.some(node => typeof node === "string" && node.includes("\n")));
  assert.equal(nodes.filter(node => node === "안 A").length, 1);
  assert.ok(nodes.includes("미선택") && nodes.includes("0/1 선택됨"));
  assert.ok(!nodes.includes("기타"));
  assert.equal(action(nodes, "보내기").props.disabled, true);
  card.props.onPress();
  nodes = show();
  const chosen = label(nodes, "안 A");
  assert.equal(chosen.props.accessibilityState.checked, true);
  assert.equal(chosen.props.children[0].props.style.borderColor, colors.accent);
  assert.equal(chosen.props.children[0].props.children[0].props.style.color, colors.accent);
  assert.equal(chosen.props.children[1].props.children.props.children.props.style.backgroundColor, colors.accent);
  assert.ok(nodes.includes("1/1 선택됨"));
  label(nodes, "안 B").props.onPress();
  nodes = show();
  assert.equal(label(nodes, "안 A").props.accessibilityState.checked, false);
  assert.equal(label(nodes, "안 B").props.accessibilityState.checked, true);
  assert.equal(nodes.filter(node => node === "어느 안?").length, 1);
  action(nodes, "입력창에 담기").props.onPress();
  action(show(), "보내기").props.onPress();
  assert.deepEqual(sends, [{ kind: "draft", text: "어느 안? → 안 B" }, { kind: "send", text: "어느 안? → 안 B" }]);
  nodes = show(true, sends[1].text, createInteraction());
  assert.ok(nodes.includes("응답됨"));
  assert.equal(nodes.filter(node => node === "어느 안?").length, 1);
  assert.equal(label(nodes, "안 B").props.accessibilityState.checked, true);
  assert.equal(label(nodes, "안 A").props.disabled, true);
  assert.equal(label(nodes, "안 B").props.disabled, true);
  assert.equal(label(nodes, "안 A").props.style.cursor, "auto");
});

test("only selectable cards split multi-line text into items; ordinary cards keep one text", () => {
  const result = preview('surface("plain")\nroot = Card(child="body")\nbody = Text("작은 범위\\n1일 소요")');
  const app = clientRenderer("client/render.tsx");
  const nodes = app.render(app.SurfaceView, {
    surface: result.surface, surfaceId: result.id, colors: {}, questionVersions: result.questionVersions, interaction: createInteraction(),
    readiness: { available: true, busy: false, answered: false, pending: false }, lastHumanSeq: 1, epoch: "test",
    onAnswer() {},
  });
  assert.ok(nodes.includes("작은 범위\n1일 소요"));
  assert.ok(!nodes.includes("작은 범위"));
});

test("required card group blocks sending another answer and shows the failed group on its page", () => {
  const result = preview(paged.replace('children=["q1",', 'children=["q0", "q1",') + "\n" + picker("q0"));
  const app = clientRenderer("client/render.tsx");
  const interaction = createInteraction();
  const sends = [];
  const show = () => app.render(app.SurfaceView, {
    surface: result.surface, surfaceId: result.id, colors: {}, questionVersions: result.questionVersions, interaction,
    readiness: { available: true, busy: false, answered: false, pending: false }, lastHumanSeq: 1, epoch: "test",
    onAnswer: (...args) => sends.push(args),
  });
  const before = show();
  assert.ok(!before.includes("어느 안?"));
  action(before, "선택 q1").props.onPress();
  action(show(), "보내기").props.onPress();
  const nodes = show();
  assert.equal(sends.length, 0);
  assert.ok(nodes.includes("안을 골라 주세요."));
  assert.ok(label(nodes, "안 A") && label(nodes, "안 B"));
  assert.equal(nodes.filter(node => node === "어느 안?").length, 1);
  assert.ok(nodes.indexOf("어느 안?") < nodes.indexOf("안 A"));
  label(nodes, "안 B").props.onPress();
  action(show(), "보내기").props.onPress();
  assert.equal(sends.length, 1);
  assert.deepEqual(sends[0].slice(0, 2), ["send", [
    "q0 → (미선택)", "q1 → 선택 q1", "q2 → (미선택)", "어느 안? → 안 B",
    "q3 → (미선택)", "q4 → (미선택)", "q5 → (미선택)",
  ].join("\n")]);
});

test("rejects malformed bindings, partial properties, duplicate options, mismatched labels and invalid initial selection", () => {
  for (const [source, field] of [
    [example.replace('option="안 B"', 'option="안 A"'), "option"],
    [example.replace('option="안 B"', 'option=""'), "option"],
    [example.replace('option="안 B"', 'option=12'), "option"],
    [example.replace(', option="안 B"', ''), "option"],
    [example.replace('value=$/plan', 'value=[]'), "value"],
    [example.replace('value=$/plan', 'value=$plan'), "value"],
    [example.replace('label="어느 안?", option="안 B"', 'label="다른 질문?", option="안 B"'), "label"],
    [example.replace('$/plan = []', '$/plan = ["안 A", "안 B"]'), "value"],
    [example.replace('$/plan = []', '$/plan = ["없음"]'), "value"],
  ]) {
    const result = validatePreview(source);
    assert.equal(result.kind, "error", source);
    assert.ok(result.errors.some(error => error.path.includes(field)), JSON.stringify(result.errors));
  }
});

test("group edits are invalidated by a later change to any member and groups on different paths are independent", () => {
  const result = preview(example);
  const root = surfaceTree(result.surface, result.questionVersions);
  const edits = new Map();
  setInput(edits, cardGroup(root).input, ["안 A"]);
  const changes = [];
  const [update] = segmentAnswer(' ```a2ui-express\nsurface("card-choice", update=true)\nb = Card(child="bBody", weight=1, value=$/plan, label="어느 안?", option="안 C")\n```').filter(item => item.kind === "block");
  const updated = validateBlock(update, new Map([[result.id, result.surface]]), items => changes.push(...items));
  assert.equal(updated.kind, "update", JSON.stringify(updated.errors));
  const next = surfaceTree(updated.surface, applyQuestionChanges(result.questionVersions, changes, "updated"));
  reconcileInputs(next, edits);
  assert.equal(collectAnswers(next, updated.surface.data, edits).selected, 0);

  setInput(edits, cardGroup(next).input, ["안 A"]);
  const nextChanges = [];
  const [contentUpdate] = segmentAnswer('```a2ui-express\nsurface("card-choice", update=true)\nbBody = Text("바뀐 비교 내용")\n```').filter(item => item.kind === "block");
  const content = validateBlock(contentUpdate, new Map([[result.id, updated.surface]]), items => nextChanges.push(...items));
  assert.equal(content.kind, "update", JSON.stringify(content.errors));
  const contentRoot = surfaceTree(content.surface, applyQuestionChanges(
    applyQuestionChanges(result.questionVersions, changes, "updated"), nextChanges, "content-update"));
  reconcileInputs(contentRoot, edits);
  assert.equal(collectAnswers(contentRoot, content.surface.data, edits).selected, 0);

  const separate = preview(example.replace('$/plan = []', '$/plan = []\n$/second = []')
    .replace('value=$/plan, label="어느 안?", option="안 B"', 'value=$/second, label="두 번째?", option="안 B"'));
  const separateRoot = surfaceTree(separate.surface, separate.questionVersions);
  const groups = [...walkTree(separateRoot)].filter(node => node.cardGroup).map(node => node.cardGroup.input);
  assert.equal(groups.length, 2);
  setInput(edits, groups[0], ["안 A"]);
  setInput(edits, groups[1], ["안 B"]);
  assert.equal(collectAnswers(separateRoot, separate.surface.data, edits).selected, 2);
});

test("selectable cards keep charts and tables inside while an ordinary question still offers other", () => {
  const source = example
    .replace('root = Row(children=["a", "b"])', 'root = Column(children=["row", "q"])\nrow = Row(children=["a", "b"])')
    .replace(/aBody = Text\("지금 화면에서[\s\S]*?bBody = Text\("사용자 인터뷰로[\s\S]*?"\)/,
      'aBody = Chart(type="bar", title="소요 시간", series=[{label:"일수", points:[{x:"작업", y:1}]}])\n' +
      'bBody = ComparisonTable(targets=["기존", "변경"], rows=[{criterion:"일수", cells:["1", "3"]}])') +
    picker("q");
  const result = preview(source);
  const app = clientRenderer("client/render.tsx");
  const nodes = app.render(app.SurfaceView, {
    surface: result.surface, surfaceId: result.id, colors: {}, questionVersions: result.questionVersions, interaction: createInteraction(),
    readiness: { available: true, busy: false, answered: false, pending: false }, lastHumanSeq: 1, epoch: "test",
    onAnswer() {},
  });
  assert.equal(label(nodes, "안 A").props.children[0].props.children[1].props.node.part.component, "Chart");
  assert.equal(label(nodes, "안 B").props.children[0].props.children[1].props.node.part.component, "ComparisonTable");
  assert.ok(nodes.includes("소요 시간") && nodes.includes("일수"));
  assert.equal(nodes.filter(node => node === "기타").length, 1);
  assert.ok(nodes.includes("0/2 선택됨"));
});

test("different card groups sharing a row each show their question just once", () => {
  const result = preview(example.replace('$/plan = []', '$/plan = []\n$/second = []')
    .replace('root = Row(children=["a", "b"])', 'root = Row(children=["a", "c", "b", "d"])') +
    'c = Card(child="aBody", weight=1, value=$/second, label="두 번째?", option="안 C")\n' +
    'd = Card(child="bBody", weight=1, value=$/second, label="두 번째?", option="안 D")\n');
  const app = clientRenderer("client/render.tsx");
  const nodes = app.render(app.SurfaceView, {
    surface: result.surface, surfaceId: result.id, colors: {}, questionVersions: result.questionVersions, interaction: createInteraction(),
    readiness: { available: true, busy: false, answered: false, pending: false }, lastHumanSeq: 1, epoch: "test",
    onAnswer() {},
  });
  for (const [question, first] of [["어느 안?", "안 A"], ["두 번째?", "안 C"]]) {
    assert.equal(nodes.filter(node => node === question).length, 1);
    assert.ok(nodes.indexOf(question) < nodes.indexOf(first));
  }
  assert.equal(nodes.filter(node => node?.props?.accessibilityRole === "radio").length, 4);
});
