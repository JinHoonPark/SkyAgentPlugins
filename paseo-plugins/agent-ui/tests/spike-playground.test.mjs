import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import test from "node:test";
import contribute from "../index.server.ts";
import { extractSpikeExpress, extractSpikeUnsupported, spikeRepairPrompt } from "../shared/spike-playground.ts";
import { validatePreview } from "../shared/preview.ts";
import { formatBlockError } from "../shared/validate.ts";
import { action, clientRenderer, label } from "./fixtures/client-renderer.mjs";

test("SPIKE: extract either Express fence and validate the body", () => {
  for (const fence of ["a2ui-express", "ui"]) {
    const body = extractSpikeExpress("설명\n```" + fence + '\nsurface("spike")\nroot = Text("안녕")\n```');
    assert.equal(validatePreview(body).kind, "surface");
  }
  assert.throws(() => extractSpikeExpress("설명만"));
  assert.throws(() => extractSpikeExpress('```a2ui-express\n\n```'));
  const complete = '```a2ui-express\nsurface("spike")\nroot = Text("안녕")\n```';
  assert.throws(() => extractSpikeExpress(complete + "\n" + complete));
  assert.throws(() => extractSpikeExpress(complete + '\n```a2ui-express\nsurface("unfinished")'));
});

test("SPIKE: unsupported replies require the exact marker and at least one non-empty bullet", () => {
  assert.deepEqual(extractSpikeUnsupported("\nAGENT_UI_UNSUPPORTED\r\n- 이미지 표시\r\n- 마스크 그리기\n"), ["이미지 표시", "마스크 그리기"]);
  for (const answer of ["설명\nAGENT_UI_UNSUPPORTED\n- 이미지 표시", "AGENT_UI_UNSUPPORTED", "AGENT_UI_UNSUPPORTED\n- ",
    "AGENT_UI_UNSUPPORTED\n- 이미지 표시\n다른 설명", "AGENT_UI_UNSUPPORTED\n- 이미지 표시\n```a2ui-express\nsurface(\"spike\")\n```"])
    assert.equal(extractSpikeUnsupported(answer), undefined);
});

function assertPurposeFirst(request) {
  assert.match(request, /지원 불가로 판정하기 전에.*기존 부품 조합으로.*사용자의 목적을 이룰 수 있는지 먼저/);
  assert.match(request, /요청한 구현 방식 그대로는 불가능하더라도.*목적을 이룰 수 있으면 지원 불가 대신 그 조합/);
  assert.match(request, /동일한 weight의 Card 두 개를 Row에 배치하고, 같은 value=\$\/경로와 label\(질문\), 서로 다른 option/);
  assert.match(request, /목적 자체를 현재 카탈로그의 부품 조합으로 표현할 수 없을 때만/);
}

test("SPIKE: repair prompts must try existing compositions before declaring the user's purpose unsupported", () => {
  const request = spikeRepairPrompt(["Card 형식 오류"]);
  assertPurposeFirst(request);
  assert.match(request, /목적 자체를 현재 카탈로그의 부품 조합으로 표현할 수 없을 때만.*AGENT_UI_UNSUPPORTED 형식으로만 답하세요/);
});

test("SPIKE: two-input named composition expands before compilation and renders existing parts", () => {
  // Narrow prototype: only a root composition with two JSON string literal arguments.
  const source = 'surface("composition")\nroot = NoticePair("제목", "내용")';
  const literal = '"(?:[^"\\\\]|\\\\.)*"';
  const pattern = new RegExp("^root = NoticePair\\((" + literal + "), (" + literal + ")\\)$", "m");
  const expanded = source.replace(pattern, (_, title, detail) =>
    'root = Column(children=["title","detail"])\ntitle = Text(' + title + ')\ndetail = Text(' + detail + ')');
  assert.equal(validatePreview(source).kind, "error");
  assert.equal(validatePreview(expanded).kind, "surface");
  const app = clientRenderer("client/preview.tsx");
  const nodes = app.render(app.ExpressPreview, { body: expanded, colors: {} });
  assert.ok(nodes.includes("제목"));
  assert.ok(nodes.includes("내용"));
});

