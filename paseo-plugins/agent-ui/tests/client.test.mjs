import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { a2uiStrictSchema, catalogId, exampleInput } from "../shared/a2ui.ts";
import { appendToComposer, summarizeAnswer } from "../shared/answer.ts";
import { replyRpc } from "../shared/rpc.ts";
import { applyMessage, readTimeline, replayTimeline, transformTool } from "../shared/timeline.ts";
import { createHistoryStore } from "../client/history.ts";
import { boundText, createInputStore, editValue, mergeBindings, readInput, readValue } from "../client/input-state.ts";
import { buildTree, flatten, paginate } from "../client/pagination.ts";
import { checkInput, required, toBoolean } from "../client/functions.ts";
import { createReplyHandler } from "../server/reply.ts";
import contribute from "../index.server.ts";

const surfaceId = "retry-choice";
const create = structuredClone(exampleInput);
const wrap = data => ({ messages: [{ version: "1.0", ...data }] });
const update = (path, value) => wrap({ updateDataModel: { surfaceId, path, value } });
const remove = wrap({ deleteSurface: { surfaceId } });
const entry = (seq, item, seqEnd = seq) => ({ seqStart: seq, seqEnd, item });
const tool = (seq, input, { name = "paseo.a2ui_render", status = "completed", callId = String(seq),
  output = { content: [{ type: "text", text: "UI를 표시했다." }] }, seqEnd = seq } = {}) =>
  entry(seq, { type: "tool_call", name, status, callId, detail: { type: "unknown", input, output } }, seqEnd);
const user = (seq, text = "응답") => entry(seq, { type: "user_message", text });
const agentMessage = seq => entry(seq, { type: "agent_message", text: "다른 에이전트" });
const tail = entries => ({ entries, hasOlder: false });

test("기록을 이전 커서까지 읽고 호출 종료 순번과 실제 사용자 순번을 대조한다", async () => {
  const calls = [];
  const updateEntry = tool(1, update("/name", "새 이름"), { seqEnd: 6 });
  const first = tool(2, create, { seqEnd: 3, name: "mcp__paseo__a2ui_render", output: { output: "UI를 표시했다." } });
  const timeline = { async refetch(option) {
    calls.push(option);
    return option.direction === "tail"
      ? { entries: [agentMessage(7), updateEntry, user(5)], hasOlder: true, startCursor: { seq: 5 } }
      : tail([first, user(4), first]);
  } };
  const entries = await readTimeline(timeline);
  assert.deepEqual(calls, [{ direction: "tail", limit: 500 }, { direction: "before", cursor: { seq: 5 }, limit: 500 }]);
  const before = replayTimeline(entries);
  assert.equal(before.lastUserSeq, 5);
  assert.equal(before.surfaces.get(surfaceId).seqEnd, 6);
  assert.equal(before.surfaces.get(surfaceId).surface.data.name, "새 이름");
  assert.equal(replayTimeline([...entries, user(8)]).lastUserSeq, 8);
  assert.equal(replayTimeline([...entries, tool(9, remove)]).surfaces.get(surfaceId).surface, null);
});

function timelineFeed(entries) {
  let listener;
  const state = {
    entries, reads: 0, subscribed: 0, closed: 0,
    beforeRead: undefined,
    emit(type) { listener({ event: { type } }); },
    async refetch() {
      state.reads++;
      const captured = state.entries;
      await state.beforeRead?.();
      return tail(captured);
    },
    subscribe(handler) {
      state.subscribed++;
      listener = handler;
      return Object.assign(() => { state.closed++; }, { ready: Promise.resolve() });
    },
  };
  return state;
}

async function until(predicate) {
  for (let i = 0; i < 40; i++) {
    if (predicate()) return;
    await sleep(5);
  }
  assert.fail("기록 갱신이 완료되지 않았다");
}

