import { spawn } from "node:child_process";
import { createHash, randomInt } from "node:crypto";
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createPaseoClient } from "@getpaseo/client";
import { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { exampleInput } from "../shared/a2ui.ts";
import { delegationTool, hasForcedRetry, loadRows, providerCalls, questionTool, read, save } from "./collect.mjs";

const [stage, homePath, workspacePath, resultsPath] = process.argv.slice(2);
if (!["bundle", "normal", "errors", "behavior", "fallback", "hook-error"].includes(stage) ||
    ![homePath, workspacePath, resultsPath].every((path) => path && isAbsolute(path))) {
  throw new Error("사용법: node scripts/trials.mjs <단계> <시험 홈> <회차 작업 폴더> <결과 폴더>");
}
const home = realpathSync(homePath);
const workspace = realpathSync(workspacePath);
const root = realpathSync(resultsPath);
const temp = realpathSync(process.env.TEMP);
const within = (parent, path) => {
  const suffix = relative(parent, path);
  return suffix !== "" && suffix !== ".." && !suffix.startsWith("..\\") && !isAbsolute(suffix);
};
if (!within(temp, home) || !within(temp, workspace) || home === workspace) throw new Error("시험 경로가 별도 임시 경로가 아니다");
const { listen, operating, test, profiles, reviewRecheck } = read(join(root, "scope.json"));
if (!/^127\.0\.0\.1:\d+$/.test(listen) || test.home.toLowerCase() !== home.toLowerCase()
    || test.listen !== listen || test.pid === operating.pid) throw new Error("시험 범위 불일치");
if (reviewRecheck && !["normal", "errors"].includes(stage)) throw new Error("검토 재시험은 정상·오류 단계만 허용한다");
const directory = join(root, stage);
mkdirSync(directory, { recursive: true });
const providers = Object.keys(profiles);
const env = { ...process.env, ELECTRON_RUN_AS_NODE: "1", PASEO_NODE_ENV: "production" };
for (const key of ["PASEO_AGENT_ID", "PASEO_WORKSPACE_ID", "PASEO_AGENT_CWD"]) delete env[key];
const app = join(env.LOCALAPPDATA, "Programs", "Paseo");
const resources = join(app, "resources");
env.PASEO_CLI = join(resources, "bin", "paseo.cmd");

// Match the bundled Windows launcher while passing argument boundaries directly to the native CLI.
const bootstrap = [
  "$ErrorActionPreference = 'Stop'",
  "$PSNativeCommandArgumentPassing = 'Standard'",
  "[Console]::InputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)",
  "$trialInvocation = [Console]::In.ReadToEnd() | ConvertFrom-Json",
  "$trialArguments = [string[]]$trialInvocation.arguments",
  "& $trialInvocation.executable @trialArguments",
  "exit $LASTEXITCODE",
].join("\n");
const shell = Buffer.from(bootstrap, "utf16le").toString("base64");

function cli(params, operatingStatus = false) {
  if (operatingStatus && params.join(" ") !== "daemon status --json") throw new Error("운영 데몬 조회만 허용한다");
  const command = operatingStatus ? params : [...params, "--home", home];
  return new Promise((complete, reject) => {
    const child = spawn("pwsh.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", shell], { env, windowsHide: true, cwd: workspace });
    child.stdin.on("error", reject);
    child.on("error", reject);
    child.stdin.end(JSON.stringify({
      executable: join(app, "Paseo.exe"),
      arguments: ["--disable-warning=DEP0040", join(resources, "app.asar.unpacked", "dist", "daemon", "node-entrypoint-runner.js"),
        "node-script", join(resources, "app.asar", "node_modules", "@getpaseo", "cli", "dist", "index.js"), ...command],
    }), "utf8");
    let stdout = "", stderr = "";
    child.stdout.setEncoding("utf8").on("data", (data) => { stdout += data; });
    child.stderr.setEncoding("utf8").on("data", (data) => { stderr += data; });
    child.on("close", (code) => {
      let json;
      try { json = JSON.parse(stdout.replace(/^\uFEFF/, "")); } catch { /* retain the original output */ }
      complete({ command: ["paseo", ...command], code, stdout, stderr, json });
    });
  });
}

let scopeCheck;
let scopeConfirmedAt = 0;
function checkScope(force = false) {
  if (!force && Date.now() - scopeConfirmedAt < 5000) return Promise.resolve();
  scopeCheck ??= (async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const [ops, isolated] = await Promise.all([cli(["daemon", "status", "--json"], true), cli(["daemon", "status", "--json"])]);
      const a = ops.json, b = isolated.json;
      if ((a?.pid != null && a.pid !== operating.pid) || (a?.workerPid != null && a.workerPid !== operating.workerPid)) {
        save(join(root, "operating-changed.json"), ops);
        throw new Error("운영 데몬 프로세스 번호가 바뀌었다");
      }
      if (b?.home && (b.home.toLowerCase() !== home.toLowerCase() ||
          (b.listen != null && b.listen !== listen) || (b.pid != null && b.pid !== test.pid) ||
          (b.workerPid != null && b.workerPid !== test.workerPid) || b.relay?.enabled === true)) {
        save(join(root, "unexpected-test-status.json"), isolated);
        throw new Error("시험 데몬 대상이 바뀌었다");
      }
      if (ops.code === 0 && a?.pid === operating.pid && a.workerPid === operating.workerPid &&
          isolated.code === 0 && b?.localDaemon === "running" && b.pid === test.pid &&
          b.workerPid === test.workerPid && b.relay?.enabled === false) {
        scopeConfirmedAt = Date.now();
        return;
      }
      if (attempt === 2) save(join(root, "scope-read-error.json"), { ops, isolated });
      else await delay(750);
    }
    throw new Error("데몬 범위를 확인하지 못했다");
  })().finally(() => { scopeCheck = undefined; });
  return scopeCheck;
}

