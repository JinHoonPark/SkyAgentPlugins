import assert from "node:assert/strict";
import test from "node:test";
import contribute from "../index.server.ts";
import { appendInstructions, instructions } from "../server/instructions.ts";
import { catalogId, componentNames, functionCatalog, messageNames, messageSchemas, agentUiCatalogId, agentUiComponentNames } from "../shared/a2ui.ts";
import { segmentAnswer } from "../shared/segment.ts";
import { instructionExamples } from "../shared/examples.ts";
import { instructionsBeforeGallery } from "./fixtures/instructions-before-gallery.mjs";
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
  assert.ok(prompt.includes("Row(가로)·Column(세로)은 children에 자식 ID 목록을 쓴다. 주축 justify는 start/center/end/spaceBetween/spaceAround/spaceEvenly/stretch, 교차축 align은 start/center/end/stretch다. Row에서 비율 너비는 각 자식의 weight에 숫자로 준다(예: 1과 2). Card·Button은 child에 자식 ID 하나를 쓴다."));
  assert.doesNotMatch(prompt, /\b(?:Image|Icon|Video|AudioPlayer|TextField|Tabs|Modal|Slider|List|DateTimeInput|agentFunctionResponse|callRendererFunction|openUrl|regex)\b/);
  assert.match(prompt, /pluralize는 ko-KR/);
  assert.match(prompt, /formatString은 호출마다 실제 템플릿을 한 번 해석하고 치환 결과를 재해석하지 않는다/);
});

test("documents session rules, the unique phrase, and the limits of renderer actions", () => {
  const rules = [
    "다섯 잎 달팽이가 유리 나침반을 접는다",
    "Agent UI(Claude Code·Codex)는 도움이 될 때 결정·결과를 보여 준다", "개별 스킬에 이 지침을 추가할 필요는 없다",
    "사용자와 직접 대화할 때만 쓴다", "결정 요청도 상위 에이전트에게 일반 텍스트로만 보낸다",
    "사용자에게 선택을 물을 때는 질문 도구 대신 UI를 쓴다", "권한 승인은 UI로 내지 않는다",
    "도구 권한에는 Paseo 기본 승인을 쓴다", "질문 UI는 턴당 하나만 내고 여러 질문은 그 안에 모은다",
    "UI 사용 여부, 부품 배치·중첩, 질문·선택지 수는 에이전트가 정한다",
    "마지막 답변에 a2ui-express 코드 펜스", "Express 문장을 쓴다",
    "한 블록에는 한 화면만", "root = Text", "$/경로", "?required", "_template",
    "자동으로 붙이는", "보내기", "입력창에 담기", "페이지 나눔", "선택 집계", "응답됨 잠금",
    "한 UI에 한 목적", "질문 문장", "답할 질문이 있을 때만 Button", "표시 문구는 한국어",
    "버튼·질문·입력을 섞지 않는다", "표 바로 아래 질문",
  ];
  for (const rule of rules) assert.ok(instructions().includes(rule), rule);
  assert.match(instructions(), /^렌더러가 자동으로 붙이는 .*선택 질문의 「기타」.*직접 구성하지 않는다\.$/m);
});

test("explains how to handle question UIs locked by a chat reply", () => {
  const prompt = instructions();
  assert.match(prompt, /사용자가 UI의 보내기 없이 채팅을 보내면 그 전의 질문 UI는 모두 응답됨으로 잠긴다/);
  assert.match(prompt, /잠긴 UI를 가리켜 선택이나 응답을 요청하지 않는다/);
  assert.match(prompt, /결정이 아직 진행에 필요할 때만 새 surface ID로 질문 UI를 그 턴의 마지막 답변에 다시 낸다/);
  assert.match(prompt, /이미 받은 답은 질문에서 빼고, 이전 내용이 필요하면 설명 문장으로만 적는다/);
  assert.match(prompt, /잠긴 UI를 update=true 갱신으로 다시 열지 않는다/);
});

test("gives subordinate sessions the plain-text rule before the direct-user choice rule", () => {
  const lines = instructions().split("\n");
  const subordinate = lines.findIndex(line => line.includes("사용자와 직접 대화하지 않으면 결정 요청도"));
  const directUser = lines.findIndex(line => line.includes("사용자에게 선택을 물을 때는 질문 도구 대신 UI를 쓴다"));
  assert.ok(subordinate >= 0 && directUser > subordinate, "the subordinate rule must precede the choice rule");
  assert.match(lines[subordinate], /다른 에이전트가 맡긴 하위 세션에서/);
  assert.match(lines[subordinate], /상위 에이전트에게 일반 텍스트로만 보낸다/);
  assert.match(lines[subordinate], /UI는 사용자와 직접 대화할 때만 쓴다/);
  assert.match(lines[directUser], /^사용자에게 선택을 물을 때는 질문 도구 대신 UI를 쓴다\./);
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
    ["card-choice", ["Row", "Card", "Card", "Text", "Text"]],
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
  assert.match(prompt, /ApprovalCard 필수: question, operation\(질문을 되풀이하지 말고 파일명·동작 등 구체화\), target, reversible\(불리언 또는 불리언 \$\/경로\)\./);
  assert.match(prompt, /count\(횟수, 0 이상 정수\)와 scale\(규모 문구\)은 여러 번·여러 개일 때만 선택적으로 쓴다/);
  const known = new Map();
  const block = segmentAnswer(prompt).filter(part => part.kind === "block")[1];
  const approval = validateBlock(block, known).surface.components.find(part => part.component === "ApprovalCard");
  assert.equal(approval.count, undefined);
  assert.equal(approval.scale, undefined);
  assert.ok(!approval.question.includes(approval.operation.split(" ")[0]), "operation must not repeat the question");
});

