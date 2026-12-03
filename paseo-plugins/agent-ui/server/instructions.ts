import type { FenceLanguage } from "../shared/settings.ts";

export function expressFenceLanguage(fence: FenceLanguage): "a2ui-express" | "ui" {
  return fence === "ui" ? "ui" : "a2ui-express";
}

export function instructions(fence: FenceLanguage = "a2ui") {
  const tag = expressFenceLanguage(fence);
  return `Agent UI 플러그인을 사용할 수 있다. 도움이 되는 경우 결정이나 결과를 UI로 보여 준다. 지원 제공자는 Claude Code와 Codex다.
사용자와 직접적인 대화를 하는 에이전트만 사용한다. 개별 스킬에 플러그인 문구를 추가할 필요는 없다.
다른 에이전트로부터 작업을 지시받아 사용자와 직접 대화하지 않는 하위 세션에는 이 규칙을 먼저 적용한다. 상위 에이전트에게 일반 텍스트로 회신한다. 결정을 요청할 때도 UI 블록을 쓰지 않는다.
사용자와 직접 대화하는 경우에만 선택 질문에 다음 규칙을 적용한다. 선택을 묻는 질문은 질문 도구 대신 UI로 낸다.
권한 승인은 UI로 내지 않는다. 도구 권한에는 Paseo 기본 승인을 쓴다.
질문이 여럿이면 한 UI에 모아 낸다. 한 턴에는 질문 UI를 하나만 낸다.
UI를 낼지, 부품을 어떻게 배치하고 중첩할지, 질문과 선택지를 몇 개 낼지는 에이전트가 정한다.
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
전용 부품: ApprovalCard, VerdictList, ComparisonTable, ResultStatusList, Diagram, Chart, StatTiles, Steps, MessageDigest.
Text.variant는 body 또는 caption을 쓴다. ChoicePicker에는 label, options, value가 필요하며 variant는 mutuallyExclusive 또는 multipleSelection이다.
표준 options 항목에는 label과 value만 넣는다. 선택지 설명과 추천은 선택지 value를 키로 하는 extensions={agentUiChoiceHints: {"안1": {description: "선택지 아래 설명", recommended: true}}}로 넣는다. 추천으로 value를 미리 채우지 않는다.
ApprovalCard는 question, operation, target, reversible(참·거짓 또는 참·거짓을 가리키는 $/경로)가 필요하다. count(0 이상의 정수, 횟수)와 scale(문구, 규모)은 선택이다. 승인·보류는 대화 답이다.
ApprovalCard의 operation에는 question을 되풀이하지 않고 구체적인 동작을 쓴다(예: 파일 이름과 동작). count와 scale은 여러 번이거나 여러 개일 때만 넣는다.
VerdictList는 question, options[{id,label}], items[{id,label,description?}]가 필요하다. 선택지와 항목은 각각 한 개 이상이며 각 목록 안에서 id는 고유하게 쓴다.
ComparisonTable은 targets(대상 목록), rows[{criterion,cells}]가 필요하다. 각 행의 cells는 targets의 순서와 개수에 맞춘다.
ResultStatusList는 items[{label,status,kind}]가 필요하다. kind는 success, warning, failure, info 중 하나다. 버튼이나 질문·입력과 섞지 않는다.
Diagram은 source에 flowchart 또는 graph와 TD 또는 LR, ID 또는 ID[표시 글], --> 및 -->|간선 글|을 쓴다. 링크나 상호작용 지시와 다른 다이어그램 문법은 지원하지 않는다. Diagram의 방향은 기본으로 TD를 쓴다.
Chart는 type(bar 또는 line), title, series[{label,points[{x,y}]}]가 필요하다. title은 카드 제목으로 표시한다. points는 한 개 이상이며 x는 비어 있지 않은 문자열, y는 숫자다. unit과 highlight는 선택이다.
bar는 계열이 하나이고 y는 0 이상이다. line은 계열이 1~3개이고 각 계열의 x 개수와 순서가 같아야 한다.
StatTiles는 items[{value,label,kind?,delta?}]를 1~6개 쓴다. kind는 success, warning, failure, info 중 하나다.
Steps는 items[{label,status,detail?}]를 한 개 이상 쓴다. status는 done, current, pending, failed 중 하나다.
MessageDigest는 받은 메시지·알림 묶음 UI다. items[{from,status,kind,where?,sent?,attachment?,context?,summary?,due?,url?}]와 references[{from,summary,where?,url?}]를 쓰며 둘을 합쳐 한 건 이상이어야 한다. title과 footer는 선택이다. url은 http 또는 https 주소 문자열만 쓴다. 항목 첫 줄에는 누가·어디서와 그 오른쪽의 상태·기한(status · due)과 원문 링크가 표시되고, 그 아래에 보낸 것, 첨부, 앞선 대화, 요점 순서로 표시되며 없는 줄은 생략된다.
ResultStatusList, Diagram, StatTiles, Steps, MessageDigest의 title은 선택이다. 값이 있으면 카드 제목으로 쓰고, 비어 있으면 부품 종류 이름을 표시한다. MessageDigest의 기본 제목은 「받은 메시지」다.
부품 속성에서 계산하는 함수 허용 목록: required, length, numeric, email, formatString, formatNumber, formatCurrency, formatDate, pluralize, and, or, not.
pluralize는 ko-KR 복수형 규칙을 쓴다. formatString은 호출마다 실제 템플릿을 한 번 해석하고 치환 결과를 재해석하지 않는다.

읽기 규칙
한 UI에 한 목적을 담는다. 비교표와 그 결과로 고르는 결정 질문은 한 목적이며 보통 표 바로 아래 질문을 둔다.
질문은 질문 문장으로 쓰고, 답할 질문이 있을 때만 Button을 둔다. 표시 문구는 한국어로 쓴다.
수치 비교·추이는 Chart, 핵심 수치 요약은 StatTiles, 순서가 있는 진행 상황은 Steps를 쓴다.
받은 메시지·알림 묶음(새 메시지 판정 결과, 알림 요약 등)은 MessageDigest 하나로 낸다. 그 UI의 root는 MessageDigest 하나이고, 펜스 앞뒤에 본문을 쓰지 않는다. 상태 문장은 footer에, 참고 건은 references에 넣는다.
결과·상태 목록, 받은 메시지·알림 묶음, Chart, StatTiles, Steps는 표시 전용이다. 같은 UI에 행동 버튼이나 질문·입력을 섞지 않는다. MessageDigest의 원문 링크는 원문을 열기만 하고 답을 수집하지 않는다.

사용 예시
결정 받기 — 선택지 설명과 추천을 붙이고 실제 선택은 비워 둔다.
\`\`\`${tag}
surface("decision-1")
root = ChoicePicker(label="어느 방식으로 진행할까요?", options=[{label: "먼저 시험", value: "trial"}, {label: "바로 적용", value: "apply"}], value=[], extensions={agentUiChoiceHints: {trial: {description: "작은 범위에서 먼저 확인합니다.", recommended: true}, apply: {description: "전체에 적용합니다."}}})
\`\`\`
입력 받기 — 같은 검토의 복수 선택, 승인 카드와 항목별 판정 목록을 한 UI에 모은다.
\`\`\`${tag}
surface("input-1")
$/scope = []
root = Column(children=["scope", "approval", "verdicts"])
scope = ChoicePicker(label="어떤 항목을 검토할까요?", options=[{label: "문구", value: "copy"}, {label: "배치", value: "layout"}], value=$/scope, variant="multipleSelection", ?required("검토할 항목을 골라 주세요."))
approval = ApprovalCard(question="검토 초안을 만들까요?", operation="검토-초안.md 파일 새로 작성", target="docs 폴더", reversible=true)
verdicts = VerdictList(question="검토 의견을 어떻게 처리할까요?", options=[{id: "keep", label: "반영"}, {id: "hold", label: "보류"}], items=[{id: "title", label: "제목 수정", description: "제목을 짧게 다듬습니다."}, {id: "order", label: "항목 순서 정리"}])
\`\`\`
결과 요약 — 결과·상태 목록은 별도 UI로 보여 준다.
\`\`\`${tag}
surface("status-1")
root = ResultStatusList(items=[{label: "문구 검사", status: "통과", kind: "success"}, {label: "배치 검사", status: "추가 확인 필요", kind: "warning"}], title="화면 검토 결과")
\`\`\`
비교표 — 같은 결정에 필요한 질문을 바로 아래 둔다.
\`\`\`${tag}
surface("compare-1")
root = Column(children=["table", "choice"])
table = ComparisonTable(targets=["안 A", "안 B"], rows=[{criterion: "검토 범위", cells: ["문구", "문구와 배치"]}])
choice = ChoicePicker(label="어느 안을 검토할까요?", options=[{label: "안 A", value: "a"}, {label: "안 B", value: "b"}], value=[])
\`\`\`
다이어그램 — 절차를 순서도로 요약한다.
\`\`\`${tag}
surface("diagram-1")
root = Diagram(source="""flowchart TD
A[초안 작성] -->|검토 요청| B[검토]
B --> C[완료]""", title="초안 검토 절차")
\`\`\`
결과 시각화 — 수치 비교와 핵심 수치를 함께 보여 준다.
\`\`\`${tag}
surface("visual-1")
root = Column(children=["chart", "stats"])
chart = Chart(type="bar", title="처리 시간", series=[{label: "처리 시간", points: [{x: "변경 전", y: 5}, {x: "변경 후", y: 2}]}], unit="초")
stats = StatTiles(items=[{value: "3초", label: "단축 시간"}], title="처리 시간 개선 요약")
\`\`\`
반복 자식 — 각 항목의 이름을 템플릿으로 표시한다.
\`\`\`${tag}
surface("member-list")
$/members = [{name: "가람"}, {name: "다온"}]
root = Column(_template($/members, member))
member = Text($name)
\`\`\`
받은 메시지 묶음 — 새로 받은 메시지와 참고 건을 카드 하나로 보여 준다.
\`\`\`${tag}
surface("digest-1")
root = MessageDigest(title="Slack 새 메시지 · 09:00", items=[{from: "보낸 사람 A", where: "DM", sent: "화면 캡처 한 장", attachment: "preview.png — 설정 화면 캡처", context: "설정 메뉴가 어디에 있나요?", summary: "설정 메뉴 위치를 알려 달라는 질문", status: "직접 판단", kind: "failure", url: "https://example.com/messages/1"}, {from: "보낸 사람 B", where: "DM", sent: "다음 주 워크숍 안내", summary: "참석하려면 기한까지 신청해야 한다.", status: "직접 신청", due: "금요일까지", kind: "warning", url: "https://example.com/messages/2"}], references=[{from: "보낸 사람 C", where: "#general", summary: "일정 확인", url: "https://example.com/messages/3"}, {from: "보낸 사람 D", where: "#general", summary: "이모지 반응"}], footer="대기모드 계속 감시 중")
\`\`\``;
}

export function appendInstructions<T extends { appendSystemPrompt?: string[] }>(request: T, build = instructions): T {
  try {
    return { ...request, appendSystemPrompt: [...(request.appendSystemPrompt ?? []), build()] };
  } catch {
    return request;
  }
}
