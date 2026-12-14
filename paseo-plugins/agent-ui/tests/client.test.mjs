import assert from "node:assert/strict";
import test from "node:test";
import { create, components, data, entry, fenced, remove, text } from "./fixtures/a2ui.mjs";
import { catalogId, choiceHint, functionCatalog } from "../shared/a2ui.ts";
import { replayTimeline } from "../shared/timeline.ts";
import { blockDisplay, transformAnswer } from "../client/transform.ts";
import { evaluate } from "../client/functions.ts";
import { inputErrors, inputValue, isInput, reconcileInputs, setInput, toggleChoice } from "../client/input-state.ts";
import { surfaceTree, walkTree } from "../shared/surface-tree.ts";
import { tableColumnWidths } from "../client/table-widths.ts";
import { statusColor } from "../client/status-color.ts";
import { collectAnswers } from "../client/answers.ts";
import { actionDisabled, createInteraction } from "../client/respond.ts";
import { formatBlockError } from "../shared/validate.ts";
import { expressFence, expressSamples } from "./fixtures/express.mjs";

const render = (text, phase) => transformAnswer({ item: { type: "assistant_message", text, messageId: "id" }, phase });
test("the rendered Express row retains the shared repair diagnostic through replay", () => {
  const source = expressFence(expressSamples.unknownProperty);
  const [row] = render(source, "complete").items;
  const history = replayTimeline([entry(1, "assistant_message", source)]);
  const [record] = history.answers[0].blocks;
  assert.equal(row.data.ordinal, record.block.ordinal);
  assert.equal(row.data.raw, record.block.raw);
  assert.match(formatBlockError(record.result.errors[0]), /^root\.extra — Express 부품.*not a valid property/);
});
test("transforms streaming and completed blocks in place and preserves plain answers", () => {
  const first = fenced([create("first")]);
  const second = fenced([create("second")]);
  assert.equal(render("평문", "complete"), undefined);
  const display = render("앞\n" + first + "가운데\n" + second + "뒤", "complete");
  assert.deepEqual(display.items.map(item => item.data.text ?? item.data.ordinal), ["앞\n", 1, "가운데\n", 2, "뒤"]);
  const open = render(first.slice(0, -4), "streaming").items[0];
  const closed = render(first, "streaming").items[0];
  assert.equal(open.kind, closed.kind);
  assert.equal(open.data.ordinal, closed.data.ordinal);
  assert.equal(open.data.closed, false);
  assert.equal(closed.data.closed, true);
});

test("lets Paseo assign unique timeline row IDs from each source answer", () => {
  const project = text => transformAnswer({ item: { type: "assistant_message", text }, phase: "complete" }).items;
  const first = project("첫 답변\n" + fenced([create("one")]));
  const second = project("두 번째 답변\n" + fenced([create("two")]));
  assert.deepEqual(first.map(row => row.kind), second.map(row => row.kind));
  assert.deepEqual([...first, ...second].map(row => row.id), [undefined, undefined, undefined, undefined]);
});

test("updates the original row, hides update-only rows, and removes deleted UI", () => {
  const entries = [
    entry(1, "assistant_message", fenced([create("one")]) + fenced([data("one", "단계 1", "/state")])),
    entry(2, "assistant_message", fenced([components("one", [text({ "@path": "/state" })])])),
    entry(3, "assistant_message", fenced([data("one", "단계 2", "/state")])),
  ];
  const history = replayTimeline(entries);
  const [origin, sameAnswerUpdate] = history.answers[0].blocks;
  const shown = record => blockDisplay(history, record.key, record.result);
  const root = shown(origin).surface;
  assert.equal(evaluate(root.components[0].text, root.data), "단계 2");
  assert.equal(shown(sameAnswerUpdate).kind, "hidden");
  assert.equal(shown(history.answers[1].blocks[0]).kind, "hidden");
  const deleted = replayTimeline([...entries, entry(4, "assistant_message", fenced([remove("one")]))]);
  assert.equal(blockDisplay(deleted, origin.key, origin.result).kind, "hidden");
});

