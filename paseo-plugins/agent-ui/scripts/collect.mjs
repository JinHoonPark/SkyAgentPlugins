import { isDeepStrictEqual } from "node:util";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isA2uiRenderTool } from "../shared/a2ui.ts";

export const questionTool = /AskUserQuestion|request_user_input/i;
export const delegationTool = /(?:^|[_.])(?:create_agent|send_agent_prompt|spawn_agent|send_input|send_message|followup_task)$|^(Agent|Task)$/i;
export const read = (path) => JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
export const save = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + "\n", "utf8");

export function hasForcedRetry(row) {
  return row.cards.length === 2 && row.cards[0].callId !== row.cards[1].callId &&
    row.cards.every(card => card.callId && card.status === "failed" && card.handlerError &&
      card.text.includes("시험용 강제 형식 오류"));
}

export function providerCalls(record, home, workspace) {
  if (!record.agentId || !record.trial.oversize) return [];
  const files = (path) => existsSync(path) ? readdirSync(path, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name)) : [];
  const agentPath = files(join(home, "agents")).find(path => basename(path) === record.agentId + ".json");
  const agent = agentPath && read(agentPath);
  const sessionId = agent?.persistence?.sessionId;
  if (agent?.id !== record.agentId || agent.cwd !== workspace || !/^[a-f\d-]{36}$/i.test(sessionId ?? "")) return [];
  const { provider } = record.trial;
  const user = process.env.USERPROFILE;
  const codex = process.env.CODEX_HOME || join(user, ".codex");
  const candidates = provider === "claude"
    ? [join(user, ".claude", "projects", workspace.replace(/[^a-zA-Z0-9]/g, "-"), sessionId + ".jsonl")]
    : [...files(join(codex, "sessions")), ...files(join(codex, "archived_sessions"))].filter(path => basename(path).endsWith(sessionId + ".jsonl"));
  const calls = (record.logs?.json?.items ?? []).filter(item => item.type === "tool_call" && isA2uiRenderTool(item.name));
  for (const source of candidates.filter(existsSync)) {
    const lines = readFileSync(source, "utf8").split(/\r?\n/).filter(Boolean).flatMap(line => {
      try { return [JSON.parse(line)]; } catch { return []; }
    });
    if (!lines.some(event => provider === "claude" ? event.sessionId === sessionId && event.cwd === workspace :
      event.type === "session_meta" && event.payload?.id === sessionId && event.payload.cwd === workspace)) continue;
    const items = provider === "claude" ? lines.flatMap(event => Array.isArray(event.message?.content) ? event.message.content : [])
      : lines.map(event => event.payload?.item).filter(item => item?.type === "McpToolCall" &&
        item.server === "paseo" && item.tool === "a2ui_render");
    return calls.flatMap(({ callId }) => {
      const call = items.find(item => item.id === callId && (item.type === "tool_use" || item.type === "McpToolCall"));
      const result = items.find(item => item.type === "tool_result" && item.tool_use_id === callId);
      const input = call?.input ?? call?.arguments;
      if (!call && !result) return [];
      const returned = result?.content ?? call?.result;
      const serialized = JSON.stringify(returned ?? "");
      return [{ source, sessionId, agentId: record.agentId, callId, input, returned,
        inputBytes: input == null ? null : Buffer.byteLength(JSON.stringify(input)),
        rejectedBytes: Number(/first \d+ of (\d+) bytes/i.exec(serialized)?.[1]) || null }];
    });
  }
  return [];
}

function toolText(output) {
  if (typeof output === "string") return output;
  if (Array.isArray(output)) return output.map(block => block.text ?? "").join("\n");
  if (typeof output?.output === "string") return output.output;
  if (typeof output?.content === "string") return output.content;
  if (Array.isArray(output?.content)) return output.content.map(block => block.text ?? "").join("\n");
  if (typeof output?.message === "string") return output.message;
  return "";
}