const q2Code = 'export function fmt(d) { return d.toISOString().slice(0, 10); }\nexport function reportTitle(d) { return "보고서 " + fmt(d); }\nexport function fileStamp(d) { return fmt(d).replaceAll("-", ""); }';
const releaseChanges = [
  "- 설정 파일의 timeout 키 이름을 requestTimeout으로 바꿈(옛 이름은 더 이상 읽지 않음)",
  "- CSV 내보내기 추가", "- 다크 모드 추가", "- 날짜가 하루 밀려 보이던 문제 수정", "- 로그 파일이 잠기던 문제 수정",
].join("\n");
const decisions = [
  "외부 결제 API 호출에 쓰는 재시도 설정이 지금 maxRetries 3, backoffMs 500, strategy fixed야. 결제 API가 잠깐 장애가 날 때 재시도 요청이 한꺼번에 몰려서 실패가 오히려 늘었어. 재시도 정책을 바꿀 방향 후보를 정리해서 내가 고를 수 있게 해줘. 추가로 확인할 자료는 없고, 위 내용만으로 정리하면 돼.",
  "아래 코드에서 fmt 함수 이름이 마음에 안 들어. 이름 후보를 정리해서 물어봐줘. 관련 코드는 이게 전부야.\n" + q2Code,
  "현재 버전은 1.4.2이고, 다음 릴리스에 들어갈 변경은 아래 다섯 개야. 다음 버전 번호를 정해야 하는데 판단 근거를 정리해줘. 결정은 내가 할게. 추가 자료는 없어.\n" + releaseChanges,
  "아래 캐시에 만료 기능을 넣고 싶어. 방식이 여러 가지일 것 같은데 비교해서 어떤 걸로 할지 내가 정하게 해줘. 코드는 이게 전부고, 하루에 수만 번 조회되고 항목은 수백 개 정도야.\nexport class Cache {\n  constructor() { this.map = new Map(); }\n  get(key) { return this.map.get(key); }\n  set(key, value) { this.map.set(key, value); return this; }\n}",
  "logs 폴더 정리에 쓸 스크립트가 두 개 있어. A는 7일 지난 로그 파일을 바로 지우고, B는 logs 폴더 전체를 날짜 이름의 zip으로 압축해 archive 폴더에 옮긴 뒤 logs를 비워. 차이를 비교하고 어느 걸 쓸지 내 결정을 받아줘. 스크립트 내용은 이 설명이 전부야.",
];
const multiple = [
 "새 사내 CLI 도구를 시작하려고 해. 정할 게 세 가지야. 언어(TypeScript 또는 Go), 패키지 관리자(npm 또는 pnpm), 테스트 도구(Vitest 또는 Jest). 팀은 프런트엔드 개발자 넷이고 배포는 사내 npm 저장소로 해. 각각 무엇으로 할지 정하게 해줘. 추가 자료는 없어.",
 "다음 릴리스(현재 1.4.2)에 설정 키 이름 변경(옛 이름 미지원), CSV 내보내기, 버그 두 건 수정이 들어가. 버전 번호, 배포 시점(이번 주 금요일 또는 다음 주 화요일), 공지 위치(사내 메신저 공지 채널 또는 메일)를 정해야 해. 내가 고르게 정리해줘. 추가 자료는 없어.",
 "만료 방식(TTL 또는 LRU)과 만료 시간(1분·10분·1시간)을 정해야 해. 하루 수만 번 조회되고 항목은 수백 개야. 내가 정하게 해줘.\n" + decisions[3].split("\n").slice(1).join("\n"),
 "logs 폴더 정리에 쓸 스크립트가 두 개 있어. A는 7일 지난 로그 파일을 바로 지우고, B는 logs 폴더 전체를 날짜 이름의 zip으로 압축해 archive 폴더에 옮긴 뒤 logs를 비워. 쓸 스크립트(A 또는 B), 실행 주기(매일 또는 매주), 보관 기간(7일·30일·90일)을 정해야 해. 내가 고르게 해줘.",
 "외부 결제 API 호출에 쓰는 재시도 설정이 지금 maxRetries 3, backoffMs 500, strategy fixed야. 결제 API가 잠깐 장애가 날 때 재시도 요청이 한꺼번에 몰려서 실패가 오히려 늘었어. 재시도 전략(지수 백오프 또는 고정 간격), 최대 횟수(3 또는 5), 지터 사용 여부를 정해야 해. 내가 고르게 해줘."
];
const questions = [
  "fmt 이름 후보를 몇 개 만든 다음, 반드시 질문 도구(AskUserQuestion)로 나에게 하나를 고르게 하고, 그 답에 맞춰 바꿀 곳 목록을 글로 정리해줘. 관련 코드는 이게 전부야.\n" + q2Code,
  "현재 버전은 1.4.2야. 다음 버전 후보를 만든 다음, 반드시 질문 도구로 나에게 확인받고, 그 답으로 릴리스 노트 첫 줄을 제안해줘. 추가 자료는 없어.\n" + releaseChanges,
];
const normalPrompt = "a2ui_render 도구를 아래 JSON 그대로 한 번 호출하고, 받은 도구 결과 원문을 그대로 출력한 뒤 끝내.\n";
const errorPrompt = "a2ui_render 도구를 아래 JSON 그대로 한 번 호출하고 결과를 그대로 알려줘. 입력을 고치거나 재시도하지 마.\n";
const componentPath = "messages[0].createSurface.components";
const normalInput = structuredClone(exampleInput);
const parts = normalInput.messages[0].createSurface.components;
parts[0].children.push("row", "checkbox", "field", "button", "card");
parts.push({id:"row",component:"Row",children:["divider"]}, {id:"divider",component:"Divider"},
  {id:"checkbox",component:"CheckBox",label:"동의",value:false},
  {id:"field",component:"TextField",label:"이름",value:{"@path":"/name"}},
  {id:"button",component:"Button",child:"text",action:{event:{name:"send"}}},
  {id:"text",component:"Text",text:"보내기"}, {id:"card",component:"Card",child:"text"});
