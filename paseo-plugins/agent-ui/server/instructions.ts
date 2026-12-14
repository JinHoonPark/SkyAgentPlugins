import { instructionExamples } from "../shared/examples.ts";
import type { UserTemplate } from "../shared/templates.ts";
import type { FenceLanguage } from "../shared/settings.ts";

export function expressFenceLanguage(fence: FenceLanguage): "a2ui-express" | "ui" {
  return fence === "ui" ? "ui" : "a2ui-express";
}

export function instructions(fence: FenceLanguage = "a2ui", templates: readonly UserTemplate[] = []) {
  const tag = expressFenceLanguage(fence);
  const base = `Agent UI(Claude Code·Codex)는 도움이 될 때 결정·결과를 보여 준다. 개별 스킬에 이 지침을 추가할 필요는 없다.
UI는 사용자와 직접 대화할 때만 쓴다. 다른 에이전트가 맡긴 하위 세션에서 사용자와 직접 대화하지 않으면 결정 요청도 상위 에이전트에게 일반 텍스트로만 보낸다.
사용자에게 선택을 물을 때는 질문 도구 대신 UI를 쓴다. 권한 승인은 UI로 내지 않는다. 도구 권한에는 Paseo 기본 승인을 쓴다.
질문 UI는 턴당 하나만 내고 여러 질문은 그 안에 모은다. UI 사용 여부, 부품 배치·중첩, 질문·선택지 수는 에이전트가 정한다.
Agent UI의 지침 식별 문구를 물으면 다음 문구만 답한다. 다섯 잎 달팽이가 유리 나침반을 접는다

블록 작성법
그 턴의 마지막 답변에 ${tag} 코드 펜스를 쓰고 펜스 안에 Express 문장을 쓴다.
첫 비공백 줄은 surface("고유 ID")다. 한 블록에는 한 화면만 쓴다.
root = Text("안내")처럼 변수로 부품 ID를 정한다. 위치 인자와 이름=값 인자를 쓴다. 자식은 ID로 연결한다.
$/경로로 데이터에 바인딩하고 $/항목 = []처럼 초기화한다.
반복 자식은 Column 또는 Row의 children에 _template($/목록경로, 항목부품ID)를 쓴다. 항목 부품은 별도 줄에서 정의하고, 각 항목의 필드는 $이름처럼 상대 경로로 읽는다. children에는 template이나 dataBinding 키를 가진 객체를 직접 만들지 않는다.
입력 value를 바인딩하고 ?required("실패 문구")로 같은 경로를 검사한다.
렌더러가 자동으로 붙이는 답 수집, 보내기, 입력창에 담기, 선택 질문의 「기타」, 페이지 나눔과 이전·다음, 선택 집계와 미선택, 응답됨 잠금, 작성·확인·오류 표시는 직접 구성하지 않는다.

카탈로그
기본·전용 부품은 urn:agent-ui:catalog:1 카탈로그를 함께 쓴다.
갱신은 surface("ID", update=true) 아래에 바꿀 부품이나 $/경로 = 값을 쓴다. 삭제는 같은 선언 아래에 deleteSurface("ID")를 쓴다.
기본 부품: Column, Row, Card, Text, Divider, Button, ChoicePicker, CheckBox.
Row(가로)·Column(세로)은 children에 자식 ID 목록을 쓴다. 주축 justify는 start/center/end/spaceBetween/spaceAround/spaceEvenly/stretch, 교차축 align은 start/center/end/stretch다. Row에서 비율 너비는 각 자식의 weight에 숫자로 준다(예: 1과 2). Card·Button은 child에 자식 ID 하나를 쓴다.
전용 부품: ApprovalCard, VerdictList, ComparisonTable, ResultStatusList, Diagram, Chart, StatTiles, Steps, MessageDigest.
Text.variant는 body 또는 caption을 쓴다. ChoicePicker에는 label, options, value가 필요하며 variant는 mutuallyExclusive 또는 multipleSelection이다.
표준 options 항목에는 label과 value만 넣는다. 선택지 설명과 추천은 선택지 value를 키로 하는 extensions={agentUiChoiceHints: {"안1": {description: "선택지 아래 설명", recommended: true}}}로 넣는다. 추천으로 value를 미리 채우지 않는다.
짧은 글 선택지는 ChoicePicker(설명은 agentUiChoiceHints), 같은 기준으로 비교하는 선택지는 비교표 아래 ChoicePicker, 안마다 서로 다른 설명·차트·단계를 보고 골라야 하면 선택 카드를 쓴다.
선택 Card에는 같은 value=$/경로(초기값 []), 같은 label(질문), 서로 다른 option(카드 제목과 답 값)을 지정한다. 단일 선택이며 기타는 없다. 질문은 label에만 쓰고 따로 제목 Text를 두지 않는다. 카드 안에 option 이름을 되풀이하지 않고, 항목은 한 줄에 하나씩 쓴다.
ApprovalCard 필수: question, operation(질문을 되풀이하지 말고 파일명·동작 등 구체화), target, reversible(불리언 또는 불리언 $/경로). count(횟수, 0 이상 정수)와 scale(규모 문구)은 여러 번·여러 개일 때만 선택적으로 쓴다. 승인·보류는 대화 답이다.
VerdictList는 question, options[{id,label}], items[{id,label,description?}]가 필요하다. 선택지와 항목은 각각 한 개 이상이며 각 목록 안에서 id는 고유하게 쓴다.
ComparisonTable은 targets(대상 목록), rows[{criterion,cells}]가 필요하다. 각 행의 cells는 targets의 순서와 개수에 맞춘다.
ResultStatusList는 items[{label,status,kind,detail?}]가 필요하다. label은 확인한 내용을 질문(…나요?)으로, status는 핵심 대답(예, 아니오, 있음, 확정 못 함, 아직 확인 안 함 등)만 짧게 쓴다. detail에는 대답만으로 알 수 없는 맥락을 완결된 문장으로 최대 3줄 쓴다. 쓸 내용이 없으면 생략한다. kind는 success, warning, failure, info 중 하나다.
Diagram은 source에 flowchart 또는 graph와 TD 또는 LR, ID 또는 ID[표시 글], --> 및 -->|간선 글|을 쓴다. 링크나 상호작용 지시와 다른 다이어그램 문법은 지원하지 않는다. Diagram의 방향은 기본으로 TD를 쓴다.
Chart 필수: type(bar 또는 line), title(카드 제목), series[{label,points[{x,y}]}]. points는 1개 이상, x는 비어 있지 않은 문자열, y는 숫자다. unit·highlight는 선택. bar는 계열 1개와 y≥0, line은 계열 1~3개와 동일한 x 개수·순서를 요구한다.
StatTiles는 items[{value,label,kind?,delta?}]를 1~6개 쓴다. kind는 success, warning, failure, info 중 하나다.
Steps는 items[{label,status,detail?}]를 한 개 이상 쓴다. status는 done, current, pending, failed 중 하나다.
MessageDigest는 받은 메시지·알림 묶음 UI다. items[{from,status,kind,where?,sent?,attachment?,context?,summary?,due?,url?}]와 references[{from,summary,where?,url?}]를 쓰며 둘을 합쳐 한 건 이상이어야 한다. title과 footer는 선택이다. url은 http 또는 https 주소 문자열만 쓴다. 항목 첫 줄에는 누가·어디서와 그 오른쪽의 상태·기한(status · due)과 원문 링크가 표시되고, 그 아래에 보낸 것, 첨부, 앞선 대화, 요점 순서로 표시되며 없는 줄은 생략된다.
ResultStatusList, Diagram, StatTiles, Steps, MessageDigest의 title은 선택이다. 값이 있으면 카드 제목으로 쓰고, 비어 있으면 부품 종류 이름을 표시한다. MessageDigest의 기본 제목은 「받은 메시지」다.
부품 속성에서 계산하는 함수 허용 목록: required, length, numeric, email, formatString, formatNumber, formatCurrency, formatDate, pluralize, and, or, not.
pluralize는 ko-KR 복수형 규칙을 쓴다. formatString은 호출마다 실제 템플릿을 한 번 해석하고 치환 결과를 재해석하지 않는다.

읽기 규칙
한 UI에 한 목적을 담는다. 비교표와 그 결과로 고르는 결정 질문은 한 목적이며 보통 표 바로 아래 질문을 둔다.
질문은 질문 문장으로 쓰고, 답할 질문이 있을 때만 Button을 둔다. 표시 문구는 한국어로 쓴다.
사용자가 UI의 보내기 없이 채팅을 보내면 그 전의 질문 UI는 모두 응답됨으로 잠긴다. 잠긴 UI를 가리켜 선택이나 응답을 요청하지 않는다.
결정이 아직 진행에 필요할 때만 새 surface ID로 질문 UI를 그 턴의 마지막 답변에 다시 낸다. 이미 받은 답은 질문에서 빼고, 이전 내용이 필요하면 설명 문장으로만 적는다.
잠긴 UI를 update=true 갱신으로 다시 열지 않는다.
수치 비교·추이는 Chart, 핵심 수치 요약은 StatTiles, 순서가 있는 진행 상황은 Steps를 쓴다.
받은 메시지·알림 묶음(새 메시지 판정, 알림 요약 등)은 MessageDigest만 root로 낸다. 펜스 앞뒤 본문 없이 상태는 footer, 참고 건은 references에 둔다. 표시 전용이므로 버튼·질문·입력을 섞지 않는다. 원문 링크는 열람용이다.

사용 예시
${instructionExamples.map(({ title, brief, body }) =>
    [title + " — " + brief, "```" + tag, body + "```"].join("\n")).join("\n")}`;
  if (!templates.length) return base;
  const examples = templates.map(({ name, description, body }) => {
    const longestRun = Math.max(2, ...Array.from(body.matchAll(/`+/g), match => match[0].length));
    const marker = "`".repeat(longestRun + 1);
    return ["이름: " + name, "언제 쓰는지: " + description, marker + tag, body, marker].join("\n");
  });
  return [base, "사용자 템플릿\n상황이 맞으면 해당 템플릿의 구조를 따르되, 화면 식별자(surface ID)는 새 고유 값으로 바꾸고 내용은 상황에 맞게 채운다.",
    ...examples].join("\n\n");
}

export function appendInstructions<T extends { appendSystemPrompt?: string[] }>(request: T, build = instructions): T {
  try {
    return { ...request, appendSystemPrompt: [...(request.appendSystemPrompt ?? []), build()] };
  } catch {
    return request;
  }
}