test("compiles all examples in both modes with the current titles and result checklist copy", () => {
  const withoutCatalog = messages => messages.map(({ createSurface: { catalogId, ...fields }, ...message }) =>
    ({ ...message, createSurface: fields }));
  const resultItems = [
    { label: "문구가 기준을 충족하나요?", status: "예", kind: "success" },
    { label: "좁은 화면에서도 배치가 맞나요?", status: "확정 못 함", kind: "warning",
      detail: "현재 검토 자료에는 좁은 화면의 캡처가 없습니다." },
  ];
  for (const [mode, tag] of [["a2ui", "a2ui-express"], ["ui", "ui"]]) {
    const prompt = instructions(mode);
    assert.match(prompt, /label은 확인한 내용을 질문\(…나요\?\)으로, status는 핵심 대답.*만 짧게 쓴다/);
    assert.match(prompt, /detail에는 대답만으로 알 수 없는 맥락을 완결된 문장으로 최대 3줄 쓴다\. 쓸 내용이 없으면 생략한다/);
    assert.doesNotMatch(prompt, /JSON|@catalogId/);
    const examples = segmentAnswer(prompt).filter(part => part.kind === "block");
    assert.equal(examples.length, 9);
    examples.forEach((block, index) => {
      assert.ok(block.raw.startsWith("```" + tag + "\n"));
      assert.equal(block.format, "express");
      const result = validateBlock(block, new Map());
      assert.equal(result.kind, "create", JSON.stringify(result.errors));
      const messages = compileExpressBlock(block.body);
      if (index < legacyExamples.length) {
        const expected = withoutCatalog(legacyExamples[index]);
        expected[0].createSurface.components = expected[0].createSurface.components.map(part => {
          if (part.component === "ResultStatusList") return { ...part, title: exampleCardTitles[part.component], items: resultItems };
          return Object.hasOwn(exampleCardTitles, part.component) ? { ...part, title: exampleCardTitles[part.component] } : part;
        });
        assert.deepEqual(withoutCatalog(messages), expected);
      } else if (result.id === "member-list") {
        assert.deepEqual(result.surface.components[0].children, { path: "/members", componentId: "member" });
        assert.deepEqual(result.surface.components[1].text, { "@path": "name" });
      } else if (result.id === "card-choice") {
        const cards = result.surface.components.filter(part => part.component === "Card");
        assert.deepEqual(cards.map(part => part.value), [{ "@path": "/plan" }, { "@path": "/plan" }]);
        assert.deepEqual(cards.map(part => part.option), ["안 A", "안 B"]);
        assert.equal(cards[0]["@checks"][0].message, "안을 골라 주세요.");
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
    assert.match(prompt, /Chart 필수: type\(bar 또는 line\), title\(카드 제목\), series\[\{label,points\[\{x,y\}\]\}\]\./);
    assert.match(prompt, /points는 1개 이상, x는 비어 있지 않은 문자열, y는 숫자다\. unit·highlight는 선택\./);
    assert.match(prompt, /bar는 계열 1개와 y≥0, line은 계열 1~3개와 동일한 x 개수·순서를 요구한다/);
    assert.match(prompt, /StatTiles는 items\[\{value,label,kind\?,delta\?\}\]를 1~6개 쓴다/);
    assert.match(prompt, /Steps는 items\[\{label,status,detail\?\}\]를 한 개 이상 쓴다/);
    assert.match(prompt, /status는 done, current, pending, failed 중 하나다/);
    assert.match(prompt, /수치 비교·추이는 Chart, 핵심 수치 요약은 StatTiles, 순서가 있는 진행 상황은 Steps를 쓴다/);
    assert.doesNotMatch(prompt, /Chart, StatTiles, Steps는 표시 전용이다/);
    assert.doesNotMatch(prompt, /버튼이나 질문·입력과 섞지 않는다/);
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
    "받은 메시지·알림 묶음(새 메시지 판정, 알림 요약 등)은 MessageDigest만 root로 낸다. 펜스 앞뒤 본문 없이 상태는 footer, 참고 건은 references에 둔다. 표시 전용이므로 버튼·질문·입력을 섞지 않는다. 원문 링크는 열람용이다.",
  ];
  for (const mode of [undefined, "ui"]) {
    const prompt = instructions(mode);
    assert.equal(prompt.split(marker).length - 1, 1);
    assert.ok(!previousInstructions(mode).includes(marker));
    for (const rule of rules) assert.ok(prompt.split("\n").includes(rule), rule);
    assert.ok(prompt.includes("항목 첫 줄에는 누가·어디서와 그 오른쪽의 상태·기한(status · due)과 원문 링크가 표시되고, 그 아래에 보낸 것, 첨부, 앞선 대화, 요점 순서로 표시되며 없는 줄은 생략된다."));
  }
});

test("gallery shares all nine source bodies and preserves both complete baseline prompts", () => {
  for (const mode of ["a2ui", "ui"]) {
    const prompt = instructions(mode);
    assert.equal(prompt, instructionsBeforeGallery[mode]);
    const blocks = segmentAnswer(prompt).filter(part => part.kind === "block");
    assert.equal(blocks.length, 9);
    assert.deepEqual(blocks.map(block => block.body), instructionExamples.map(example => example.body));
  }
});
