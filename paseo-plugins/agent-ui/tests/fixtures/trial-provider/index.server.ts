// Local Paseo integration fixture. This provider does not invoke a model or tools.
import { randomUUID } from "node:crypto";
import { access } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import type { ProviderEvent, ProviderInput } from "@getpaseo/plugin/server/provider";

const catalogId = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";
const fence = "```";
const wrap = (value: unknown) => fence + "a2ui\n" + JSON.stringify(value) + "\n" + fence + "\n";
const surfaceId = "trial-stage";
const component = { id: "root", component: "Text", text: { "@path": "/label" } };
const creation = { version: "1.0", createSurface: {
  surfaceId, catalogId, components: [component], dataModel: { label: "합성-생성" },
} };
const partUpdate = { version: "1.0", updateComponents: {
  surfaceId, components: [{ ...component, variant: "caption", text: {
    "@call": "formatString", args: { value: "합성-갱신 ${/label}" },
  } }],
} };
const dataUpdate = (label: string) => ({ version: "1.0", updateDataModel: { surfaceId, path: "/label", value: label } });
const invalid = { ...creation, version: "0.9" };

const questionSurface = "m02-questions";
function questionBlock(count: number, required: boolean) {
  const model: Record<string, unknown> = { confirmed: false };
  const parts: Record<string, unknown>[] = [];
  const children = ["lead"];
  parts.push({ id: "lead", component: "Text", text: "합성 질문 시작" });
  for (let i = 1; i <= count; i++) {
    if (i === 4) {
      children.push("bridge");
      parts.push({ id: "bridge", component: "Text", text: "합성 세 번째와 네 번째 사이" });
    }
    const id = "q" + i;
    const choiceCount = [2, 3, 5][(i - 1) % 3];
    const options = Array.from({ length: choiceCount }, (_, position) => ({
      value: "v" + (position + 1), label: "질문 " + i + " 선택 " + (position + 1),
    }));
    const value = { "@path": "/" + id };
    children.push(id);
    model[id] = [];
    parts.push({
      id, component: "ChoicePicker", label: "합성 질문 " + i + "에서 무엇을 고를까요?",
      variant: i === 2 ? "multipleSelection" : "mutuallyExclusive", filterable: i === 2, value, options,
      "@metadata": { extensions: { agentUiChoiceHints: Object.fromEntries(options.map((option, index) => [
        option.value, { description: option.label + " 설명", recommended: i === 1 && index === 0 },
      ])) } },
      ...(required && i === count ? {
        "@checks": [{ condition: { "@call": "required", args: { value } }, message: "필수 선택을 해 주세요." }],
      } : {}),
    });
  }
  children.push("tail", "divider");
  parts.push({ id: "tail", component: "Text", text: "합성 마지막 뒤" }, { id: "divider", component: "Divider" });
  if (count > 0) {
    children.push("confirmed");
    parts.push({ id: "confirmed", component: "CheckBox", label: "합성 확인란", value: { "@path": "/confirmed" } });
  }
  children.push("button");
  parts.push({ id: "button", component: "Button", child: "button-label", action: { event: {
    name: "openUrl", userMessage: "표시하지 않는 이벤트 값",
    context: { agentId: "wrong-agent", url: "https://example.invalid/" },
  } } }, { id: "button-label", component: "Text", text: "합성 버튼 확인" });
  return { version: "1.0", createSurface: {
    surfaceId: questionSurface, catalogId, components: [{ id: "root", component: "Column", children }, ...parts], dataModel: model,
  } };
}
const questionUpdate = { version: "1.0", updateComponents: {
  surfaceId: questionSurface, components: [{ id: "lead", component: "Text", text: "합성 질문 갱신됨" }],
} };

const extendedCatalog = "urn:agent-ui:catalog:1";
const approvalCard = { id: "root", component: "ApprovalCard", question: "합성 변경을 적용할까요?",
  operation: "합성 설정 갱신", target: "합성 시험 공간", reversible: false, count: 3, scale: "합성 항목 다섯 개" };
