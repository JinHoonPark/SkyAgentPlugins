import assert from "node:assert/strict";
import test from "node:test";
import contribute from "../index.server.ts";
import { appendInstructions, instructions } from "../server/instructions.ts";
import { catalogId, componentNames, functionCatalog, messageNames, messageSchemas, agentUiCatalogId, agentUiComponentNames } from "../shared/a2ui.ts";
import { segmentAnswer } from "../shared/segment.ts";
import { exampleCardTitles, legacyExamples } from "./fixtures/instructions-1.1.0.mjs";
import { instructions as previousInstructions } from "./fixtures/instructions-before-message-digest.ts";
import { compileExpressBlock, validateBlock } from "../shared/validate.ts";

test("appends release instructions after existing system instructions without changing the request", () => {
  const request = { appendSystemPrompt: ["기존"], env: { A: "B" }, provider: "codex", tools: [] };
  const result = appendInstructions(request);
  assert.deepEqual(result, { ...request, appendSystemPrompt: ["기존", instructions()] });
  assert.deepEqual(request.appendSystemPrompt, ["기존"]);
  assert.deepEqual(appendInstructions({ provider: "claude" }).appendSystemPrompt, [instructions()]);
});

test("keeps the original session request if the registered session hook throws", async () => {
  const request = { appendSystemPrompt: ["기존"], provider: "claude" };
  assert.equal(appendInstructions(request, () => { throw new Error("fixture"); }), request);
  let open;
  const cleanup = contribute({
    addHook(name, handler) { assert.equal(name, "agent.open.before"); open = handler; return () => {}; },
    on() { return () => {}; },
    handle() {},
    registerSettings() { return { read: async () => ({ status: "ready", revision: "1", values: { betterPaseoCompat: false } }) }; },
  });
  const malformed = { get appendSystemPrompt() { throw new Error("fixture"); } };
  assert.equal(await open({ request: malformed }), malformed);
  cleanup();
});