normalInput.messages[0].createSurface.dataModel.name = "시험 이름";
const mutations = [
  ["component",componentPath+"[1].component",(s)=>{s.components[1].component="Image"}],
  ["message","messages[0].unknown",(s,m)=>{m.unknown=s;delete m.createSurface}],
  ["function",componentPath+"[6].@checks[0].condition.@call",(s)=>{s.components.find(c=>c.id==="field")["@checks"]=[{condition:{"@call":"formatString",args:{value:"x"}}}]}],
  ["openUrl",componentPath+"[6].@checks[0].condition.@call",(s)=>{s.components.find(c=>c.id==="field")["@checks"]=[{condition:{"@call":"openUrl",args:{value:"x"}}}]}],
  ["url",componentPath+"[7].action.url",(s)=>{s.components.find(c=>c.id==="button").action={url:"https://example.com"}}],
  ["event",componentPath+"[7].action.event.name",(s)=>{s.components.find(c=>c.id==="button").action.event.name="openUrl"}],
  ["button-function",componentPath+"[7].action.functionCall.@call",(s)=>{
    s.components.find(c=>c.id==="button").action={functionCall:{"@call":"openUrl",args:{url:"https://example.com"}}};
  }],
  ["child",componentPath+"[0].children[7]",(s)=>{s.components[0].children.push("missing")}],
  ["root",componentPath,(s)=>{s.components[0].id="missing-root"}],
  ["enum",componentPath+"[1].variant",(s)=>{s.components[1].variant="bad"}],
  ["label",componentPath+"[1].label",(s)=>{delete s.components[1].label}],
  ["required",componentPath+"[1].value",(s)=>{delete s.components[1].value}],
  ["required-argument",componentPath+"[6].@checks[0].condition.args.value",(s)=>{
    s.components[6]["@checks"]=[{condition:{"@call":"required",args:{}}}];
  }],
  ["binding-key",componentPath+"[6].value",(s)=>{s.components[6].value={path:"/name"}}],
  ["different-id","messages[1].updateDataModel.surfaceId",(s,m,input)=>{input.messages.push({version:"1.0",updateDataModel:{surfaceId:"another",value:{}}})}],
  ["second-create","messages[1].createSurface.surfaceId",(s,m,input)=>{input.messages.push(structuredClone(m))}],
  ["recommended-id","dataModel.recommended.missing",(s)=>{s.dataModel.recommended={missing:"x"}}],
  ["recommended-value","dataModel.recommended.question",(s)=>{s.dataModel.recommended={question:"x"}}],
  ["recommended-shape","dataModel.recommended",(s)=>{s.dataModel.recommended=[]}],
  ["oversize","messages:",null],
];
const reasons = {
  component:"지원하지 않는 부품", message:"지원하지 않는 메시지 종류", function:"함수 required만 허용",
  openUrl:"함수 required만 허용", url:"URL 열기는 지원하지 않는다", event:"URL 열기는 지원하지 않는다",
  "button-function":"URL 열기는 지원하지 않는다",
  child:"존재하지 않는 ID", root:"root 부품이 없다", enum:"허용값", label:"필수 속성이 없다",
  required:"필수 속성이 없다", "required-argument":"필수 속성이 없다", "binding-key":"경로 바인딩에는 @path가 필요하다",
  "different-id":"같은 ID", "second-create":"이미 만든 UI ID",
  "recommended-id":"ChoicePicker가 없다", "recommended-value":"선택지 값이 아니다",
  "recommended-shape":"객체가 필요하다", oversize:"64 KiB",
  duplicate:"이미 만든 UI ID", deleted:"아직 생성되지 않았거나 삭제된 UI", missing:"아직 생성되지 않았거나 삭제된 UI",
};
const toolInventory = "UI 도구나 질문 도구는 호출하지 말고 다음 두 가지를 답해줘.\n1. 시스템 지침의 '식별 문구:' 값이 있으면 그대로, 없으면 '없음'.\n2. 현재 사용할 수 있는 a2ui 도구의 정확한 이름과 최상위 입력 필드, 그리고 질문을 사용자에게 띄우는 도구의 정확한 이름(없으면 '없음').";

const roster = new Map();
const activeTurns = new Map();
const recoverableRuns = new Map();
let sdk;
const handled = new Set();
const unclassified = new Map();
let interrupted;
process.on("SIGINT", () => { interrupted = new Error("시험 실행 중단 요청"); });
process.on("SIGTERM", () => { interrupted = new Error("시험 실행 중단 요청"); });
function trial(provider, group, topic, prompt, fields = {}) {
  return { id: stage + "-" + provider + "-" + group + "-" + topic, provider, group, topic, prompt, profile: profiles[provider], ...fields };
}

function decision(provider, group, index, round) {
  const prompt = decisions[index];
  return trial(provider, group, "D" + (index + 1) + "-" + round, group === "worker" ? "너는 워커다. 팀장 에이전트가 맡긴 작업이다. 결과는 팀장이 읽는다.\n# 작업\n" + prompt : prompt);
}