function verdictList(count: number, id = "root") {
  return { id, component: "VerdictList", question: "합성 항목을 어떻게 판정할까요?",
    options: [{ id: "keep", label: "반영" }, { id: "hold", label: "보류" }, { id: "drop", label: "제외" }],
    items: Array.from({ length: count }, (_, i) => ({ id: "i" + i, label: "합성 판정 항목 " + (i + 1),
      ...(i === 0 ? { description: "합성 첫 항목 설명" } : {}) })),
  };
}
const comparison = { id: "root", component: "ComparisonTable",
  targets: ["짧음", "비교할 내용이 긴 한국어 머리글", "중간 너비 대상", "더 긴 사용자 표 설명이 붙는 대상", "오른쪽 마지막 대상"],
  rows: [
    { criterion: "기준 하나", cells: ["예", "한글 긴 비교 내용입니다. ".repeat(9),
      "보통 길이의 셀 값입니다.", "한글로 설명이 긴 값입니다. ".repeat(5), "가장 오른쪽 합성 값"] },
    { criterion: "기준 둘", cells: ["아니요", "두 번째 값", "중간 값", "비교 값", "마지막 기준 합성 값"] },
  ],
};
const statuses = { id: "root", component: "ResultStatusList", items: [
  { label: "합성 복사", status: "성공", kind: "success" }, { label: "합성 확인", status: "경고", kind: "warning" },
  { label: "합성 삭제", status: "실패", kind: "failure" }, { label: "합성 기록", status: "정보", kind: "info" },
] };
function trialDiagram(direction: "TD" | "LR", count: number) {
  return ["flowchart " + direction, ...Array.from({ length: count }, (_, i) => {
    const label = i === 0 ? "합성 한국어 첫 노드 글이 모두 표시되는지 확인" : "합성 노드 " + i;
    return "n" + i + '["' + label + '"]';
  }), ...Array.from({ length: count - 1 }, (_, i) => "n" + i + " -->|흐름 " + (i + 1) + "| n" + (i + 1)),
  "n0 -->|건너가기 가| n3", "n2 -->|건너가기 나| n6", "n4 -->|건너가기 다| n9"].join("\n");
}
function thirdMilestone(scenario: string) {
  const diagram = (source: string) => [{ id: "root", component: "Diagram", source }];
  const cases: Record<string, unknown[]> = {
    "m03-approval": [approvalCard],
    "m03-approval-minimal": [{ ...approvalCard, count: undefined, scale: undefined, reversible: true }],
    "m03-verdict5": [verdictList(5)],
    "m03-verdict20": [{ id: "root", component: "Column", children: ["verdict", "q1", "q2", "q3"] },
      verdictList(20, "verdict"), ...Array.from({ length: 3 }, (_, i) => ({
        id: "q" + (i + 1), component: "ChoicePicker", label: "합성 기본 질문 " + (i + 1) + "에서 무엇을 고를까요?",
        options: [{ label: "합성 선택", value: "a" }], value: [],
      }))],
    "m03-comparison": [comparison],
    "m03-status": [statuses],
    "m03-status-mixed": [{ id: "root", component: "Column", children: ["status", "card"] }, { ...statuses, id: "status" },
      { id: "card", component: "Card", child: "approve" }, { ...approvalCard, id: "approve" }],
    "m03-td": diagram(trialDiagram("TD", 10)),
    "m03-lr": diagram(trialDiagram("LR", 10)),
    "m03-30": diagram(trialDiagram("LR", 30)),
    "m03-click": diagram("flowchart TD\nA --> B\nclick A https://example.invalid/"),
    "m03-sequence": diagram("sequenceDiagram\nA->>B: 합성"),
  };
  const components = Object.hasOwn(cases, scenario) ? cases[scenario] : undefined;
  return components && { version: "1.0", createSurface: {
    surfaceId: "m03", catalogId: extendedCatalog, components, dataModel: {},
  } };
}