test("SPIKE: Playground needs only a prompt, uses the host default folder and reuses the agent", async () => {
  const handlers = new Map();
  const close = contribute({
    registerSettings: () => ({}), addHook: () => () => {}, on: () => () => {},
    handle(contract, handler) { handlers.set(contract.name, { contract, handler }); },
  });
  const requests = [];
  const folders = [];
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const agent = { id: "test-agent", async run(prompt) {
    requests.push(prompt);
    if (requests.length === 2) await pending;
    if (requests.length === 3) return { status: "idle", lastMessage:
      "AGENT_UI_UNSUPPORTED\r\n- 이미지 첨부\r\n- 이미지 표시\r\n- 마스크 그리기\r\n- 마스크 재전송" };
    if (requests.length >= 4 && requests.length <= 6) return { status: "idle", lastMessage: "설명만 있는 답변" };
    const content = requests.length === 2 ? "완료" : "수정 완료";
    return { status: "idle", lastMessage: '```a2ui-express\nsurface("spike")\nroot = Text("' + content + '")\n```' };
  } };
  const app = clientRenderer("client/gallery.tsx", {
    useSettings: () => ({ status: "loading" }),
    useRpc: ({ name }) => async input => {
      const { contract, handler } = handlers.get(name);
      const cwd = contract.output.parse(await handler(contract.input.parse(input)));
      folders.push(cwd);
      return cwd;
    },
    usePaseo: () => ({
      agents: {
        async create(options) { requests.push(options); return agent; },
        ref(id) { assert.equal(id, agent.id); return agent; }
      }
    }),
  });
  const colors = { foreground: "#eee", foregroundMuted: "#aaa", accent: "#4567ba", accentForeground: "#fff",
    surface0: "#111", surface1: "#222", surface2: "#333", border: "#555", statusWarning: "#fab123", statusDanger: "#f55" };
  const show = () => app.render(app.GalleryScreen, { host: { id: "local" }, theme: { colors } });
  action(show(), "Playground").props.onPress();
  let nodes = show();
  const input = label(nodes, "에이전트 지시문");
  assert.ok(nodes.indexOf(input) < nodes.indexOf(label(nodes, "Express 문장")));
  assert.ok(nodes.indexOf(input) < nodes.indexOf("미리보기"));
  assert.ok(!label(nodes, "시험 에이전트 작업 폴더"));
  assert.match(input.props.placeholder, /^예: /);
  assert.equal(input.props.placeholderTextColor, colors.foregroundMuted);
  assert.equal(input.props.style.backgroundColor, colors.surface0);
  assert.equal(input.props.style.borderWidth, 1);
  assert.ok(nodes.includes("지시문") && !nodes.includes("필수"));
  assert.ok(!nodes.some(node => typeof node === "string" && (node.startsWith("실행 모델") || node.includes("(시험)") ||
    node === "지시문을 입력하세요." || node.includes("원문이 새 문장으로 바뀝니다"))));
  assert.equal(action(nodes, "에이전트에게 지시").props.disabled, true);
  input.props.onChangeText("   ");
  assert.equal(action(show(), "에이전트에게 지시").props.disabled, true);
  label(show(), "에이전트 지시문").props.onChangeText("첫 요청");
  const button = action(show(), "에이전트에게 지시");
  const oldEditor = label(show(), "Express 문장");
  assert.equal(button.props.disabled, false);
  assert.equal(button.props.style({ pressed: false }).backgroundColor, colors.accent);
  const running = button.props.onPress();
  oldEditor.props.onChangeText('surface("stale")\nroot = Text("잠금 우회")');
  nodes = show();
  assert.equal(label(nodes, "Express 문장").props.value, "");
  assert.equal(label(nodes, "Express 문장").props.editable, false);
  assert.equal(action(nodes, "답변 대기 중…").props.disabled, true);
  finish();
  await running;
  assert.equal(requests[0].background, true);
  assert.equal(requests[0].config.provider, "codex/gpt-6.2-sol");
  assert.deepEqual(requests[0].metadata, { "agent-ui.playground": true });
  const defaultCwd = join(homedir(), ".paseo", "agent-ui-playground");
  assert.equal(requests[0].cwd, defaultCwd);
  assert.ok(isAbsolute(defaultCwd) && statSync(defaultCwd).isDirectory());
  assert.deepEqual(folders, [defaultCwd]);
  nodes = show();
  assert.equal(validatePreview(label(nodes, "Express 문장").props.value).kind, "surface");
  assert.equal(label(nodes, "Express 문장").props.editable, true);
  assert.ok(nodes.includes("완료"));
  assert.ok(nodes.some(node => typeof node === "string" && node.startsWith("완료:")));
  assert.ok(action(nodes, "템플릿으로 저장"));
  const previousBody = label(nodes, "Express 문장").props.value;
  label(nodes, "에이전트 지시문").props.onChangeText("이미지를 첨부하고 마스크를 그려 다시 보내는 UI");
  await action(show(), "같은 에이전트에게 수정 지시").props.onPress();
  nodes = show();
  const warning = "현재 카탈로그에서 지원하지 않는 기능입니다.\n- 이미지 첨부\n- 이미지 표시\n- 마스크 그리기\n- 마스크 재전송";
  assert.ok(nodes.includes(warning));
  assert.deepEqual([...handlers.keys()], ["send-reply", "playground-cwd"]);
  assert.deepEqual(folders, [defaultCwd]);
  assert.ok(nodes.some(node => node?.type === "Text" && node.props.children === warning && node.props.style.color === colors.statusWarning));
  assert.ok(nodes.some(node => node?.type === "Icon" && node.props.name === "AlertTriangle" && node.props.color === colors.statusWarning));
  assert.equal(label(nodes, "Express 문장").props.value, previousBody);
  assert.equal(label(nodes, "Express 문장").props.editable, true);
  assert.ok(nodes.includes("완료"));
  assert.ok(!nodes.some(node => typeof node === "string" && node.startsWith("완료:")));
  label(nodes, "에이전트 지시문").props.onChangeText("잘못된 답변 시험");
  await action(show(), "같은 에이전트에게 수정 지시").props.onPress();
  nodes = show();
  assert.ok(nodes.some(node => typeof node === "string" && node.includes("오류:") && node.includes("에이전트 답변에서 완결된 Express 블록 한 개를 찾지 못했습니다.")));
  assert.ok(!nodes.includes(warning));
  assert.equal(label(nodes, "Express 문장").props.value, previousBody);
  assert.equal(label(nodes, "Express 문장").props.editable, true);
  assert.ok(nodes.includes("완료"));
  label(show(), "에이전트 지시문").props.onChangeText("수정 요청");
  await action(show(), "같은 에이전트에게 수정 지시").props.onPress();
  assert.equal(requests.length, 7);
  assert.match(requests[6], /수정 요청/);
  for (const request of [requests[1], requests[2], requests[3], requests[6]]) {
    assert.match(request, /^도구나 파일을 사용하지 말고/);
    assertPurposeFirst(request);
    assert.match(request, /목적 자체를 현재 카탈로그의 부품 조합으로 표현할 수 없을 때만 Express 블록이나 대체 화면을 만들지 말고/);
    assert.match(request, /Express 블록이나 대체 화면을 만들지 말고/);
    assert.match(request, /AGENT_UI_UNSUPPORTED\n- /);
  }
  assert.deepEqual(folders, [defaultCwd]);
  nodes = show();
  assert.match(label(nodes, "Express 문장").props.value, /수정 완료/);
  assert.ok(nodes.includes("수정 완료"));
  assert.ok(!nodes.includes(warning));
  close();
});