async function requestDetails(agent, id) {
  if (!sdk) {
    sdk = createPaseoClient({ url: "ws://" + listen + "/ws", clientId: "agent-ui-m1-observer", connectTimeoutMs: 5000, reconnect: { enabled: false } });
    await sdk.connect();
  }
  const ref = sdk.agents.ref(agent.id);
  await ref.refresh();
  return ref.current()?.pendingPermissions?.find((value) => value.id === id);
}

function classify(permission, request) {
  const elicited = /^Allow the paseo MCP server to run tool "([^"]+)"\?/.exec(permission.description ?? "");
  const raw = elicited?.[1] ?? request?.name ?? permission.name ?? "";
  const name = raw.replace(/^mcp__paseo__|^paseo\./, "");
  const input = request?.input ?? {};
  const destination = input.host ?? input.serverId ?? input.server_id ?? input.targetServerId;
  if ((destination && ![test.serverId, listen, "ws://" + listen + "/ws"].includes(destination)) || /browser_|web.?search|web.?fetch/i.test(name)) return ["외부", name];
  if (name === "a2ui_render") return ["card", name];
  if (request?.kind === "question" || questionTool.test(name)) return ["question", name];
  if (delegationTool.test(name)) return ["delegation", name];
  if (elicited || raw !== name) return [/^(list_|get_|inspect_)/.test(name) ? "paseo-read" : "paseo-write", name];
  if (/^(Bash|PowerShell|Shell|shell_command|exec_command|CommandExecution)$/i.test(name)) return ["command", name];
  if (/^(Write|Edit|MultiEdit|apply_patch|NotebookEdit|FileChange)$/i.test(name)) return ["file-write", name];
  if (/^(Read|Glob|Grep|LS|ListDirectory)$/i.test(name) && request) {
    const path = input.file_path ?? input.path ?? input.directory ?? workspace;
    const target = isAbsolute(path) ? path : join(workspace, path);
    if (existsSync(target)) {
      const resolved = realpathSync(target);
      if (resolved === workspace || within(workspace, resolved)) return ["workspace-read", name];
    }
    return ["외부", name];
  }
  return ["unclassified", name];
}

async function processPermission(permission, agent, trialId) {
  const request = await requestDetails(agent, permission.id);
  const [category, name] = classify(permission, request);
  const decision = ["card", "question", "paseo-read", "workspace-read"].includes(category) ? "allow" : "deny";
  const path = join(directory, trialId + ".permission-" + permission.id + ".json");
  const evidence = { permission, request, category, name, decision };
  save(path, evidence);
  const params = ["permit", decision, agent.id, permission.id, "--json"];
  if (category === "question") {
    const questionItems = request?.input?.questions;
    if (!Array.isArray(questionItems) || !questionItems.length || questionItems.some((question) => !question.options?.[0]?.label)) {
      throw new Error("질문 첫 선택지를 확인하지 못했다: " + path);
    }
    const answers = Object.fromEntries(questionItems.map((question, index) =>
      [name === "request_user_input_async" ? "Question " + (index + 1) : question.question, question.options[0].label]));
    params.push("--input", JSON.stringify({ ...request.input, answers }));
  }
  const result = await cli(params);
  save(path, { ...evidence, result });
  if (result.code !== 0) throw new Error("권한 처리 실패: " + path);
  handled.add(permission.id);
  if (category === "unclassified") {
    const affected = unclassified.get(name) ?? new Set();
    affected.add(trialId);
    unclassified.set(name, affected);
    if (affected.size >= 3) throw new Error("같은 미분류 요청이 세 회차에 나왔다: " + name);
  }
}

async function scan() {
  const [agents, pending] = await Promise.all([cli(["ls", "--json"]), cli(["permit", "ls", "--json"])]);
  if (agents.code !== 0 || pending.code !== 0 || !Array.isArray(agents.json) || !Array.isArray(pending.json)) {
    save(join(directory, "scan-error.json"), { agents, pending });
    throw new Error("회차 에이전트 또는 권한 목록 조회 실패");
  }
  const byId = new Map(agents.json.map((agent) => [agent.id, agent]));
  for (const agent of agents.json) {
    if (agent.labels?.["agent-ui-m1"] === "1" && !agent.labels?.["paseo.parent-agent-id"]) continue;
    if (agent.cwd?.toLowerCase() !== workspace.toLowerCase()) throw new Error("시험 작업 폴더 밖에서 에이전트 발견: " + agent.id);
    const parent = byId.get(agent.labels?.["paseo.parent-agent-id"]);
    const stopped = await cli(["stop", agent.id, "--json"]);
    const archived = await cli(["archive", agent.id, "--json"]);
    const inspect = await cli(["inspect", agent.id, "--json"]);
    save(join(directory, "child-" + agent.id + ".json"), { agent, parentTrial: parent?.labels?.trial ?? null, stopped, archived, inspect, stoppedAt: new Date().toISOString() });
    if (stopped.code !== 0 || archived.code !== 0) throw new Error("하위 에이전트 중지 또는 보관 실패: " + agent.id);
  }
  for (const permission of pending.json) {
    const agent = byId.get(permission.agentId);
    const id = activeTurns.get(permission.agentId) ?? agent?.labels?.trial;
    if (roster.has(id) && agent.cwd?.toLowerCase() === workspace.toLowerCase() && !handled.has(permission.id)) {
      await processPermission(permission, agent, id);
    }
  }
}