test("evaluates every allowed function and blocks external actions", () => {
  const call = (name, args) => evaluate({ "@call": name, catalogId, args }, { user: { name: "합성" } }, ["user"]);
  const cases = [
    ["required", { value: [] }, { valid: false }],
    ["length", { value: "🙂", min: 1, max: 1 }, { valid: true }], ["numeric", { value: 5, max: 4 }, { valid: false }],
    ["email", { value: "a@example.invalid" }, { valid: true }],
    ["formatString", { value: "안녕 ${name} ${formatNumber(value:2,decimals:0)}" }, "안녕 합성 2"],
    ["formatNumber", { value: 1000, grouping: false }, "1000"], ["formatCurrency", { value: 1000, currency: "KRW" },
      new Intl.NumberFormat(undefined, { style: "currency", currency: "KRW" }).format(1000)],
    ["formatDate", { value: "2026-11-25", format: "yyyy" }, "2026"], ["pluralize", { value: 2, other: "복수" }, "복수"],
    ["and", { values: [true, true] }, true], ["or", { values: [true, false] }, true], ["not", { value: true }, false],
  ];
  assert.deepEqual(cases.map(([name]) => name), [...functionCatalog.keys()]);
  for (const [name, args, expected] of cases) assert.deepEqual(call(name, args), expected, name);
  assert.equal(call("openUrl", { url: "ignored" }), undefined);
  assert.equal(call("regex", { value: "ab", pattern: "^ab$" }), undefined);
  assert.deepEqual(call("required", { value: { "@path": "/user/name" } }), { valid: true });
});

test("interprets only the actual template of each formatString call", () => {
  const format = value => ({ "@call": "formatString", args: { value } });
  const bad = "앞 ${regex(value:'ab',pattern:'^ab$')} 뒤";
  const escaped = bad.replace("${", "\\${");
  const computed = format(escaped);
  assert.equal(evaluate(format(computed), {}), undefined);
  assert.equal(evaluate(format({ "@path": "/template" }), { template: bad }), undefined);
  assert.equal(evaluate(format({ "@path": "/template" }), { template: "앞 ${name} 뒤", name: "정상" }), "앞 정상 뒤");
  assert.equal(evaluate(format(format("앞 \\${name} 뒤")), { name: "정상" }), "앞 정상 뒤");
  assert.equal(evaluate(format("${template}"), { template: bad }), bad);
  assert.equal(evaluate(format(escaped), {}), bad);
  assert.equal(evaluate(format("앞 ${missing} 뒤"), {}), "앞  뒤");
  assert.equal(evaluate(format("앞 ${empty} 뒤"), { empty: null }), "앞  뒤");
});

test("puts a dynamic template error at its update row and keeps the last good surface", () => {
  const target = text({ "@call": "formatString", args: { value: { "@path": "/template" } } });
  const good = create("template", [target], { template: "앞 ${name} 뒤", name: "정상" });
  const badTemplate = "앞 ${regex(value:'ab',pattern:'^ab$')} 뒤";
  const nested = text({ "@call": "formatString", args: { value: {
    "@call": "formatString", args: { value: badTemplate.replace("${", "\\${") },
  } } });
  for (const message of [
    create("nested", [nested]),
    create("initial", [target], { template: badTemplate }),
  ]) {
    const history = replayTimeline([entry(1, "assistant_message", fenced([message]))]);
    const rejected = history.answers[0].blocks[0];
    assert.equal(blockDisplay(history, rejected.key, rejected.result).kind, "checking");
    assert.equal(history.surfaces.size, 0);
  }
  const bad = data("template", badTemplate, "/template");
  const entries = [entry(1, "assistant_message", fenced([good])), entry(2, "assistant_message", fenced([bad]))];
  const history = replayTimeline(entries);
  const [original, updated] = history.answers.map(answer => answer.blocks[0]);
  assert.equal(blockDisplay(history, updated.key, updated.result).kind, "checking");
  const prior = blockDisplay(history, original.key, original.result).surface;
  assert.equal(evaluate(prior.components[0].text, prior.data), "앞 정상 뒤");
});

