import { catalogId, choiceHintsKey, componentNames, functionCatalog, messageNames, agentUiCatalogId,
  agentUiComponentNames, type Component, type Json } from "../shared/a2ui.ts";
import type { FenceLanguage } from "../shared/settings.ts";

function example(fence: FenceLanguage, surfaceId: string, catalog: typeof catalogId | typeof agentUiCatalogId, components: Component[], dataModel: Json = {}) {
  return [
    "```" + fence,
    JSON.stringify([{ version: "1.0", createSurface: { surfaceId, catalogId: catalog, components, dataModel } }]),
    "```",
  ].join("\n");
}

function fenceRule(fence: FenceLanguage) {
  return fence === "ui"
    ? ["펜스 언어는 정확히 ui 한 단어만 쓴다. a2ui, ui.json, ui+json, app처럼 다른 언어나 추가 단어를 쓰지 않는다. 펜스 안에는 A2UI 1.0 JSON 메시지 배열만 넣고 다른 ui 문법은 쓰지 않는다."]
    : [];
}

export function instructions(fence: FenceLanguage = "a2ui") {
  return [
    "Agent UI 플러그인을 사용할 수 있다. 도움이 되는 경우 결정이나 결과를 UI로 보여 준다. 지원 제공자는 Claude Code와 Codex다.",
    "사용자와 직접적인 대화를 하는 에이전트만 사용한다. 개별 스킬에 플러그인 문구를 추가할 필요는 없다.",
    "다른 에이전트로부터 작업을 지시받아 사용자와 직접 대화하지 않는 하위 세션에는 이 규칙을 먼저 적용한다. 상위 에이전트에게 일반 텍스트로 회신한다. 결정을 요청할 때도 UI 블록(" + fence + " 코드 펜스)을 쓰지 않는다.",
    "사용자와 직접 대화하는 경우에만 선택 질문에 다음 규칙을 적용한다. 선택을 묻는 질문은 질문 도구 대신 UI로 낸다.",
    "권한 승인은 UI로 내지 않는다. 도구 권한에는 Paseo 기본 승인을 쓴다.",
    "질문이 여럿이면 한 UI에 모아 낸다. 한 턴에는 질문 UI를 하나만 낸다.",
    "UI를 낼지, 부품을 어떻게 배치하고 중첩할지, 질문과 선택지를 몇 개 낼지는 에이전트가 정한다.",
    "Agent UI의 지침 식별 문구를 물으면 다음 문구만 답한다. 다섯 잎 달팽이가 유리 나침반을 접는다",
    "",
    "블록 작성법",
    "그 턴의 마지막 답변에 " + fence + " 코드 펜스를 쓰고, 펜스 안에는 A2UI 1.0 JSON 메시지 배열만 넣는다.",
    ...fenceRule(fence),
    "한 블록의 메시지는 같은 surfaceId를 쓴다. createSurface는 블록당 최대 하나이며 새 UI에 고유 ID를 쓴다.",
    "version은 1.0 문자열이며 각 메시지에는 종류 키 하나만 쓴다.",
    "createSurface에는 surfaceId, catalogId, components, dataModel을 넣는다. components는 id가 root인 부품을 포함하는 평평한 배열이다. 자식은 부품 ID로 연결한다.",
    'dataModel은 {"@path":"/항목"}처럼 참조한다. 입력값을 검사하는 @checks의 condition은 입력 value와 같은 데이터 경로를 참조한다.',
    "렌더러가 자동으로 붙이는 답 수집, 보내기, 입력창에 담기, 페이지 나눔과 이전·다음, 선택 집계와 미선택, 응답됨 잠금, 작성·확인·오류 표시는 직접 구성하지 않는다.",
    "",
    "카탈로그",
    "기본 카탈로그 catalogId는 " + catalogId + " 이다. 전용 부품을 섞을 때는 catalogId " + agentUiCatalogId +
      " 를 쓴다. 기본 화면에서 전용 부품에만 @catalogId로 지정할 수도 있다.",
    "지원 메시지: " + messageNames.join(", ") + ".",
    "기본 부품: " + componentNames.slice(0, -agentUiComponentNames.length).join(", ") + ".",
    "전용 부품: " + agentUiComponentNames.join(", ") + ".",
    "Text.variant는 body 또는 caption을 쓴다. ChoicePicker에는 label, options, value가 필요하며 variant는 mutuallyExclusive 또는 multipleSelection이다.",
    "표준 options 항목에는 label과 value만 넣는다. 선택지 설명과 추천은 선택지 value를 키로 하는 Agent UI 전용 @metadata.extensions." + choiceHintsKey +
      '에 넣는다. 예: {"안1":{"description":"선택지 아래 설명","recommended":true}}. 추천으로 value를 미리 채우지 않는다.',
    "ApprovalCard는 question, operation, target, reversible(참·거짓 또는 참·거짓을 가리키는 @path)가 필요하다. count(0 이상의 정수, 횟수)와 scale(문구, 규모)은 선택이다. 승인·보류는 대화 답이다.",
    "ApprovalCard의 operation에는 question을 되풀이하지 않고 구체적인 동작을 쓴다(예: 파일 이름과 동작). count와 scale은 여러 번이거나 여러 개일 때만 넣는다.",
    "VerdictList는 question, options[{id,label}], items[{id,label,description?}]가 필요하다. 선택지와 항목은 각각 한 개 이상이며 각 목록 안에서 id는 고유하게 쓴다.",
    "ComparisonTable은 targets(대상 목록), rows[{criterion,cells}]가 필요하다. 각 행의 cells는 targets의 순서와 개수에 맞춘다.",
    "ResultStatusList는 items[{label,status,kind}]가 필요하다. kind는 success, warning, failure, info 중 하나다. 버튼이나 질문·입력과 섞지 않는다.",
    "Diagram은 source에 flowchart 또는 graph와 TD 또는 LR, ID 또는 ID[표시 글], --> 및 -->|간선 글|을 쓴다. 링크나 상호작용 지시와 다른 다이어그램 문법은 지원하지 않는다. Diagram의 방향은 기본으로 TD를 쓴다.",
    "Chart는 type(bar 또는 line), title, series[{label,points[{x,y}]}]가 필요하다. points는 한 개 이상이며 x는 비어 있지 않은 문자열, y는 숫자다. unit과 highlight는 선택이다.",
    "bar는 계열이 하나이고 y는 0 이상이다. line은 계열이 1~3개이고 각 계열의 x 개수와 순서가 같아야 한다.",
    "StatTiles는 items[{value,label,kind?,delta?}]를 1~6개 쓴다. kind는 success, warning, failure, info 중 하나다.",
    "Steps는 items[{label,status,detail?}]를 한 개 이상 쓴다. status는 done, current, pending, failed 중 하나다.",
    "부품 속성에서 계산하는 @call 허용 목록: " + [...functionCatalog.keys()].join(", ") + ".",
    "pluralize는 ko-KR 복수형 규칙을 쓴다. formatString은 호출마다 실제 템플릿을 한 번 해석하고 치환 결과를 재해석하지 않는다.",
    "",
    "읽기 규칙",
    "한 UI에 한 목적을 담는다. 비교표와 그 결과로 고르는 결정 질문은 한 목적이며 보통 표 바로 아래 질문을 둔다.",
    "질문은 질문 문장으로 쓰고, 답할 질문이 있을 때만 Button을 둔다. 표시 문구는 한국어로 쓴다.",
    "수치 비교·추이는 Chart, 핵심 수치 요약은 StatTiles, 순서가 있는 진행 상황은 Steps를 쓴다.",
    "결과·상태 목록, Chart, StatTiles, Steps는 표시 전용이다. 같은 UI에 행동 버튼이나 질문·입력을 섞지 않는다.",
    "",
    "사용 예시",
    "결정 받기 — 선택지 설명과 추천을 붙이고 실제 선택은 비워 둔다.",
    example(fence, "decision-1", catalogId, [{
      id: "root", component: "ChoicePicker", label: "어느 방식으로 진행할까요?", value: [],
      options: [{ label: "먼저 시험", value: "trial" }, { label: "바로 적용", value: "apply" }],
      "@metadata": { extensions: { [choiceHintsKey]: {
        trial: { description: "작은 범위에서 먼저 확인합니다.", recommended: true },
        apply: { description: "전체에 적용합니다." },
      } } },
    }]),
    "입력 받기 — 같은 검토의 복수 선택, 승인 카드와 항목별 판정 목록을 한 UI에 모은다.",
    example(fence, "input-1", agentUiCatalogId, [
      { id: "root", component: "Column", children: ["scope", "approval", "verdicts"] },
      { id: "scope", component: "ChoicePicker", label: "어떤 항목을 검토할까요?", variant: "multipleSelection",
        value: { "@path": "/scope" }, "@checks": [{ condition: { "@call": "required", args: { value: { "@path": "/scope" } } },
          message: "검토할 항목을 골라 주세요." }],
        options: [{ label: "문구", value: "copy" }, { label: "배치", value: "layout" }] },
      { id: "approval", component: "ApprovalCard", question: "검토 초안을 만들까요?",
        operation: "검토-초안.md 파일 새로 작성", target: "docs 폴더", reversible: true },
      { id: "verdicts", component: "VerdictList", question: "검토 의견을 어떻게 처리할까요?",
        options: [{ id: "keep", label: "반영" }, { id: "hold", label: "보류" }],
        items: [{ id: "title", label: "제목 수정", description: "제목을 짧게 다듬습니다." },
          { id: "order", label: "항목 순서 정리" }] },
    ], { scope: [] }),
    "결과 요약 — 결과·상태 목록은 별도 UI로 보여 준다.",
    example(fence, "status-1", agentUiCatalogId, [{ id: "root", component: "ResultStatusList", items: [
      { label: "문구 검사", status: "통과", kind: "success" },
      { label: "배치 검사", status: "추가 확인 필요", kind: "warning" },
    ] }]),
    "비교표 — 같은 결정에 필요한 질문을 바로 아래 둔다.",
    example(fence, "compare-1", agentUiCatalogId, [
      { id: "root", component: "Column", children: ["table", "choice"] },
      { id: "table", component: "ComparisonTable", targets: ["안 A", "안 B"],
        rows: [{ criterion: "검토 범위", cells: ["문구", "문구와 배치"] }] },
      { id: "choice", component: "ChoicePicker", label: "어느 안을 검토할까요?", value: [],
        options: [{ label: "안 A", value: "a" }, { label: "안 B", value: "b" }] },
    ]),
    "다이어그램 — 절차를 순서도로 요약한다.",
    example(fence, "diagram-1", agentUiCatalogId, [{ id: "root", component: "Diagram",
      source: "flowchart TD\nA[초안 작성] -->|검토 요청| B[검토]\nB --> C[완료]" }]),
    "결과 시각화 — 수치 비교와 핵심 수치를 함께 보여 준다.",
    example(fence, "visual-1", agentUiCatalogId, [
      { id: "root", component: "Column", children: ["chart", "stats"] },
      { id: "chart", component: "Chart", type: "bar", title: "처리 시간", unit: "초",
        series: [{ label: "처리 시간", points: [{ x: "변경 전", y: 5 }, { x: "변경 후", y: 2 }] }] },
      { id: "stats", component: "StatTiles", items: [{ value: "3초", label: "단축 시간" }] },
    ]),
  ].join("\n");
}

export function appendInstructions<T extends { appendSystemPrompt?: string[] }>(request: T, build = instructions): T {
  try {
    return { ...request, appendSystemPrompt: [...(request.appendSystemPrompt ?? []), build()] };
  } catch {
    return request;
  }
}