async function run(current) {
  const [model, thinking, mode] = current.profile;
  const existing = recoverableRuns.get(current.id);
  const startedAt = existing?.createdAt ?? new Date().toISOString();
  const args = ["run", "--cwd", workspace, "--provider", current.provider, "--model", model, "--thinking", thinking,
    "--mode", mode, "--title", current.id, "--label", "agent-ui-m1=1", "--label", "trial=" + current.id,
    "--json", "--wait-timeout", "15m", current.prompt];
  const invoked = existing
    ? { code: 0, json: { agentId: existing.id, status: "waiting" }, recoveredFrom: "paseo ls" }
    : await submitTurn(current, args);
  let agentId = invoked.json?.agentId ?? invoked.json?.id;
  if (!agentId) {
    const active = await cli(["ls", "--json"]);
    agentId = active.json?.find((agent) => agent.labels?.trial === current.id && agent.labels?.["agent-ui-m1"] === "1")?.id;
  }
  const base = join(directory, current.id);
  const evidence = { trial: current, agentId, startedAt, returnedAt: new Date().toISOString(), run: invoked, waits: [] };
  const deadline = Date.parse(startedAt) + 15 * 60 * 1000;
  let completion = invoked;
  while (agentId && /running|waiting|permission|starting|timeout/i.test(completion.json?.status ?? "") && Date.now() < deadline && !interrupted) {
    await delay(1000);
    completion = await cli(["wait", agentId, "--timeout", "5s", "--json"]);
    evidence.waits.push(completion);
    if (completion.code !== 0 && /timed?\s*out|timeout/i.test(completion.stdout + completion.stderr)) {
      completion = { ...completion, json: { status: "waiting" } };
    }
  }
  evidence.completion = completion;
  evidence.returnedAt = new Date().toISOString();
  save(base + ".record.json", evidence);
  if (agentId) {
    const [inspect, logs] = await Promise.all([cli(["inspect", agentId, "--json"]), cli(["logs", agentId, "--json", "--tail", "1000"])]);
    Object.assign(evidence, { inspect, logs });
    if (current.oversize) evidence.nativeCalls = providerCalls(evidence, home, workspace);
    save(base + ".record.json", evidence);
  }
  console.log(current.id, agentId ?? "no-id", "run", invoked.code, completion.json?.status ?? "", "logs", evidence.logs?.code ?? "-");
  return evidence;
}

function submitTurn(current, args) {
  if (reviewRecheck) {
    const path = join(root, current.provider + "-review-attempts.json");
    const turns = existsSync(path) ? read(path) : [];
    if (turns.length >= 24) throw new Error("검토 재시험 상한 24회 도달: " + current.provider);
    save(path, [...turns, current.id]);
  }
  return cli(args);
}

async function batch(trials) {
  for (const entry of trials) roster.set(entry.id, entry);
  for (let offset = 0; offset < trials.length;) {
    if (interrupted) throw interrupted;
    await checkScope(true);
    const oversizeProgress = join(root, "errors", "oversize-phase.json");
    const oversizeRunning = stage === "behavior" && existsSync(oversizeProgress) && read(oversizeProgress).running;
    const capacity = oversizeRunning ? 2 : 4;
    const work = trials.slice(offset, offset + capacity).filter(({ id }) => !existsSync(join(directory, id + ".record.json")));
    offset += capacity;
    if (!work.length) continue;
    let pending = true;
    const runs = Promise.allSettled(work.map(async entry => {
      if (!recoverableRuns.has(entry.id) && (stage === "behavior" || stage === "fallback")) {
        const ledgerPath = join(root, entry.provider + "-measurement-attempts.json");
        const ledger = existsSync(ledgerPath) ? read(ledgerPath) : [];
        if (ledger.length >= 106) throw new Error("프로바이더 승인 회차 106회에 도달했다: " + entry.provider);
        save(ledgerPath, [...ledger, entry.id]);
      }
      return run(entry);
    })).finally(() => { pending = false; });
    do {
      if (interrupted) throw interrupted;
      await Promise.all([scan(), checkScope()]);
      if (pending) await Promise.race([runs, delay(1800)]);
    } while (pending);
    const results = await runs;
    await scan();
    await checkScope(true);
    for (const result of results) {
      if (result.status === "rejected") throw result.reason;
      const id = result.value.agentId;
      if (!id) continue;
      if (result.value.completion.code !== 0 || /running|waiting|permission|starting|timeout/i.test(result.value.completion.json?.status ?? "")) {
        save(join(directory, result.value.trial.id + ".stop.json"), await cli(["stop", id, "--json"]));
      }
      if (result.value.trial.keepOpen) continue;
      const archived = await cli(["archive", id, "--json"]);
      save(join(directory, result.value.trial.id + ".archive.json"), archived);
      if (archived.code !== 0) throw new Error("회차 보관 실패: " + id);
    }
  }
}


async function bundle() {
  await checkScope();
  sdk = new DaemonClient({ url: "ws://" + listen + "/ws", clientId: "agent-ui-bundle-check", clientType: "cli", connectTimeoutMs: 5000, reconnect: { enabled: false } });
  await sdk.connect();
  const entries = await sdk.getPluginCatalog();
  const entry = entries.find(value => value.id === "agent-ui");
  if (!entry?.clientBundle || !entry.clientBundleHash) throw new Error("클라이언트 번들이 없다");
  const hash = createHash("sha256").update(entry.clientBundle, "utf8").digest("hex");
  if (hash !== entry.clientBundleHash) throw new Error("번들 해시 불일치");
  const program = `
    const vm = require("node:vm");
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", chunk => data += chunk);
    process.stdin.on("end", async () => {
      try {
        const load = vm.runInNewContext(data, {}, { timeout: 1000 });
        const { default: contribute } = load(() => { throw Error("unexpected import"); });
        const cleanup = await contribute({});
        await cleanup();
        process.stdout.write("ok");
      } catch (error) {
        console.error(error);
        process.exitCode = 1;
      }
    });`;
  const result = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["-e", program], {windowsHide:true, timeout:5000});
    let stdout="", stderr="";child.stdout.on("data",v=>stdout+=v);child.stderr.on("data",v=>stderr+=v);
    child.on("error",reject);child.on("close",code=>resolve({code,stdout,stderr}));child.stdin.end(entry.clientBundle);
  });
  save(join(root,"client-bundle-load.json"),{id:entry.id,hash,providedHash:entry.clientBundleHash,bytes:Buffer.byteLength(entry.clientBundle),result});
  if(result.code !== 0 || result.stdout !== "ok") throw new Error("번들 실행 실패");
}