test("describes choice hints as Agent UI metadata and leaves selection independent", () => {
  const prompt = instructions();
  assert.match(prompt, /표준 options 항목에는 label과 value만/);
  assert.match(prompt, /extensions=\{agentUiChoiceHints:/);
  assert.match(prompt, /추천으로 value를 미리 채우지 않는다/);
});

test("documents the extension catalog and each tested component's fields", () => {
  const text = instructions();
  for (const required of ["urn:agent-ui:catalog:1", "ApprovalCard", "VerdictList", "ComparisonTable",
    "ResultStatusList", "Diagram", "options[{id,label}]", "rows[{criterion,cells}]", "TD 또는 LR"]) {
    assert.ok(text.includes(required), required);
  }
});

test("uses exactly the supported release catalog in schemas and instructions", () => {
  const basic = ["Column", "Row", "Card", "Text", "Divider", "Button", "ChoicePicker", "CheckBox"];
  const extension = ["ApprovalCard", "VerdictList", "ComparisonTable", "ResultStatusList", "Diagram", "Chart", "StatTiles", "Steps", "MessageDigest"];
  const messages = ["createSurface", "updateComponents", "updateDataModel", "deleteSurface"];
  const functions = ["required", "length", "numeric", "email", "formatString", "formatNumber", "formatCurrency",
    "formatDate", "pluralize", "and", "or", "not"];
  const prompt = instructions();
  const listed = (heading) => {
    const prefix = heading + ": ";
    const line = prompt.split("\n").find(value => value.startsWith(prefix));
    assert.ok(line?.endsWith("."), heading);
    return line.slice(prefix.length, -1).split(", ");
  };
  assert.deepEqual(componentNames, [...basic, ...extension]);
  assert.deepEqual(agentUiComponentNames, extension);
  assert.deepEqual(Object.keys(messageSchemas), messages);
  assert.deepEqual(messageNames, messages);
  assert.deepEqual([...functionCatalog.keys()], functions);
  assert.deepEqual(listed("기본 부품"), basic);
  assert.deepEqual(listed("전용 부품"), extension);
  assert.match(prompt, /갱신은 surface.*deleteSurface/);
  assert.deepEqual(listed("부품 속성에서 계산하는 함수 허용 목록"), functions);
  assert.equal(catalogId, "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json");
  assert.equal(agentUiCatalogId, "urn:agent-ui:catalog:1");
  assert.ok(prompt.includes(agentUiCatalogId));
  assert.doesNotMatch(prompt, /\b(?:Image|Icon|Video|AudioPlayer|TextField|Tabs|Modal|Slider|List|DateTimeInput|agentFunctionResponse|callRendererFunction|openUrl|regex)\b/);
  assert.match(prompt, /pluralize는 ko-KR/);
  assert.match(prompt, /formatString은 호출마다 실제 템플릿을 한 번 해석하고 치환 결과를 재해석하지 않는다/);
});

test("documents session rules, the unique phrase, and the limits of renderer actions", () => {
  const rules = [
    "다섯 잎 달팽이가 유리 나침반을 접는다",
    "사용자와 직접적인 대화를 하는 에이전트만 사용한다", "선택을 묻는 질문은 질문 도구 대신 UI로 낸다",
    "권한 승인은 UI로 내지 않는다", "질문이 여럿이면 한 UI에 모아 낸다",
    "Claude Code와 Codex", "Paseo 기본 승인", "개별 스킬", "에이전트가 정한다",
    "한 턴에는 질문 UI를 하나만", "마지막 답변에 a2ui-express 코드 펜스", "Express 문장을 쓴다",
    "한 블록에는 한 화면만", "root = Text", "$/경로", "?required", "_template",
    "자동으로 붙이는", "보내기", "입력창에 담기", "페이지 나눔", "선택 집계", "응답됨 잠금",
    "한 UI에 한 목적", "질문 문장", "답할 질문이 있을 때만 Button", "표시 문구는 한국어",
    "행동 버튼이나 질문·입력을 섞지 않는다", "표 바로 아래 질문",
  ];
  for (const rule of rules) assert.ok(instructions().includes(rule), rule);
  assert.match(instructions(), /^렌더러가 자동으로 붙이는 .*선택 질문의 「기타」.*직접 구성하지 않는다\.$/m);
});

test("gives subordinate sessions the plain-text rule before the direct-user choice rule", () => {
  const lines = instructions().split("\n");
  const subordinate = lines.findIndex(line => line.includes("사용자와 직접 대화하지 않는 하위 세션"));
  const directUser = lines.findIndex(line => line.includes("선택을 묻는 질문은 질문 도구 대신 UI로 낸다"));
  assert.ok(subordinate >= 0 && directUser > subordinate, "the subordinate rule must precede the choice rule");
  assert.match(lines[subordinate], /다른 에이전트로부터 작업을 지시받아/);
  assert.match(lines[subordinate], /상위 에이전트에게 일반 텍스트로 회신한다/);
  assert.match(lines[subordinate], /결정을 요청할 때도 UI 블록을 쓰지 않는다/);
  assert.match(lines[directUser], /^사용자와 직접 대화하는 경우에만 선택 질문에 다음 규칙을 적용한다\./);
});

test("validates every decision, input, and result example from the injected prompt", () => {
  const prompt = instructions();
  for (const purpose of ["결정 받기", "입력 받기", "결과 요약"]) assert.ok(prompt.includes(purpose), purpose);
  const blocks = segmentAnswer(prompt).filter(part => part.kind === "block");
  const known = new Map();
  const examples = [
    ["decision-1", ["ChoicePicker"]], ["input-1", ["Column", "ChoicePicker", "ApprovalCard", "VerdictList"]],
    ["status-1", ["ResultStatusList"]], ["compare-1", ["Column", "ComparisonTable", "ChoicePicker"]],
    ["diagram-1", ["Diagram"]], ["visual-1", ["Column", "Chart", "StatTiles"]],
    ["member-list", ["Column", "Text"]], ["digest-1", ["MessageDigest"]],
  ];
  assert.equal(blocks.length, examples.length);
  for (let i = 0; i < blocks.length; i++) {
    const result = validateBlock(blocks[i], known);
    const [id, parts] = examples[i];
    assert.equal(result.kind, "create", JSON.stringify(result.errors));
    assert.equal(result.id, id);
    assert.deepEqual(result.surface.components.map(part => part.component), parts);
    known.set(id, result.surface);
  }
  const decision = known.get("decision-1").components[0];
  assert.deepEqual(decision.value, []);
  assert.ok(decision["@metadata"].extensions.agentUiChoiceHints.trial.recommended);
  assert.ok(decision["@metadata"].extensions.agentUiChoiceHints.trial.description);
  assert.equal(known.get("input-1").components[1].variant, "multipleSelection");
  assert.deepEqual(known.get("compare-1").components[0].children, ["table", "choice"]);
});

test("approval example names a concrete operation and leaves out count and scale for a single action", () => {
  const prompt = instructions();
  assert.match(prompt, /operation에는 question을 되풀이하지 않고 구체적인 동작을 쓴다/);
  assert.match(prompt, /count와 scale은 여러 번이거나 여러 개일 때만 넣는다/);
  const known = new Map();
  const block = segmentAnswer(prompt).filter(part => part.kind === "block")[1];
  const approval = validateBlock(block, known).surface.components.find(part => part.component === "ApprovalCard");
  assert.equal(approval.count, undefined);
  assert.equal(approval.scale, undefined);
  assert.ok(!approval.question.includes(approval.operation.split(" ")[0]), "operation must not repeat the question");
});

test("compiles all examples in both modes with only the documented title additions to legacy examples", () => {
  const withoutCatalog = messages => messages.map(({ createSurface: { catalogId, ...fields }, ...message }) =>
    ({ ...message, createSurface: fields }));
  for (const [mode, tag] of [["a2ui", "a2ui-express"], ["ui", "ui"]]) {
    const prompt = instructions(mode);
    assert.doesNotMatch(prompt, /JSON|@catalogId/);
    const examples = segmentAnswer(prompt).filter(part => part.kind === "block");
    assert.equal(examples.length, 8);
    examples.forEach((block, index) => {
      assert.ok(block.raw.startsWith("```" + tag + "\n"));
      assert.equal(block.format, "express");
      const result = validateBlock(block, new Map());
      assert.equal(result.kind, "create", JSON.stringify(result.errors));
      const messages = compileExpressBlock(block.body);
      if (index < legacyExamples.length) {
        const expected = withoutCatalog(legacyExamples[index]);
        expected[0].createSurface.components = expected[0].createSurface.components.map(part =>
          Object.hasOwn(exampleCardTitles, part.component) ? { ...part, title: exampleCardTitles[part.component] } : part);
        assert.deepEqual(withoutCatalog(messages), expected);
      } else if (result.id === "member-list") {
        assert.deepEqual(result.surface.components[0].children, { path: "/members", componentId: "member" });
        assert.deepEqual(result.surface.components[1].text, { "@path": "name" });
      } else {
        assert.equal(result.id, "digest-1");
        assert.deepEqual(result.surface.components.map(part => part.component), ["MessageDigest"]);
      }
    });
  }
});

test("diagram guidance and example default to top-down flow", () => {
  const prompt = instructions();
  assert.match(prompt, /Diagram의 방향은 기본으로 TD를 쓴다/);
  const block = segmentAnswer(prompt).filter(part => part.kind === "block")[4];
  const diagram = validateBlock(block, new Map()).surface.components[0];
  assert.match(diagram.source, /^flowchart TD\n/);
});


test("publishes the visual parts and one valid result example in both fence modes", () => {
  for (const [mode, fence] of [["a2ui", "a2ui-express"], ["ui", "ui"]]) {
    const prompt = instructions(mode);
    assert.match(prompt, /^전용 부품: .*Diagram, Chart, StatTiles, Steps, MessageDigest\.$/m);
    assert.match(prompt, /Chart는 type\(bar 또는 line\), title, series\[\{label,points\[\{x,y\}\]\}\]가 필요하다/);
    assert.match(prompt, /unit과 highlight는 선택이다/);
    assert.match(prompt, /bar는 계열이 하나이고 y는 0 이상이다\. line은 계열이 1~3개이고 각 계열의 x 개수와 순서가 같아야 한다/);
    assert.match(prompt, /StatTiles는 items\[\{value,label,kind\?,delta\?\}\]를 1~6개 쓴다/);
    assert.match(prompt, /Steps는 items\[\{label,status,detail\?\}\]를 한 개 이상 쓴다/);
    assert.match(prompt, /status는 done, current, pending, failed 중 하나다/);
    assert.match(prompt, /수치 비교·추이는 Chart, 핵심 수치 요약은 StatTiles, 순서가 있는 진행 상황은 Steps를 쓴다/);
    assert.match(prompt, /Chart, StatTiles, Steps는 표시 전용이다\. 같은 UI에 행동 버튼이나 질문·입력을 섞지 않는다/);
    assert.equal(prompt.split("\n").filter(line => line.startsWith("결과 시각화 —")).length, 1);
    const example = segmentAnswer(prompt).filter(part => part.kind === "block")[5];
    assert.ok(example.raw.startsWith("```" + fence + "\n"));
    const parsed = validateBlock(example, new Map());
    assert.equal(parsed.kind, "create", JSON.stringify(parsed.errors));
    assert.equal(parsed.id, "visual-1");
    assert.equal(parsed.surface.catalogId, agentUiCatalogId);
    assert.deepEqual(parsed.surface.components.map(part => part.component), ["Column", "Chart", "StatTiles"]);
    assert.equal(parsed.surface.components[1].type, "bar");
  }
});

test("both fence modes publish MessageDigest rules absent from the previous instructions", () => {
  const marker = "받은 메시지·알림 묶음 UI";
  const rules = [
    "전용 부품: ApprovalCard, VerdictList, ComparisonTable, ResultStatusList, Diagram, Chart, StatTiles, Steps, MessageDigest.",
    "받은 메시지·알림 묶음(새 메시지 판정 결과, 알림 요약 등)은 MessageDigest 하나로 낸다. 그 UI의 root는 MessageDigest 하나이고, 펜스 앞뒤에 본문을 쓰지 않는다. 상태 문장은 footer에, 참고 건은 references에 넣는다.",
    "결과·상태 목록, 받은 메시지·알림 묶음, Chart, StatTiles, Steps는 표시 전용이다. 같은 UI에 행동 버튼이나 질문·입력을 섞지 않는다. MessageDigest의 원문 링크는 원문을 열기만 하고 답을 수집하지 않는다.",
  ];
  for (const mode of [undefined, "ui"]) {
    const prompt = instructions(mode);
    assert.equal(prompt.split(marker).length - 1, 1);
    assert.ok(!previousInstructions(mode).includes(marker));
    for (const rule of rules) assert.ok(prompt.split("\n").includes(rule), rule);
  }
});