test("여러 행은 같은 기록을 공유하고 호스트·에이전트를 분리하며 다시 구독하면 복원한다", async () => {
  const store = createHistoryStore();
  const a = timelineFeed([tool(1, create)]);
  const b = timelineFeed([tool(1, create), tool(2, update("/name", "다른 에이전트"))]);
  const unsubscribe1 = store.subscribe("host/a", a, () => {});
  const unsubscribe2 = store.subscribe("host/a", a, () => {});
  const unsubscribe3 = store.subscribe("host/b", b, () => {});
  await until(() => store.snapshot("host/a") && store.snapshot("host/b"));
  assert.equal(a.subscribed, 1);
  assert.equal(a.reads, 1);
  assert.equal(store.snapshot("host/a").surfaces.get(surfaceId).surface.data.name, undefined);
  assert.equal(store.snapshot("host/b").surfaces.get(surfaceId).surface.data.name, "다른 에이전트");
  unsubscribe1();
  assert.equal(a.closed, 0);
  unsubscribe2();
  assert.equal(a.closed, 1);
  assert.equal(store.snapshot("host/a"), undefined);
  a.entries = [...a.entries, user(3)];
  const restored = store.subscribe("host/a", a, () => {});
  await until(() => store.snapshot("host/a")?.lastUserSeq === 3);
  restored();
  unsubscribe3();
  store.close();
});

test("진행 중 재조회 뒤 이벤트가 모이면 한 번 더 읽고 재연결에서 빠진 기록도 복원한다", async () => {
  const store = createHistoryStore();
  const feed = timelineFeed([tool(1, create)]);
  let release;
  feed.beforeRead = () => new Promise(resolve => { release = resolve; });
  const unsubscribe = store.subscribe("host/a", feed, () => {});
  await until(() => feed.reads === 1 && release);
  feed.entries = [tool(1, create), tool(2, update("/name", "갱신"))];
  feed.emit("update");
  feed.emit("update");
  await sleep(85);
  assert.equal(feed.reads, 1);
  feed.beforeRead = undefined;
  release();
  await until(() => store.snapshot("host/a")?.surfaces.get(surfaceId)?.seqEnd === 2);
  assert.equal(feed.reads, 2);
  feed.entries.push(user(3), tool(4, remove));
  feed.emit("subscription_restored");
  await until(() => store.snapshot("host/a")?.surfaces.get(surfaceId)?.surface === null);
  assert.equal(feed.reads, 3);
  unsubscribe();
});

test("변환기는 생성 행을 교체하고 갱신 전용 행을 숨기며 다른 행을 보존한다", () => {
  const convert = (record, phase = "complete") => transformTool({ item: record.item, phase });
  assert.deepEqual(convert(tool(1, create)), {
    items: [{ type: "plugin", kind: "agent-ui", version: 1,
      data: { callId: "1", surfaceId, create: create.messages[0].createSurface } }],
  });
  assert.deepEqual(convert(tool(2, update("/name", "이름"))), { items: [] });
  assert.deepEqual(convert(tool(3, remove)), { items: [] });
  for (const item of [
    tool(4, create, { status: "running" }), tool(4, create, { output: "오류" }),
    tool(4, create, { name: "other.a2ui_render" }), tool(4, { messages: [] }),
  ]) assert.equal(convert(item), undefined);
  assert.equal(convert(tool(5, create), "streaming"), undefined);
});