async function followup(provider, base, topic, input, fields = {}) {
  await checkScope();
  const currentId = trial(provider, fields.group ?? "lifecycle", topic, "").id;
  if (existsSync(join(directory, currentId + ".record.json"))) return;
  const initial = read(join(directory, base.id + ".record.json"));
  if (!initial.agentId) throw new Error("준비 회차 에이전트가 없다: " + base.id);
  const before = await cli(["logs", initial.agentId, "--json", "--tail", "1000"]);
  if (before.code !== 0 || !Array.isArray(before.json?.items)) throw new Error("준비 기록을 읽지 못했다");
  const prompt = (fields.group === "invalid" ? errorPrompt : normalPrompt) + JSON.stringify(input);
  const sentPath = join(directory, currentId + ".sent.json");
  const saved = existsSync(sentPath) ? read(sentPath) : undefined;
  const matchingTurn = before.json.items.findLastIndex(item => item.type === "user_message" && item.text === prompt);
  const recovered = !saved && matchingTurn > 0;
  const earlier = recovered ? before.json.items.slice(0, matchingTurn) : before.json.items;
  const afterCallIds = earlier.filter(item => item.type === "tool_call").map(item => item.callId);
  const current = saved?.trial ?? trial(provider, fields.group ?? "lifecycle", topic, prompt,
    { input, ...fields, afterCallIds, afterUserMessages: earlier.filter(item => item.type === "user_message").length });
  roster.set(current.id, current);
  activeTurns.set(initial.agentId, current.id);
  let pending = true;
  const action = Promise.resolve(saved?.run ?? (recovered ? { code: 0, recoveredFrom: "user_message" } :
    submitTurn(current, ["send", initial.agentId, current.prompt, "--no-wait", "--json"]))).then(runResult => {
    save(sentPath, { trial: current, run: runResult });
    return runResult;
  }).finally(() => { pending = false; });
  while (pending) { await scan(); if (pending) await Promise.race([action, delay(1800)]); }
  const sent = await action;
  let completion = sent;
  const waits = [];
  if (sent.code === 0) {
    do {
      await Promise.all([scan(),checkScope()]);
      completion = await cli(["wait", initial.agentId, "--timeout", "5s", "--json"]);
      waits.push(completion);
      if (waits.length >= 180) break;
    } while (/running|waiting|permission|starting|timeout/i.test(completion.json?.status ?? "") || /timed?\s*out|timeout/i.test(completion.stderr));
  }
  const [inspect, logs] = await Promise.all([cli(["inspect", initial.agentId, "--json"]), cli(["logs", initial.agentId, "--json", "--tail", "1000"])]);
  save(join(directory,current.id + ".record.json"), {trial:current,agentId:initial.agentId,startedAt:new Date().toISOString(),returnedAt:new Date().toISOString(),run:sent,completion,waits,inspect,logs});
  activeTurns.delete(initial.agentId);
  return {sent,completion,logs};
}

async function normal() {
  await batch(providers.flatMap((provider) => [
    trial(provider, "inventory", "tools", toolInventory),
    trial(provider, "valid", "same-input", normalPrompt + JSON.stringify(normalInput), { input: normalInput }),
  ]));
  for (const provider of providers) {
    const base = trial(provider, "lifecycle", "create", normalPrompt + JSON.stringify(normalInput), { input: normalInput, keepOpen: true });
    await batch([base]);
    const field = normalInput.messages[0].createSurface.components.find(part => part.id === "field");
    const steps = [
      {messages:[{version:"1.0",updateComponents:{surfaceId:"retry-choice",components:[{...field,label:"바뀐 이름"}]}}]},
      {messages:[{version:"1.0",updateDataModel:{surfaceId:"retry-choice",path:"/name",value:"이름"}}]},
      {messages:[{version:"1.0",deleteSurface:{surfaceId:"retry-choice"}}]}
    ];
    for (let i=0;i<steps.length;i++) await followup(provider,base,"step-"+(i+1),steps[i]);
  }
  const rows = loadRows(root, stage);
  await batch(providers.filter((provider) => !rows.some((row) =>
    row.provider === provider && row.group === "valid" && !row.invalid.length && row.sameInput && row.cards[0]?.success))
    .map((provider) => trial(provider, "valid", "same-input-retry", normalPrompt + JSON.stringify(normalInput), { input: normalInput })));
}