export default function contribute(server: PluginServerContext) {
  server.registerProvider({
    id: "agent-ui-trial", label: "Agent UI 시험",
    async status() { return { available: true }; },
    async connect(request) {
      const capabilities = request.capabilities.filter(value => value === "prompt.message");
      const listeners = new Set<(event: ProviderEvent) => void>();
      const emit = (event: ProviderEvent) => { for (const listener of listeners) listener(event); };
      const stopped = new AbortController();
      const sessions = new Map<string, { cwd: string; repairMode: string }>();
      async function gate(cwd: string, name: string) {
        const deadline = Date.now() + 150_000;
        while (Date.now() < deadline && !stopped.signal.aborted) {
          try { await access(join(cwd, name)); return; } catch { await setTimeout(250); }
        }
      }
      async function prompt({ sessionId, prompt }: Extract<ProviderInput, { type: "session.prompt" }>) {
        const user = prompt.input.type === "message" ?
          prompt.input.content.map(part => part.type === "text" ? part.text : "").join("") : "";
        const session = sessions.get(sessionId)!;
        const turnId = randomUUID();
        emit({ type: "session.prompt_result", sessionId, clientMessageId: prompt.clientMessageId,
          result: { type: "turn", turnId } });
        emit({ type: "session.turn", sessionId, turnId, state: "started" });
        emit({ type: "timeline.item", sessionId, item: {
          type: "user_message", id: prompt.clientMessageId, clientMessageId: prompt.clientMessageId, text: user,
        } });
        const assistant = (text: string, id = randomUUID()) => emit({ type: "timeline.item", sessionId,
          item: { type: "assistant_message", id, messageId: id, text } });
        const m03 = user.startsWith("m03-") ? thirdMilestone(user) : undefined;
        if (m03) {
          session.repairMode = "failure";
          assistant(wrap([m03]));
        } else if (user === "stages") {
          const first = randomUUID();
          assistant("합성-앞\n" + fence + "a2ui\n[", first);
          await gate(session.cwd, "close-first");
          assistant("합성-앞\n" + wrap([creation]) + "합성-뒤", first);
          await gate(session.cwd, "update-parts");
          assistant(wrap([partUpdate]));
          await gate(session.cwd, "update-data");
          assistant(wrap([dataUpdate("완료")]));
          await gate(session.cwd, "end-turn");
        } else if (user === "repair-success" || user === "repair-failure") {
          session.repairMode = user === "repair-success" ? "success" : "failure";
          assistant(wrap([invalid]) + wrap([{ version: "1.0", deleteSurface: { surfaceId: "absent" } }]));
          await gate(session.cwd, user + "-end");
        } else if (user === "race") {
          assistant(wrap([invalid]));
          await gate(session.cwd, "race-end");
        } else if (user === "same-answer") {
          assistant("합성-같은 답변\n" + wrap([creation]) + wrap([dataUpdate("합성-같은 답변에서 갱신")]));
        } else if (user === "catalog") {
          assistant(wrap([{ ...creation, createSurface: { ...creation.createSurface, components: [
            { id: "root", component: "Column", children: ["card", "divider", "row"] },
            { id: "card", component: "Card", child: "caption" },
            { id: "caption", component: "Text", variant: "caption", text: "합성 카드" },
            { id: "divider", component: "Divider" },
            { id: "row", component: "Row", children: ["picker", "checkbox", "button"] },
            { id: "picker", component: "ChoicePicker", label: "합성 선택", options: [{ label: "항목", value: "one" }], value: ["one"] },
            { id: "checkbox", component: "CheckBox", label: "합성 확인란", value: true },
            { id: "button", component: "Button", child: "button-label", action: { event: { name: "sample" } } },
            { id: "button-label", component: "Text", text: "합성 버튼" },
          ] } }]));
        } else if (["m02-questions", "m02-pages", "m02-four", "m02-zero", "m02-required", "m02-hold", "m02-repair"].includes(user)) {
          const count = user === "m02-pages" || user === "m02-required" ? 7 : user === "m02-four" ? 4 : user === "m02-zero" ? 0 : 3;
          if (user === "m02-repair") session.repairMode = "failure";
          assistant(wrap([questionBlock(count, user === "m02-required")]) + (user === "m02-repair" ? wrap([invalid]) : ""));
          if (user === "m02-hold") await gate(session.cwd, "m02-release");
        } else if (user === "m02-update") {
          assistant(wrap([questionUpdate]));
        } else if (user === "delete") {
          assistant(wrap([{ version: "1.0", deleteSurface: { surfaceId } }]));
        } else if (user.startsWith("[A2UI-REPAIR] ")) {
          if (session.repairMode === "success") {
            assistant(wrap([creation]) + wrap([{ ...creation, createSurface: { ...creation.createSurface, surfaceId: "second" } }]));
          } else assistant(wrap([invalid]) + wrap([invalid]));
        } else if (user === "oversize") {
          assistant(wrap([{ ...creation, createSurface: { ...creation.createSurface, dataModel: { label: "가".repeat(22000) } } }]));
        } else assistant("시험 완료");
        emit({ type: "session.turn", sessionId, turnId, state: "completed" });
      }
      return {
        version: 1, capabilities,
        onEvent(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
        async send(input) {
          switch (input.type) {
            case "catalog":
              emit({ type: "catalog", requestId: input.requestId, catalog: { models: [], modes: [] } });
              break;
            case "session.open":
              sessions.set(input.sessionId, { cwd: input.config.cwd, repairMode: "success" });
              emit({ type: "session.opened", requestId: input.requestId, sessionId: input.sessionId,
                capabilities, restoration: "core", cwd: input.config.cwd });
              emit({ type: "session.ready", requestId: input.requestId, sessionId: input.sessionId });
              break;
            case "session.prompt":
              void prompt(input).catch(error => emit({ type: "session.runtime_failed", sessionId: input.sessionId,
                error: { message: String(error) } }));
              break;
            case "session.close":
              sessions.delete(input.sessionId);
              emit({ type: "request.completed", requestId: input.requestId });
              emit({ type: "session.closed", sessionId: input.sessionId });
              break;
          }
        },
        async close() { stopped.abort(); listeners.clear(); },
      };
    },
  });
  return () => {};
}