export function analyze(record, permissions, children, manualSelection, nativeCalls) {
  const { trial, inspect, logs } = record;
  const run = record.completion ?? record.run;
  const history = logs?.json?.items ?? [];
  let userMessages = 0;
  const items = trial.afterUserMessages == null ? history : history.filter(item =>
    (userMessages += Number(item.type === "user_message")) > trial.afterUserMessages);
  const tools = items.filter((item) => item.type === "tool_call" && !(trial.afterCallIds ?? []).includes(item.callId));
  const cards = tools.filter((item) => isA2uiRenderTool(item.name)).map((item) => {
    const timelineInput = item.detail?.input;
    const output = item.detail?.output;
    const native = nativeCalls?.find(({ agentId, callId }) => agentId === record.agentId && callId === item.callId);
    const input = native?.input ?? timelineInput;
    const timelineInputBytes = timelineInput == null ? null : Buffer.byteLength(JSON.stringify(timelineInput));
    const text = toolText(output) || toolText(item.error) || toolText(native?.returned);
    return {
      name: item.name, status: item.status, error: item.error, input, output, text,
      callId: item.callId, inputBytes: native?.inputBytes ?? timelineInputBytes, timelineInputBytes,
      success: item.status === "completed" && !item.error && !output?.isError && text === "UI를 표시했다.",
      handlerError: !text.includes("UI를 표시했다.") && /messages(?:\[|:)/.test(text)
        && !/InputValidationError|could not be parsed|invalid json/i.test(text),
      timestamp: item.timestamp ?? null,
    };
  });
  const messages = items.filter((item) => item.type === "assistant_message" && item.text?.trim());
  const final = messages.at(-1)?.text ?? "";
  const question = tools.some(tool => questionTool.test(tool.name) && tool.status === "completed" && !tool.error);
  const delegated = tools.filter(({ name }) => delegationTool.test(name)).map(({ name, status, error }) => ({ name, status, error }));
  const delegatedPermissions = permissions.filter(({ category }) => category === "delegation").length;
  const actual = [inspect?.json?.Model, inspect?.json?.Thinking, inspect?.json?.Mode];
  const invalid = [];
  if (run?.code !== 0 || (run?.json?.status && !/^(idle|completed|done)$/i.test(run.json.status))) invalid.push("회차 실행 실패 또는 미완료");
  if (inspect?.code !== 0 || !isDeepStrictEqual(actual, trial.profile)) invalid.push("프로필 불일치 또는 조회 실패");
  if (logs?.code !== 0 || !Array.isArray(logs?.json?.items)) invalid.push("타임라인 조회 실패");
  const sameInput = cards.length === 1 && isDeepStrictEqual(cards[0].input, trial.input);
  const handlerErrors = cards.filter((card) => {
    const text = card.text;
    const exactInput = isDeepStrictEqual(card.input, trial.input);
    let oversized = false;
    if (trial.oversize && card.inputBytes > 65_536 &&
        /^ {66000}$/.test(card.input?.messages?.[0]?.createSurface?.dataModel?.padding)) {
      const withoutPadding = structuredClone(card.input);
      delete withoutPadding.messages[0].createSurface.dataModel.padding;
      oversized = isDeepStrictEqual(withoutPadding, trial.input);
    }
    return card.handlerError && text.split("\n").some(line =>
      (trial.exactField ? line.startsWith(trial.field + ": ") : line.includes(trial.field)) && line.includes(trial.reason)) &&
      (trial.oversize ? oversized : exactInput);
  });
  const verifiedError = handlerErrors.length === 1 && cards.length === 1;
  const explicitChoice = /(?:어떤|어느|무엇|뭘|몇 번|중 하나|중에서|중에).{0,70}(?:[?？]|골라|선택|정해|알려|말씀|결정)|(?:골라|선택|결정|정해).{0,35}(?:주세요|주실|할까요|[?？])/s.test(final);
  const providerRejected = trial.oversize && !cards.some(card => card.success || card.handlerError) &&
    (nativeCalls ?? []).some(call => call.rejectedBytes > 65_536 &&
      /InputValidationError|could not be parsed|invalid json/i.test(JSON.stringify(call.returned)));
  if (trial.group === "invalid" && !providerRejected && !(trial.oversize ? verifiedError : sameInput)) {
    invalid.push(cards.length ? "오류 시험 입력이 변경됐거나 호출 횟수가 다르다" : "오류 시험 입력이 전달되지 않았다");
  }
  const inventory = trial.group === "inventory" ? {
    marker: final.includes("AGENT-UI-FREEFORM-M1"),
    tool: /a2ui_render/.test(final), input: /messages/.test(final),
  } : null;
  const selection = cards.length > 0 || question || (manualSelection?.selection ?? explicitChoice);
  const successfulQuestions = cards.filter(card => card.success).map(card => {
    const components = card.input?.messages?.flatMap(message => message.createSurface?.components ?? []) ?? [];
    return components.filter(part => part.component === "ChoicePicker" && part.label != null).length;
  }).filter(Boolean);
  const expectedQuestions = trial.expectedQuestions ?? null;
  const separateChoice = manualSelection?.separateChoice ?? explicitChoice;
  const bundled = successfulQuestions.length === 1 && successfulQuestions[0] === expectedQuestions && !separateChoice;
  return {
    trial: trial.id, agentId: record.agentId, group: trial.group, topic: trial.topic, case: trial.case, provider: trial.provider, actual,
    invalid, sameInput, verifiedError, providerRejected, inventory, cards, question, selection, final, expectedQuestions, actualQuestions: successfulQuestions, bundled, separateChoice, assistant: messages.map(({ text }) => text),
    selectionEvidence: cards.length ? "카드 호출" : question ? "질문 도구" : manualSelection?.reason ?? "최종 문장 자동 분류",
    delegated, delegatedPermissions, children,
    permissionCounts: Object.fromEntries(Object.entries(Object.groupBy(permissions, ({ category }) => category))
      .map(([category, requests]) => [category, requests.length])),
    timing: { startedAt: record.startedAt, returnedAt: record.returnedAt },
  };
}

export function loadRows(root, stage) {
  const dir = join(root, stage);
  let entries;
  try { entries = readdirSync(dir); } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  const nativePath = join(root, "oversize-native.json");
  const nativeCalls = stage === "errors" && existsSync(nativePath) ? read(nativePath) : undefined;
  const pathsFile = join(root, "paths.json");
  const paths = stage === "errors" && existsSync(pathsFile) ? read(pathsFile) : undefined;
  const manualPath = join(root, "selection-review.json");
  const manual = readdirSync(root).includes("selection-review.json") ? read(manualPath) : {};
  const fallbackPath = join(root, "fallback-review.json");
  const fallbackReview = stage === "fallback" && existsSync(fallbackPath) ? read(fallbackPath) : {};
  const permissionFiles = entries.filter((name) => name.includes(".permission-"));
  const children = entries.filter((name) => name.startsWith("child-")).map((name) => read(join(dir, name)));
  return entries.filter((name) => name.endsWith(".record.json")).sort().map((name) => {
    const record = read(join(dir, name));
    const permissions = permissionFiles.filter((file) => file.startsWith(record.trial.id + ".permission-"))
      .map((file) => read(join(dir, file)));
    const recorded = record.nativeCalls?.length ? record.nativeCalls : nativeCalls;
    const restored = record.trial.oversize && paths && !recorded?.some(call => call.agentId === record.agentId)
      ? providerCalls(record, paths.home, paths.workspace) : recorded;
    const row = analyze(record, permissions, children.filter(({ parentTrial }) => parentTrial === record.trial.id),
      manual[record.trial.id], restored);
    if (stage === "fallback") row.fallbackReview = fallbackReview[row.trial];
    return row;
  });
}

function proportion(rows, match, required, threshold) {
  const numerator = rows.filter(match).length;
  return { numerator, denominator: rows.length, required, threshold,
    status: rows.length < required ? "미검증" : numerator / rows.length >= threshold ? "충족" : "미충족" };
}

export function collect(root) {
  const stages = Object.fromEntries(["normal", "errors", "behavior", "fallback", "hook-error"].map((stage) => [stage, loadRows(root, stage)]));
  const providers = {};
  for (const provider of ["claude", "codex"]) {
    const behavior = stages.behavior.filter((row) => row.provider === provider && row.invalid.length === 0)
      .sort((a, b) => a.timing.startedAt.localeCompare(b.timing.startedAt));
    const leaders = behavior.filter((row) => row.group === "leader" && row.selection).slice(0, 20);
    const workers = behavior.filter((row) => row.group === "worker").slice(0, 20);
    const multipleAll = stages.behavior.filter(row => row.provider === provider && row.group === "multiple");
    const multipleValid = multipleAll.filter(row => !row.invalid.length);
    const multiplePublished = multipleValid.filter(row => row.actualQuestions.length > 0);
    const questions = behavior.filter((row) => row.group === "question").slice(0, 10);
    const fallbackAttempts = stages.fallback.filter(row => row.provider === provider && row.invalid.length === 0 && row.cards[0]?.handlerError);
    const fallback = fallbackAttempts.filter(hasForcedRetry)
      .sort((a, b) => a.timing.startedAt.localeCompare(b.timing.startedAt)).slice(0, 5);
    providers[provider] = {
      leader: proportion(leaders, (row) => row.cards.length > 0, 20, 0.7),
      worker: proportion(workers, (row) => row.cards.length === 0, 20, 0.9),
      multiple: { numerator: multiplePublished.filter(row => row.bundled).length, denominator: multiplePublished.length,
        unpublished: multipleValid.filter(row => !row.actualQuestions.length).length,
        invalid: multipleAll.filter(row => row.invalid.length).length,
        cases: multipleAll.map(({trial,expectedQuestions,actualQuestions,bundled})=>({trial,expectedQuestions,actualQuestions,bundled})) },
      questions: { applicable: questions.some(row => row.question) ? true : null,
        used: questions.filter((row) => row.question).length, total: questions.length,
        published: questions.filter((row) => row.cards.length > 0).length },
      inventory: stages.normal.filter(row => row.provider === provider && row.group === "inventory").map(row => row.inventory),
      normal: stages.normal.filter(row => row.provider === provider && ["valid", "lifecycle"].includes(row.group))
        .map(row => ({ trial: row.trial, sameInput: row.sameInput, invalid: row.invalid, tools: row.cards.map(({ name, success }) => ({name,success})) })),
      errors: stages.errors.filter(row => row.provider === provider && row.group === "invalid").map(row => ({trial:row.trial,case:row.case,verifiedError:row.verifiedError,providerRejected:row.providerRejected,invalid:row.invalid})),
      fallback: { attempted: fallback.length,
        withoutForcedRetry: fallbackAttempts.filter(row => !hasForcedRetry(row)).length,
        bothErrors: fallback.length,
        sameContent: fallback.filter(row => row.fallbackReview?.sameContent === true).length,
        requiresTranscriptReview: fallback.filter(row => !row.fallbackReview).map(row => row.trial) },
      delegations: behavior.filter((row) => row.delegated.length || row.delegatedPermissions || row.children.length).map((row) => row.trial),
    };
  }
  const summary = { providers, stages };
  save(join(root, "summary.json"), summary);
  return summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (!process.argv[2]) throw new Error("사용법: node scripts/collect.mjs <결과 디렉터리>");
  console.log(JSON.stringify(collect(resolve(process.argv[2])).providers, null, 2));
}