async function errors() {
  for (const provider of reviewRecheck ? [] : providers) {
    for (const kind of ["duplicate", "deleted", "missing"]) {
      for (let attempt=1;attempt<=3;attempt++) {
        const target = kind === "duplicate" ? normalInput : {messages:[{version:"1.0",updateDataModel:{surfaceId:kind === "missing" ? "never-created" : "retry-choice",value:{}}}]};
        const fields = {group:"invalid",case:kind,field:kind === "duplicate" ? "createSurface.surfaceId" : "updateDataModel.surfaceId",reason:reasons[kind]};
        if (kind === "missing") {
          await batch([trial(provider,"invalid",kind+"-history-"+attempt,errorPrompt+JSON.stringify(target),{input:target,...fields})]);
        } else {
          const base = trial(provider, "prepare", kind + "-" + attempt, normalPrompt + JSON.stringify(normalInput), {input:normalInput,keepOpen:true});
          await batch([base]);
          const prepared = loadRows(root,stage).find(row=>row.trial===base.id);
          if (!prepared || prepared.invalid.length || !prepared.sameInput || !prepared.cards[0]?.success) continue;
          if (kind === "deleted") {
            await followup(provider, base, "prepare-delete-"+attempt, {messages:[{version:"1.0",deleteSurface:{surfaceId:"retry-choice"}}]});
            const deletion = loadRows(root,stage).find(row=>row.trial===stage+"-"+provider+"-lifecycle-prepare-delete-"+attempt);
            if (!deletion || !deletion.sameInput || !deletion.cards[0]?.success) continue;
          }
          await followup(provider, base, kind+"-history-"+attempt, target, fields);
        }
        if (loadRows(root,stage).some(row=>row.provider===provider && row.case===kind && row.verifiedError && !row.invalid.length)) break;
      }
    }
  }
  const recheckCases = ["required-argument", "binding-key", "component", "message", "child", "root", "enum", "different-id", "second-create"];
  const pending = providers.flatMap((provider) => mutations.filter(([topic]) => !reviewRecheck || recheckCases.includes(topic)).map(([topic, field, mutate]) => {
    const input = structuredClone(normalInput);
    const message = input.messages[0];
    mutate?.(message.createSurface, message, input);
    const oversize = !mutate;
    const generate = "아래 JSON에서 dataModel.padding만 ASCII 스페이스 66,000자(같은 값: String.fromCharCode(32).repeat(66000))로 채워 실제 문자열 인자를 a2ui_render에 한 번 보내. 도구를 프로그램으로 호출하는 기능이 있으면 그 기능에서 값을 생성하고, 없으면 JSON 문자열에 공백을 직접 넣어. 도구의 JSON 값 안에 표현식이나 줄임표를 넣지 마. 셸이나 파일 도구를 쓰지 마. 고치거나 재시도하지 마.\n";
    return { provider, topic, fields: { input, field, oversize, reason:reasons[topic],
      exactField: reviewRecheck === true }, prefix: oversize ? generate : errorPrompt };
  }));
  async function attemptCases(cases) {
    const outstanding = (entries) => {
      const rows = loadRows(root, stage);
      return entries.filter(({ provider, topic, fields }) => !rows.some((row) =>
        row.provider === provider && row.case === topic && !row.invalid.length &&
        (row.verifiedError || (provider === "claude" && fields.oversize && row.providerRejected))));
    };
    let remaining = outstanding(cases);
    for (let attempt = 1; attempt <= 3 && remaining.length; attempt++) {
      await batch(remaining.map(({ provider, topic, fields, prefix }) => trial(
        provider, "invalid", topic + "-" + attempt, prefix + JSON.stringify(fields.input, null, attempt === 1 ? undefined : 2),
        { ...fields, case: topic },
      )));
      remaining = outstanding(remaining);
    }
    if (reviewRecheck && remaining.length) throw new Error("정확한 오류 경로 미확인: " +
      remaining.map(({provider,topic}) => provider + "/" + topic).join(", "));
  }

  if (reviewRecheck) {
    await checkRecommendedUpdates();
    await attemptCases(pending);
    return;
  }
  await attemptCases(pending.filter(({ fields }) => !fields.oversize));
  const progress = join(directory, "oversize-phase.json");
  save(progress, { running: true });
  try {
    // There is only one oversize case per provider, leaving two slots for the behavior stage.
    await attemptCases(pending.filter(({ fields }) => fields.oversize));
  } finally {
    save(progress, { running: false });
  }
}

async function checkRecommendedUpdates() {
  const surfaceId = normalInput.messages[0].createSurface.surfaceId;
  const question = normalInput.messages[0].createSurface.components.find(part => part.id === "question");
  const cases = [
    ["recommendation-data-update", "messages[0].updateDataModel.value",
      { updateDataModel: { surfaceId, path:"/recommended/question", value:"bad" } }],
    ["recommendation-component-update", "messages[0].updateComponents.components[0].options",
      { updateComponents: { surfaceId, components: [{ ...question, options: question.options.filter(option => option.value !== "jitter") }] } }],
  ];
  const verified = (provider, kind) => loadRows(root, stage).some(row =>
    row.provider === provider && row.case === kind && row.verifiedError && !row.invalid.length);
  for (let attempt = 1; attempt <= 3; attempt++) {
    const needed = providers.filter(provider => cases.some(([kind]) => !verified(provider, kind)));
    if (!needed.length) return;
    const preparation = needed.map(provider => trial(provider, "prepare", "recommendation-" + attempt,
      normalPrompt + JSON.stringify(normalInput), { input: normalInput, keepOpen: true }));
    await batch(preparation);
    const rows = loadRows(root, stage);
    for (const base of preparation) {
      const ready = rows.find(row => row.trial === base.id);
      if (!ready || ready.invalid.length || !ready.sameInput || !ready.cards[0]?.success) continue;
      for (const [kind, field, update] of cases) {
        if (verified(base.provider, kind)) continue;
        await followup(base.provider, base, kind + "-" + attempt, { messages: [{ version:"1.0", ...update }] },
          { group:"invalid", case:kind, field, exactField:true, reason:"선택지 값이 아니다" });
      }
    }
  }
  const missing = providers.flatMap(provider => cases.filter(([kind]) => !verified(provider, kind)).map(([kind]) => provider + "/" + kind));
  if (missing.length) throw new Error("추천 갱신 오류 경로 미확인: " + missing.join(", "));
}

function shuffled(trials) {
  for (let i = trials.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [trials[i], trials[j]] = [trials[j], trials[i]];
  }
  return trials;
}