const validBody = 'surface("repaired")\nroot = Text("수정 성공")\n';
const previousValidBody = 'surface("previous")\nroot = Text("기존 화면")\n';
const invalidCard = id => 'surface("' + id + '")\nroot = Card(children=["item"])\nitem = Text("잘못된 화면")\n';
const fence = body => "```a2ui-express\n" + body + "```";
const card1 = invalidCard("first"), card2 = invalidCard("second"), card3 = invalidCard("last");
const missing = "설명만 있는 답변";
const unsupported = "AGENT_UI_UNSUPPORTED\n- 이미지 표시";
for (const scenario of [
  { name: "invalid Express → valid", answers: [fence(card1), fence(validBody)], body: validBody },
  { name: "invalid Express → invalid Express → valid", answers: [fence(card1), fence(card2), fence(validBody)], body: validBody },
  { name: "three invalid Express replies", answers: [fence(card1), fence(card2), fence(card3)], body: card3 },
  { name: "missing block → valid", answers: [missing, fence(validBody)], body: validBody },
  { name: "unclosed block → missing block → missing block", answers: [fence(card1).slice(0, -3), missing, missing], body: previousValidBody, missing: true },
  { name: "repair replies unsupported", answers: [fence(card1), unsupported], body: previousValidBody, unsupported: true },
]) test("SPIKE auto-repair: " + scenario.name, async () => {
  const requests = [], refs = [], replies = [];
  const agent = { id: "repair-agent", run(message, options) {
    requests.push({ message, options });
    return new Promise(resolve => { replies.push(resolve); });
  } };
  let creations = 0;
  const app = clientRenderer("client/gallery.tsx", {
    useSettings: () => ({ status: "loading" }),
    useRpc: ({ name }) => async () => {
      assert.equal(name, "playground-cwd");
      return "test-cwd";
    },
    usePaseo: () => ({ agents: {
      async create() { creations++; return agent; },
      ref(id) { refs.push(id); assert.equal(id, agent.id); return agent; },
    } }),
  });
  const show = () => app.render(app.GalleryScreen, { host: { id: "local" }, theme: { colors: {} } });
  action(show(), "Playground").props.onPress();
  label(show(), "Express 문장").props.onChangeText(previousValidBody);
  label(show(), "에이전트 지시문").props.onChangeText("화면 생성");
  const running = action(show(), "에이전트에게 지시").props.onPress();
  for (let i = 0; i < scenario.answers.length; i++) {
    await new Promise(resolve => setImmediate(resolve));
    const nodes = show();
    assert.equal(requests.length, i + 1);
    assert.equal(label(nodes, "Express 문장").props.value, previousValidBody);
    assert.equal(label(nodes, "Express 문장").props.editable, false);
    assert.equal(action(nodes, "답변 대기 중…").props.disabled, true);
    assert.ok(!nodes.some(node => typeof node === "string" && /검증 오류|오류:|완료:/.test(node)));
    if (i > 0) {
      const previous = scenario.answers[i - 1];
      const request = requests[i].message;
      assertPurposeFirst(request);
      assert.match(request, /전체 수정본을 a2ui-express 코드 펜스 한 개/);
      if (previous.endsWith("```")) {
        const errors = validatePreview(extractSpikeExpress(previous)).errors;
        assert.ok(errors.length);
        for (const error of errors) assert.ok(request.includes(formatBlockError(error)), request);
      } else {
        assert.match(request, /완결된 Express 블록 한 개를 찾지 못했습니다/);
      }
    }
    replies[i]({ status: "idle", lastMessage: scenario.answers[i] });
  }
  await running;
  assert.equal(creations, 1);
  assert.deepEqual(refs, Array(scenario.answers.length - 1).fill(agent.id));
  assert.equal(requests.length, scenario.answers.length);
  const nodes = show();
  assert.equal(label(nodes, "Express 문장").props.value, scenario.body);
  assert.equal(label(nodes, "Express 문장").props.editable, true);
  assert.equal(action(nodes, "같은 에이전트에게 수정 지시").props.disabled, false);
  if (scenario.missing) {
    assert.ok(nodes.some(node => typeof node === "string" && node.startsWith("오류: 에이전트 답변에서 완결된 Express 블록 한 개")));
  } else if (scenario.unsupported) {
    assert.ok(nodes.some(node => typeof node === "string" && node.startsWith("현재 카탈로그에서 지원하지 않는 기능입니다.") && node.includes("- 이미지 표시")));
  } else if (scenario.body === card3) {
    assert.ok(nodes.some(node => node?.props?.testID === "agent-ui-preview-errors"));
    assert.ok(nodes.some(node => typeof node === "string" && node.startsWith("검증 오류 ")));
    assert.ok(!nodes.some(node => typeof node === "string" && node.startsWith("완료:")));
  } else {
    assert.ok(nodes.includes("수정 성공"));
    assert.ok(nodes.some(node => typeof node === "string" && node.startsWith("완료:")));
  }
});

test("SPIKE: default folder RPC failures are shown as errors before creating an agent", async () => {
  const app = clientRenderer("client/spike-agent-prompt.tsx", {
    useRpc: () => async () => { throw new Error("작업 폴더 준비 실패"); },
    usePaseo: () => ({ agents: { create() { assert.fail("폴더 준비 전에 생성하면 안 됨"); } } }),
  });
  const show = () => app.render(app.SpikeAgentPrompt, { colors: {}, onChangeBody: () => assert.fail("응답 없음") });
  label(show(), "에이전트 지시문").props.onChangeText("첫 요청");
  await action(show(), "에이전트에게 지시").props.onPress();
  assert.ok(show().some(node => typeof node === "string" && node.includes("오류:") && node.includes("작업 폴더 준비 실패")));
  assert.equal(action(show(), "에이전트에게 지시").props.disabled, false);
});