test("choice hints are separate from the two, three, and five visible options and selection", () => {
  for (const count of [2, 3, 5]) {
    const options = Array.from({ length: count }, (_, index) => ({ label: "선택 " + index, value: String(index) }));
    const part = { id: "root", component: "ChoicePicker", label: "무엇을 고를까요?", options, value: ["1"],
      "@metadata": { extensions: { agentUiChoiceHints: { "0": { description: "첫 설명", recommended: true } } } } };
    assert.equal(options.length, count);
    assert.deepEqual(choiceHint(part, "0"), { description: "첫 설명", recommended: true });
    assert.equal(choiceHint(part, "1"), undefined);
    assert.equal(choiceHint({ ...part, "@metadata": undefined }, "0"), undefined);
    assert.deepEqual(part.value, ["1"]);
  }
});

test("keeps independent choices and checkbox edits until their own binding changes", () => {
  const picker = { id: "choice", component: "ChoicePicker", label: "어느 쪽인가요?",
    options: ["a", "b", "c"].map(value => ({ label: value, value })), value: { "@path": "choices" },
    variant: "multipleSelection" };
  const checkbox = { id: "check", component: "CheckBox", label: "확인", value: { "@path": "flag" } };
  const initial = entry(1, "assistant_message", fenced([create("inputs", [
    { id: "root", component: "Column", children: { path: "/items", componentId: "item" } },
    { id: "item", component: "Row", children: ["choice", "check"] }, picker, checkbox,
  ], { items: [{ choices: ["a"], flag: false }, { choices: [], flag: true }] })]));
  const inputs = (entries) => {
    const history = replayTimeline(entries, true);
    const surface = history.surfaces.get("inputs");
    const root = surfaceTree(surface, history.questionVersions.get("inputs"));
    return { root, model: surface.data, nodes: [...walkTree(root)].filter(isInput) };
  };
  const before = inputs([initial]);
  const [first, check, second, other] = before.nodes;
  const edits = new Map();
  assert.deepEqual(inputValue(check, before.model, edits), { value: false, answered: false });
  assert.deepEqual(inputValue(other, before.model, edits), { value: true, answered: true });
  toggleChoice(first, before.model, edits, "c");
  toggleChoice(first, before.model, edits, "a");
  setInput(edits, check, true);
  setInput(edits, check, false);
  assert.deepEqual(inputValue(first, before.model, edits).value, ["c"]);
  assert.deepEqual(inputValue(second, before.model, edits).value, []);
  assert.deepEqual(inputValue(check, before.model, edits), { value: false, answered: true });

  const update = entry(2, "assistant_message", fenced([
    data("inputs", [], "/items/0/choices"), data("inputs", ["b"], "/items/1/choices"),
    data("inputs", false, "/items/1/flag"),
  ]));
  const after = inputs([initial, update]);
  reconcileInputs(after.root, edits);
  assert.deepEqual(after.nodes.map(node => inputValue(node, after.model, edits)), [
    { value: [], answered: false }, { value: false, answered: true },
    { value: ["b"], answered: true }, { value: false, answered: false },
  ]);

  const changedCheck = entry(3, "assistant_message", fenced([data("inputs", false, "/items/0/flag")]));
  const latest = inputs([initial, update, changedCheck]);
  assert.deepEqual(inputValue(latest.nodes[1], latest.model, edits), { value: false, answered: false });
});