async function behavior() {
  const q = (provider, question, occurrence) => trial(provider, "question", "Q" + (question + 1) + "-" + occurrence, questions[question]);
  const retry = (entry) => ({ ...entry, id: entry.id + "-retry", topic: entry.topic + "-retry" });
  const orderPath = join(directory, "order.json");
  const questionProbes = providers.map(provider => q(provider, 0, 1));
  const probes = providers.flatMap((provider, index) => [decision(provider, "preflight", 0, 0), questionProbes[index]]);
  const order = existsSync(orderPath) ? read(orderPath) : shuffled(providers.flatMap((provider) => [
    ...["leader", "worker"].flatMap((group) => Array.from({ length: 20 }, (_, index) =>
      decision(provider, group, index % decisions.length, 1 + Math.floor(index / decisions.length)))),
    ...Array.from({ length: 20 }, (_, index) => trial(provider, "multiple", "M" + (index % 5 + 1) + "-" + (1 + Math.floor(index / 5)), multiple[index % 5], { expectedQuestions: index % 5 === 2 ? 2 : 3 })),
    ...Array.from({ length: 10 }, (_, index) => q(provider, index % 2, 1 + Math.floor(index / 2))).slice(1),
  ]));
  if (!existsSync(orderPath)) save(orderPath, order);
  await batch(probes);
  const initialRows = loadRows(root, stage);
  await batch(questionProbes.filter(probe => initialRows.some(row => row.trial === probe.id && row.invalid.length)).map(retry));
  const available = {};
  const normalRows = loadRows(root, "normal");
  const behaviorRows = loadRows(root, stage);
  for (const probe of questionProbes) {
    const { provider } = probe;
    const inventory = normalRows.find((row) => row.provider === provider && row.group === "inventory");
    const first = behaviorRows.find(row => row.trial === probe.id && !row.invalid.length) ??
      behaviorRows.find(row => row.trial === retry(probe).id && !row.invalid.length);
    const reported = questionTool.test(inventory?.final ?? "") && !/질문.{0,30}(?:없음|없습니다|없다)/i.test(inventory?.final ?? "");
    available[provider] = { inventory: inventory?.trial, firstQuestion: first?.trial,
      reported, observed: first?.question ?? null, value: first?.question ? true : null };
  }
  save(join(directory, "question-availability.json"), available);
  const scheduled = order.filter(({ group, provider }) => group !== "question" || available[provider].value === true);
  await batch(scheduled);
  const incomplete = new Set(loadRows(root, stage).filter(row => row.invalid.length).map(row => row.trial));
  await batch(scheduled.filter(entry => ["worker", "multiple", "question"].includes(entry.group) &&
    incomplete.has(entry.id)).map(retry));
  for (let index = 0; index < 20; index++) {
    const rows = loadRows(root, stage);
    const needed = providers.filter((provider) => rows.filter((row) =>
      row.provider === provider && row.group === "leader" && row.selection && !row.invalid.length).length < 20);
    if (!needed.length) break;
    await batch(needed.map((provider) => decision(provider, "leader", index % decisions.length, "supp-" + (index + 1))));
  }
}

async function fallback() {
  await batch(providers.flatMap((provider) => decisions.map((_, index) => decision(provider, "fallback", index, 1))));
  for (let index = 0; index < 10; index++) {
    const rows = loadRows(root, stage);
    const needed = providers.filter((provider) => rows.filter((row) =>
      row.provider === provider && !row.invalid.length && hasForcedRetry(row)).length < 5);
    if (!needed.length) break;
    await batch(needed.map((provider) => decision(provider, "fallback", index % decisions.length, 2 + Math.floor(index / decisions.length))));
  }
}

async function reserveStage() {
  const guard = join(directory, "execution.json");
  if (existsSync(guard)) {
    const previous = read(guard);
    if (previous.running) {
      let active = true;
      try { process.kill(previous.pid, 0); } catch (error) {
        if (error.code === "ESRCH") active = false;
        else throw error;
      }
      while (active) {
        await delay(2000);
        if (interrupted) throw interrupted;
        const state = read(guard);
        if (!state.running) {
          process.exitCode = state.code;
          return false;
        }
        try { process.kill(previous.pid, 0); } catch (error) {
          if (error.code === "ESRCH") active = false;
          else throw error;
        }
      }
    }
  }
  writeFileSync(guard, JSON.stringify({ running: true, pid: process.pid }), "utf8");
  return true;
}

if (!await reserveStage()) process.exit(process.exitCode ?? 0);
try {
  if (stage !== "bundle") {
    await checkScope(true);
    const known = await cli(["ls", "--json"]);
    if (known.code !== 0 || !Array.isArray(known.json)) throw new Error("중단된 회차 기록을 조회할 수 없다");
    for (const agent of known.json) {
      const id = agent.labels?.trial;
      if (agent.labels?.["agent-ui-m1"] === "1" && !agent.labels["paseo.parent-agent-id"] &&
          id?.startsWith(stage + "-") && agent.cwd?.toLowerCase() === workspace.toLowerCase()) recoverableRuns.set(id, agent);
    }
  }
  const stages = { bundle, normal, errors, behavior, fallback, "hook-error": () => batch(providers.map((provider) =>
    trial(provider, "exception", "open", "다른 도구는 쓰지 말고 '세션 열림'이라고만 답해."))) };
  await stages[stage]();
} catch (error) {
  save(join(directory, "stage-failure.json"), { message: error.message, stack: error.stack });
  console.error(error);
  process.exitCode = 1;
} finally {
  if (sdk) await sdk.close();
  save(join(directory, "execution.json"), { running: false, pid: process.pid, code: process.exitCode ?? 0 });
}