const rendererUrl = new URL("../client/render.tsx", import.meta.url);
const rendererSource = ts.transpileModule(readFileSync(rendererUrl, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const requireRendererDependency = createRequire(rendererUrl);

function renderedNodes(node) {
  if (Array.isArray(node)) return node.flatMap(renderedNodes);
  if (typeof node === "string") return [node];
  if (node == null || typeof node !== "object") return [];
  if (typeof node.type === "function") return renderedNodes(node.type(node.props));
  return [node, ...renderedNodes(node.props.children)];
}

function mountRenderer(components) {
  const input = wrap({ createSurface: { surfaceId, catalogId, components, dataModel: {} } });
  const requests = [];
  const state = { entries: [tool(1, input)], status: "idle" };
  const mocks = {
    "@getpaseo/plugin/client": {
      useAgent: (_id, select) => select(state),
      useComposers: () => [{}],
      usePaseo: () => ({ agents: { ref: () => ({}) } }),
      useRpc: () => async request => { requests.push({ ...request }); return { status: "sent" }; },
    },
    react: {
      useCallback: callback => callback,
      useEffect() {},
      useMemo: callback => callback(),
      useState: initial => [initial, () => {}],
      useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
    },
    "react-native": { Pressable: "Pressable", Switch: "Switch", Text: "Text", TextInput: "TextInput", View: "View" },
    "./history.ts": {
      createHistoryStore: () => ({ snapshot: () => replayTimeline(state.entries), refresh() {}, close() {} }),
    },
  };
  const module = { exports: {} };
  runInNewContext(rendererSource, {
    exports: module.exports,
    require: name => Object.hasOwn(mocks, name) ? mocks[name] : requireRendererDependency(name),
  });
  const renderer = module.exports.makeRenderer({});
  return {
    state, requests, close: renderer.close,
    render() {
      const nodes = renderedNodes(renderer.Component({
        item: { data: { surfaceId } }, agentId: "agent", host: { id: "host" }, theme: { colors: {} },
      }));
      return {
        text: nodes.filter(node => typeof node === "string"),
        buttons: nodes.filter(node => node.type === "Pressable" && node.props.accessibilityRole === "button").map(({ props }) => ({
          label: props.accessibilityLabel ?? renderedNodes(props.children).filter(node => typeof node === "string").join(""),
          disabled: props.disabled,
          press: props.onPress,
        })),
      };
    },
  };
}

test("표시 전용 UI는 사용자 응답 기록 전후에 공통 버튼과 응답됨 표시가 없다", t => {
  const renderer = mountRenderer([{ id: "root", component: "Text", text: "결과 요약" }]);
  t.after(renderer.close);
  assert.deepEqual(renderer.render().buttons, []);
  renderer.state.entries.push(user(2));
  const after = renderer.render();
  assert.deepEqual(after.buttons, []);
  assert.deepEqual(after.text, ["결과 요약"]);
});

test("표시 전용 UI의 에이전트 버튼은 작업 중 비활성이고 전송 뒤 잠긴다", async t => {
  const renderer = mountRenderer([
    { id: "root", component: "Button", child: "label", action: { event: { name: "send" } } },
    { id: "label", component: "Text", text: "결과 확인" },
  ]);
  t.after(renderer.close);
  const viewButton = () => {
    const { buttons, text } = renderer.render();
    assert.deepEqual(buttons.map(button => button.label), ["결과 확인"]);
    assert(!text.includes("응답됨"));
    return buttons[0];
  };
  renderer.state.status = "running";
  const busy = viewButton();
  assert.equal(busy.disabled, true);
  busy.press();
  assert.deepEqual(renderer.requests, []);
  renderer.state.status = "idle";
  const ready = viewButton();
  assert.equal(ready.disabled, false);
  ready.press();
  assert.equal(viewButton().disabled, true);
  await Promise.resolve();
  assert.deepEqual(renderer.requests, [{ agentId: "agent", surfaceId, text: "버튼 → 결과 확인" }]);
  assert.equal(viewButton().disabled, true);
  renderer.state.entries.push(user(2));
  const answered = viewButton();
  assert.equal(answered.disabled, true);
  answered.press();
  assert.equal(renderer.requests.length, 1);
});

test("값이 비어 있는 세 입력 부품은 공통 버튼을 유지하고 응답 뒤 응답됨을 표시한다", t => {
  for (const part of [
    { component: "ChoicePicker", value: [], options: [{ label: "예", value: "yes" }] },
    { component: "CheckBox", value: false },
    { component: "TextField", value: "" },
  ]) {
    const renderer = mountRenderer([{ ...part, id: "root", label: "입력" }]);
    t.after(renderer.close);
    const { buttons } = renderer.render();
    assert.deepEqual(buttons.map(({ label, disabled }) => [label, disabled]),
      [["보내기", true], ["입력창에 담기", true]], part.component);
    renderer.state.entries.push(user(2));
    assert(renderer.render().text.includes("응답됨"), part.component);
  }
});

test("반복 템플릿은 절대 경로와 상대 경로를 해석하고 삭제 이후 인덱스를 유지한다", () => {
  const surface = {
    data: { items: [{ name: "A" }, { name: "B" }], title: "공통 제목" },
    components: [
      { id: "root", component: "Column", children: { componentId: "row", path: "/items" } },
      { id: "row", component: "Row", children: ["field", "text"] },
      { id: "field", component: "TextField", label: { "@path": "/title" }, value: { "@path": "name" } },
      { id: "text", component: "Text", text: { "@path": "name" } },
    ],
  };
  const original = flatten(buildTree(surface.components, surface.data)).filter(node => node.part.id === "field");
  assert.equal(original.length, 2);
  assert.notEqual(original[0].key, original[1].key);
  assert.equal(boundText(original[1].part.label, surface.data, original[1].scope), "공통 제목");
  assert.equal(boundText(original[1].part.value, surface.data, original[1].scope), "B");
  const deleted = applyMessage(surface, update("/items/0", null).messages[0]);
  assert.deepEqual(deleted.data.items, [null, { name: "B" }]);
  assert.equal(readValue(deleted.data, ["items", "0"]), undefined);
  const after = flatten(buildTree(deleted.components, deleted.data)).filter(node => node.part.id === "field");
  assert.equal(after.length, 1);
  assert.equal(after[0].key, original[1].key);
  assert.equal(boundText(after[0].part.value, deleted.data, after[0].scope), "B");
  assert.equal(checkInput({ ...after[0].part, "@checks": [{
    condition: { "@call": "required", args: { value: { "@path": "/items/0" } } }, message: "첫 항목이 필요합니다.",
  }] }, deleted.data, after[0].scope), "첫 항목이 필요합니다.");
});

test("편집은 기록 값과 합쳐지고 같은 에이전트·표면이 다시 나타나면 유지된다", () => {
  const drafts = createInputStore();
  const key = JSON.stringify(["host", "agent-a", surfaceId]);
  const surface = { components: [], data: { name: "" } };
  const field = { key: "field", scope: [], part: { id: "field", component: "TextField", label: "이름", value: { "@path": "/name" } } };
  const check = { key: "check", scope: [], part: { id: "check", component: "CheckBox", label: "동의", value: false } };
  const choice = { key: "pick", scope: [], part: { id: "pick", component: "ChoicePicker", label: "선택", value: [], options: [] } };
  let changes = 0;
  const release = drafts.subscribe(key, () => { changes++; });
  let edits = editValue(drafts.read(key).edits, surface, field, "입력값");
  edits = editValue(edits, surface, check, false);
  edits = editValue(edits, surface, choice, ["a", "b"]);
  drafts.write(key, { edits });
  assert.equal(changes, 1);
  release();
  const saved = drafts.read(key).edits;
  const data = mergeBindings(surface, saved).data;
  assert.equal(data.name, "입력값");
  assert.deepEqual(readInput(check, surface, data, saved), { value: false, edited: true });
  assert.deepEqual(readInput(choice, surface, data, saved).value, ["a", "b"]);
  assert.equal(drafts.read(JSON.stringify(["host", "agent-b", surfaceId])).edits.size, 0);
  assert.equal(mergeBindings({ ...surface, data: { name: "기록 변경" } }, saved).data.name, "기록 변경");
  assert.equal(mergeBindings({ ...surface, data: { name: "", other: 1 } }, saved).data.name, "입력값");
  assert.equal(readInput({ ...check, part: { ...check.part, value: true } }, surface, data, saved).value, true);
});

test("기록에서 삭제한 배열 항목을 뒤늦은 로컬 편집으로 다시 만들지 않는다", () => {
  const surface = { components: [], data: { items: [{}, { name: "유지" }] } };
  const field = { key: "field", scope: ["items", "0"], part: {
    id: "field", component: "TextField", label: "이름", value: { "@path": "details/name" },
  } };
  const edits = editValue(new Map(), surface, field, "아직 보내지 않은 입력");
  assert.equal(mergeBindings(surface, edits).data.items[0].details.name, "아직 보내지 않은 입력");
  const deleted = applyMessage(surface, update("/items/0", null).messages[0]);
  assert.deepEqual(mergeBindings(deleted, edits).data.items, [null, { name: "유지" }]);
  assert.equal(readInput(field, deleted, deleted.data, edits).edited, false);
});

test("질문 일곱 개를 3·3·1로 나누고 첫 설명과 경계 설명 및 배치 트리를 유지한다", () => {
  function questions(n) {
    const ids = Array.from({ length: n }, (_, i) => "q" + (i + 1));
    return buildTree([
      { id: "root", component: "Column", children: ["intro", "row"] },
      { id: "intro", component: "Text", text: "첫 설명" },
      { id: "row", component: "Row", children: ids.flatMap((id, index) => index === 2 ? [id, "boundary"] : [id]) },
      { id: "boundary", component: "Text", text: "세 번째 질문 설명" },
      ...ids.map(id => ({ id, component: "ChoicePicker", label: id, value: [], options: [] })),
    ], {});
  }
  const pages = paginate(questions(7));
  const visible = n => flatten(pages.page(n)).map(node => node.part.id);
  assert.equal(pages.count, 3);
  assert.deepEqual(visible(0), ["root", "intro", "row", "q1", "q2", "q3", "boundary"]);
  assert.deepEqual(visible(1), ["root", "row", "q4", "q5", "q6"]);
  assert.deepEqual(visible(2), ["root", "row", "q7"]);
  assert.deepEqual(visible(10), visible(2));
  assert.equal(paginate(questions(3)).count, 1);
  assert.deepEqual(flatten(paginate(questions(0)).page(0)).map(node => node.part.id), ["root", "intro"]);
});

test("한 응답에 전체 질문, 미선택, 초기값, false 및 버튼 표시 글을 담는다", () => {
  const options = [{ value: "a", label: "선택 A" }, { value: "b", label: "선택 B" }];
  const result = summarizeAnswer([
    { kind: "choice", label: "복수 질문", options, multiple: true, value: ["a", "b"] },
    { kind: "choice", label: "단일 질문", options, multiple: false, value: [] },
    { kind: "text", label: "이름", value: "입력" },
    { kind: "checkbox", label: "동의", value: false, edited: true },
  ]);
  assert.equal(result.answered, 1);
  assert.equal(result.questions, 2);
  assert.equal(result.hasAnswer, true);
  assert.equal(result.text("승인"), "복수 질문 → 선택 A, 선택 B\n단일 질문 → (미선택)\n이름 → 입력\n동의 → false\n버튼 → 승인");
  assert.equal(summarizeAnswer([{ kind: "checkbox", label: "동의", value: false, edited: false },
    { kind: "text", label: "이름", value: " " },
    { kind: "choice", label: "질문", options, multiple: false, value: [null, "없는 옵션"] }]).hasAnswer, false);
  assert.equal(summarizeAnswer([{ kind: "checkbox", label: "동의", value: true, edited: false }]).hasAnswer, true);
});

test("입력창에는 행 에이전트의 기존 초안 뒤에만 답을 붙이고 포커스를 옮긴다", async () => {
  const calls = [];
  const composer = {
    prompt: "이미 쓴 초안",
    setPrompt: text => { calls.push(["prompt", text]); },
    focus: async options => { calls.push(["focus", options.selection.start]); },
  };
  await appendToComposer("agent-a", selector => { calls.push(["selector", selector]); return [composer]; }, "질문 → 답");
  assert.deepEqual(calls, [["selector", { agentId: "agent-a" }],
    ["prompt", "이미 쓴 초안\n\n질문 → 답"], ["focus", "이미 쓴 초안\n\n질문 → 답".length]]);
  assert.equal(appendToComposer("agent-a", () => [], "답"), undefined);
});

test("필수 함수와 바인딩 검사 결과를 참조 구현 규칙에 따라 평가한다", () => {
  for (const value of [null, undefined, "", []]) assert.equal(required(value).valid, false);
  for (const value of [false, 0, " ", ["x"], {}]) assert.equal(required(value).valid, true);
  assert.equal(toBoolean("false"), false);
  assert.equal(toBoolean("TRUE"), true);
  assert.equal(toBoolean({ valid: false }), false);
  const field = { "@checks": [{ condition: { "@path": "/validation" }, message: "기본 오류" }] };
  assert.equal(checkInput(field, { validation: { valid: false, message: "실제 오류" } }, []), "실제 오류");
  assert.equal(checkInput(field, { validation: true }, []), undefined);
  assert.equal(a2uiStrictSchema.safeParse(wrap({ createSurface: {
    surfaceId, catalogId, dataModel: {}, components: [{ id: "root", component: "CheckBox", label: "체크", value: false,
      "@checks": [{ condition: { "@call": "openUrl", args: { value: "https://example.org" } } }] }],
  } })).success, false);
});

function replyFixture(entries = [tool(1, create)]) {
  const state = { entries, calls: [], send: async () => {}, readError: undefined, status: "idle" };
  const context = { paseo: { agents: { ref(id) {
    state.calls.push(["agent", id]);
    return {
      get status() { return state.status; },
      timeline: { async refetch() {
        if (state.readError) throw state.readError;
        return tail(state.entries);
      } },
      async send(text) {
        state.calls.push(["send", id, text]);
        return state.send(text);
      },
    };
  } } } };
  return { state, context, request: replyRpc.input.parse({ agentId: "agent-a", surfaceId, text: "응답" }) };
}

test("전송은 동시 요청 하나만 실행하고 사용자 기록 반영까지 잠금을 유지한다", async () => {
  let handler;
  const cleanup = contribute({
    handle(contract, fn) {
      assert.equal(contract, replyRpc);
      handler = fn;
    },
    addHook() { return () => {}; },
  });
  assert.equal(typeof handler, "function");
  const { state, context, request } = replyFixture();
  const model = structuredClone(create);
  model.messages[0].createSurface.components.push({ id: "button", component: "Button", child: "question",
    action: { event: { name: "other", context: { agentId: "agent-b" } } } });
  state.entries = [tool(1, model)];
  assert.equal(replyRpc.input.safeParse({ ...request, context: { agentId: "agent-b" } }).success, false);
  let release;
  state.send = () => new Promise(resolve => { release = resolve; });
  const first = handler(request, context);
  const simultaneous = handler(request, context);
  await until(() => release);
  release();
  assert.deepEqual(await Promise.all([first, simultaneous]), [{ status: "sent" }, { status: "sent" }]);
  assert.deepEqual(await handler(request, context), { status: "pending" });
  state.entries.push(agentMessage(2));
  assert.deepEqual(await handler(request, context), { status: "pending" });
  state.entries.push(user(3, request.text));
  assert.deepEqual(await handler(request, context), { status: "answered" });
  assert.deepEqual(state.entries.filter(row => row.item.type === "user_message").map(row => row.item.text), ["응답"]);
  assert.deepEqual(state.calls.filter(row => row[0] === "send"), [["send", "agent-a", "응답"]]);
  cleanup();
});

test("전송 전 확정 거절은 잠금을 해제하고 수락 불명은 기록을 재확인한다", async () => {
  const handler = createReplyHandler();
  const { state, context, request } = replyFixture();
  state.status = "running";
  assert.equal((await handler(request, context)).status, "rejected");
  assert.equal(state.calls.filter(call => call[0] === "send").length, 0);
  state.status = "idle";
  state.send = async () => { throw new Error("연결 중단"); };
  assert.equal((await handler(request, context)).status, "uncertain");
  assert.deepEqual(await handler(request, context), { status: "pending" });
  state.entries.push(user(2));
  assert.deepEqual(await handler(request, context), { status: "answered" });
  state.entries.push(tool(3, update("/name", "나중 갱신")));
  state.send = async () => { state.entries.push(user(4)); throw new Error("응답 유실"); };
  assert.deepEqual(await handler(request, context), { status: "answered" });
  assert.equal(state.calls.filter(call => call[0] === "send").length, 2);
});