test("evaluates required against edited values in each input scope", () => {
  const condition = { "@call": "required", args: { value: { "@path": "choices" } } };
  const data = { items: [{ choices: [] }, { choices: ["a"] }] };
  const root = surfaceTree({ data, components: [
    { id: "root", component: "Column", children: { path: "/items", componentId: "picker" } },
    { id: "picker", component: "ChoicePicker", label: "고를까요?", value: { "@path": "choices" },
      "@checks": [{ condition, message: "값을 골라 주세요." }], options: [{ label: "합성", value: "a" }] },
  ] });
  const [first, second] = [...walkTree(root)].filter(isInput);
  const edits = new Map();
  assert.deepEqual([...inputErrors(root, data, edits)], [[first.key, "값을 골라 주세요."]]);
  setInput(edits, first, ["a"]);
  setInput(edits, second, []);
  assert.deepEqual([...inputErrors(root, data, edits)], [[second.key, "값을 골라 주세요."]]);
});

test("appends answers only to the supplied agent composer, focuses at the end, and preserves text if focus fails", async () => {
  let selection, sends = 0;
  const other = { prompt: "다른 초안" };
  const target = {
    context: "agent", prompt: "기존 초안",
    setPrompt(text) { this.prompt = text; }, async focus({ selection: cursor }) { selection = cursor; },
    async send() { sends++; },
  };
  const state = createInteraction();
  await state.draft([target], "질문 → 합성");
  assert.equal(target.prompt, "기존 초안\n\n질문 → 합성");
  assert.deepEqual(selection, { start: target.prompt.length, end: target.prompt.length });
  assert.equal(other.prompt, "다른 초안");
  assert.equal(sends, 0);
  await state.draft([{ ...target, context: "draft" }], "안 들어갈 답");
  assert.match(state.snapshot().message, /입력창을 찾지 못했습니다/);
  target.focus = async () => { throw new Error("합성"); };
  await state.draft([target], "두 번째 답");
  assert.ok(target.prompt.endsWith("두 번째 답"));
  assert.match(state.snapshot().message, /포커스를 옮기지 못했습니다/);
  assert.equal(sends, 0);
});

test("locks rapid actions while working and waiting, preserves edits after a definite failure", async () => {
  const state = createInteraction();
  const flags = { available: true, busy: false, answered: false, pending: false };
  const request = { agentId: "origin-agent", surfaceId: "surface", originKey: "origin", version: "latest", text: "질문 → 답" };
  state.edits.set("field", { version: "field", value: ["answer"] });
  let finish, calls = 0;
  const pending = state.send(input => {
    calls++;
    assert.deepEqual(input, request);
    return new Promise(resolve => { finish = resolve; });
  }, request, 3);
  assert.equal(actionDisabled(flags, state.snapshot(), 2), true);
  await state.send(async () => { calls++; return "sent"; }, request, 3);
  assert.equal(calls, 1);
  finish("failed");
  await pending;
  assert.equal(actionDisabled(flags, state.snapshot(), 2), false);
  assert.deepEqual(state.edits.get("field").value, ["answer"]);
  assert.equal(actionDisabled({ ...flags, busy: true }, state.snapshot(), 2), true);
  assert.equal(actionDisabled({ ...flags, pending: true }, state.snapshot(), 2), true);
  await state.send(async () => { throw new Error("접수 불명"); }, request, 3);
  assert.equal(actionDisabled(flags, state.snapshot(), 3), true);
  assert.equal(actionDisabled({ ...flags, answered: true }, state.snapshot(), 4), true);
});

// Mirrors the DaemonRpcError created by Paseo's client from rpc_error.payload.
function replyRpcError(userMessage, code = "handler_error", requestType = "plugin.rpc.invoke.request") {
  return Object.assign(new Error(`${userMessage} requestType=${requestType} code=${code}`), {
    name: "DaemonRpcError", userMessage, code, requestType, requestId: "request",
  });
}

test("allows retry after a definite rejection before the plugin reply handler runs", async () => {
  const flags = { available: true, busy: false, answered: false, pending: false };
  const request = { agentId: "origin-agent", surfaceId: "surface", originKey: "origin", version: "latest", text: "질문 → 답" };
  const errors = [
    replyRpcError("Request failed: Plugin is not available: agent-ui-dev"),
    replyRpcError("Request failed: Plugin agent-ui does not contribute RPC send-reply"),
    replyRpcError("Request failed: Plugin agent-ui has no server entry"),
    replyRpcError("Request failed: Plugin service is unavailable"),
    replyRpcError("Session is not authorized for plugin.rpc.invoke.request", "access_denied"),
    ...["Transport not connected", "Connection lost before message could be sent"].map(message =>
      Object.assign(new Error(message), { name: "DaemonConnectionError", code: "DAEMON_CONNECTION_LOST" })),
  ];
  for (const error of errors) {
    const state = createInteraction();
    state.edits.set("field", { version: "field", value: ["answer"] });
    await state.send(async () => { throw error; }, request, 3, "epoch");
    assert.deepEqual(state.snapshot(), { kind: "idle", message: "응답을 보내지 못했습니다. 다시 시도해 주세요." }, error.message);
    assert.equal(actionDisabled(flags, state.snapshot(), 3, "epoch"), false);
    assert.deepEqual(state.edits.get("field").value, ["answer"]);
    await state.send(async () => "sent", request, 3, "epoch");
    assert.deepEqual(state.snapshot(), { kind: "waiting", after: 3, epoch: "epoch" });
  }
});

test("still waits when a reply RPC exception does not prove non-delivery", async () => {
  const flags = { available: true, busy: false, answered: false, pending: false };
  const request = { agentId: "origin-agent", surfaceId: "surface", originKey: "origin", version: "latest", text: "질문 → 답" };
  const errors = [
    new Error("Request failed: Plugin is not available: agent-ui-dev"),
    replyRpcError("Request failed: Plugin is not available: agent-ui-dev", "handler_error", "plugin.rpc.subscribe.request"),
    replyRpcError("Request failed: Plugin agent-ui does not contribute RPC another-method"),
    replyRpcError("Request failed: Plugin process exited: agent-ui"),
    Object.assign(new Error("No response to plugin.rpc.invoke.request after 60000ms"), {
      name: "DaemonConnectionError", code: "DAEMON_REQUEST_TIMEOUT",
    }),
    Object.assign(new Error("Connection lost"), {
      name: "DaemonConnectionError", code: "DAEMON_CONNECTION_LOST", outcome: "unknown",
    }),
    Object.assign(new Error("Transport not connected"), {
      name: "DaemonConnectionError", code: "DAEMON_CONNECTION_LOST", outcome: "unknown",
    }),
  ];
  for (const error of errors) {
    const state = createInteraction();
    await state.send(async () => { throw error; }, request, 3, "epoch");
    assert.deepEqual(state.snapshot(), {
      kind: "waiting", after: 3, epoch: "epoch", message: "응답 접수 여부를 확인 중입니다.",
    }, error.message);
    assert.equal(actionDisabled(flags, state.snapshot(), 3, "epoch"), true);
    assert.equal(actionDisabled(flags, state.snapshot(), 4, "epoch"), false);
  }
});

test("sizes short and long Korean table columns independently and bounds wrapping", () => {
  const widths = tableColumnWidths([["기준", "짧음", "여러 글자가 들어간 한국어 헤더"],
    ["길이", "예", "잘리지 않도록 아주 긴 설명입니다. ".repeat(35)]]);
  assert.deepEqual(widths, [72, 72, 320]);
  assert.deepEqual(tableColumnWidths([["기준", "가"], ["행", "너비 검증"]], text => text === "너비 검증" ? 140 : 15), [72, 157]);
});

test("gives all four result kinds theme colors and keeps the result list out of answers", () => {
  assert.deepEqual(statusColor, { success: "statusSuccess", warning: "statusWarning",
    failure: "statusDanger", info: "foregroundMuted" });
  const data = {};
  const part = { id: "root", component: "ResultStatusList",
    items: Object.keys(statusColor).map(kind => ({ label: "합성 항목", status: "합성 상태", kind })) };
  assert.deepEqual(collectAnswers(surfaceTree({ data, components: [part] }), data, new Map()),
    { rows: [], total: 0, selected: 0, hasAnswer: false });
});
