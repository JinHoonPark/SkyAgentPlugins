import type { Component } from "./a2ui.ts";

export const instructionExamples = [
  {
    title: "결정 받기",
    description: "선택지 설명과 추천을 붙이고 실제 선택은 비워 둔다.",
    brief: "설명·추천, 초기 선택 없음",
    body: `surface("decision-1")
root = ChoicePicker(label="어느 방식으로 진행할까요?", options=[{label: "먼저 시험", value: "trial"}, {label: "바로 적용", value: "apply"}], value=[], extensions={agentUiChoiceHints: {trial: {description: "작은 범위에서 먼저 확인합니다.", recommended: true}, apply: {description: "전체에 적용합니다."}}})
`,
  },
  {
    title: "입력 받기",
    description: "같은 검토의 복수 선택, 승인 카드와 항목별 판정 목록을 한 UI에 모은다.",
    brief: "한 검토의 복수 선택·승인·항목 판정",
    body: `surface("input-1")
$/scope = []
root = Column(children=["scope", "approval", "verdicts"])
scope = ChoicePicker(label="어떤 항목을 검토할까요?", options=[{label: "문구", value: "copy"}, {label: "배치", value: "layout"}], value=$/scope, variant="multipleSelection", ?required("검토할 항목을 골라 주세요."))
approval = ApprovalCard(question="검토 초안을 만들까요?", operation="검토-초안.md 파일 새로 작성", target="docs 폴더", reversible=true)
verdicts = VerdictList(question="검토 의견을 어떻게 처리할까요?", options=[{id: "keep", label: "반영"}, {id: "hold", label: "보류"}], items=[{id: "title", label: "제목 수정", description: "제목을 짧게 다듬습니다."}, {id: "order", label: "항목 순서 정리"}])
`,
  },
  {
    title: "결과 요약",
    description: "결과·상태 목록은 별도 UI로 보여 준다.",
    brief: "별도 UI",
    body: `surface("status-1")
root = ResultStatusList(items=[{label: "문구가 기준을 충족하나요?", status: "예", kind: "success"}, {label: "좁은 화면에서도 배치가 맞나요?", status: "확정 못 함", kind: "warning", detail: "현재 검토 자료에는 좁은 화면의 캡처가 없습니다."}], title="화면 검토 결과")
`,
  },
  {
    title: "비교표",
    description: "같은 결정에 필요한 질문을 바로 아래 둔다.",
    brief: "표 바로 아래 결정 질문",
    body: `surface("compare-1")
root = Column(children=["table", "choice"])
table = ComparisonTable(targets=["안 A", "안 B"], rows=[{criterion: "검토 범위", cells: ["문구", "문구와 배치"]}])
choice = ChoicePicker(label="어느 안을 검토할까요?", options=[{label: "안 A", value: "a"}, {label: "안 B", value: "b"}], value=[])
`,
  },
  {
    title: "다이어그램",
    description: "절차를 순서도로 요약한다.",
    brief: "절차",
    body: `surface("diagram-1")
root = Diagram(source="""flowchart TD
A[초안 작성] -->|검토 요청| B[검토]
B --> C[완료]""", title="초안 검토 절차")
`,
  },
  {
    title: "결과 시각화",
    description: "수치 비교와 핵심 수치를 함께 보여 준다.",
    brief: "비교·요약",
    body: `surface("visual-1")
root = Column(children=["chart", "stats"])
chart = Chart(type="bar", title="처리 시간", series=[{label: "처리 시간", points: [{x: "변경 전", y: 5}, {x: "변경 후", y: 2}]}], unit="초")
stats = StatTiles(items=[{value: "3초", label: "단축 시간"}], title="처리 시간 개선 요약")
`,
  },
  {
    title: "반복 자식",
    description: "각 항목의 이름을 템플릿으로 표시한다.",
    brief: "항목 이름",
    body: `surface("member-list")
$/members = [{name: "가람"}, {name: "다온"}]
root = Column(_template($/members, member))
member = Text($name)
`,
  },
  {
    title: "받은 메시지 묶음",
    description: "새로 받은 메시지와 참고 건을 카드 하나로 보여 준다.",
    brief: "새 메시지·참고 건 한 카드",
    body: `surface("digest-1")
root = MessageDigest(title="Slack 새 메시지 · 09:00", items=[{from: "보낸 사람 A", where: "DM", sent: "화면 캡처 한 장", attachment: "preview.png — 설정 화면 캡처", context: "설정 메뉴가 어디에 있나요?", summary: "설정 메뉴 위치를 알려 달라는 질문", status: "직접 판단", kind: "failure", url: "https://example.com/messages/1"}, {from: "보낸 사람 B", where: "DM", sent: "다음 주 워크숍 안내", summary: "참석하려면 기한까지 신청해야 한다.", status: "직접 신청", due: "금요일까지", kind: "warning", url: "https://example.com/messages/2"}], references=[{from: "보낸 사람 C", where: "#general", summary: "일정 확인", url: "https://example.com/messages/3"}, {from: "보낸 사람 D", where: "#general", summary: "이모지 반응"}], footer="대기모드 계속 감시 중")
`,
  },
  {
    title: "선택 카드",
    description: "안마다 다른 설명을 보고 카드 두 개 중 하나를 고른다.",
    brief: "안마다 다른 설명과 단일 선택",
    body: `surface("card-choice")
$/plan = []
root = Row(children=["a", "b"])
a = Card(child="aBody", weight=1, value=$/plan, label="어느 안?", option="안 A", ?required("안을 골라 주세요."))
b = Card(child="bBody", weight=1, value=$/plan, label="어느 안?", option="안 B")
aBody = Text("지금 화면에서 문구만 다듬기\n오늘 바로 반영")
bBody = Text("사용자 인터뷰로 시작\n화면 구조를 새로 설계\n시험 배포 뒤 전체 적용")
`,
  },
];

/** 부품마다 그 부품이 화면의 중심이 되도록 만든 전용 예시. 배치용으로는 Column·Row·Card·Text만 함께 쓴다. */
const parts = [
  ["Column", "부품을 세로로 배치합니다.", `surface("column-example")
root = Column(children=["first", "second", "third"])
first = Text("1단계 · 자료 모으기")
second = Text("2단계 · 초안 쓰기")
third = Text("3단계 · 검토하기")`],
  ["Row", "부품을 가로로 배치합니다.", `surface("row-example")
root = Row(children=["left", "middle", "right"])
left = Text("왼쪽")
middle = Text("가운데")
right = Text("오른쪽")`],
  ["Card", "부품을 카드 안에 배치합니다. value·option·label을 함께 지정하면 단일 선택 카드가 됩니다.", `surface("card-example")
root = Card(child="notice")
notice = Text("카드 안의 내용은 테두리로 묶여 보입니다.")`],
  ["Text", "문장을 표시합니다.", `surface("text-example")
root = Column(children=["body", "caption"])
body = Text("본문 문장은 기본 크기로 표시합니다.")
caption = Text("보조 설명은 caption 변형으로 작게 표시합니다.", variant="caption")`],
  ["Divider", "내용 사이에 구분선을 표시합니다.", `surface("divider-example")
root = Column(children=["above", "line", "below"])
above = Text("구분선 위의 내용")
line = Divider()
below = Text("구분선 아래의 내용")`],
  ["Button", "질문에 답하는 버튼을 표시합니다.", `surface("button-example")
root = Column(children=["guide", "confirm"])
guide = Text("검토를 마쳤으면 확인을 눌러 주세요.")
confirm = Button(child="caption", action={event: {name: "확인"}})
caption = Text("확인")`],
  ["ChoicePicker", "선택지에서 답을 고릅니다.", `surface("choice-picker-example")
root = ChoicePicker(label="회의할 수 있는 요일을 모두 골라 주세요.", options=[{label: "월요일", value: "mon"}, {label: "수요일", value: "wed"}, {label: "금요일", value: "fri"}], value=[], variant="multipleSelection")`],
  ["CheckBox", "항목의 선택 여부를 입력합니다.", `surface("check-box-example")
root = CheckBox(label="검토를 마쳤나요?", value=false)`],
  ["ApprovalCard", "작업의 승인 여부를 묻습니다.", `surface("approval-card-example")
root = ApprovalCard(question="보고서 초안을 만들까요?", operation="보고서-초안.md 파일 새로 작성", target="docs 폴더", reversible=true)`],
  ["VerdictList", "여러 항목의 판정을 받습니다.", `surface("verdict-list-example")
root = VerdictList(question="검토 의견을 어떻게 처리할까요?", options=[{id: "keep", label: "반영"}, {id: "hold", label: "보류"}], items=[{id: "title", label: "제목 줄이기", description: "제목을 한 줄로 다듬습니다."}, {id: "order", label: "항목 순서 정리"}, {id: "terms", label: "용어 통일"}])`],
  ["ComparisonTable", "대상을 기준별로 비교합니다.", `surface("comparison-table-example")
root = ComparisonTable(targets=["안 A", "안 B", "안 C"], rows=[{criterion: "작업 기간", cells: ["2일", "4일", "1주"]}, {criterion: "바뀌는 범위", cells: ["문구", "문구와 배치", "전체 화면"]}])`],
  ["ResultStatusList", "확인한 결과와 상태를 보여 줍니다.", `surface("result-status-list-example")
root = ResultStatusList(title="점검 결과", items=[{label: "테스트가 모두 통과했나요?", status: "예", kind: "success"}, {label: "좁은 화면에서도 배치가 맞나요?", status: "확정 못 함", kind: "warning", detail: "좁은 화면의 캡처가 아직 없습니다."}, {label: "배포 승인을 받았나요?", status: "아니오", kind: "failure"}])`],
  ["Diagram", "절차와 관계를 순서도로 보여 줍니다.", `surface("diagram-example")
root = Diagram(title="요청 처리 절차", source="""flowchart LR
A[요청 접수] --> B[검토]
B -->|승인| C[반영]
B -->|보류| D[재검토 요청]""")`],
  ["Chart", "수치 비교와 추이를 보여 줍니다.", `surface("chart-example")
root = Chart(type="line", title="주간 처리 건수", unit="건", series=[{label: "접수", points: [{x: "1주", y: 12}, {x: "2주", y: 18}, {x: "3주", y: 15}, {x: "4주", y: 22}]}, {label: "완료", points: [{x: "1주", y: 10}, {x: "2주", y: 14}, {x: "3주", y: 16}, {x: "4주", y: 20}]}])`],
  ["StatTiles", "핵심 수치를 요약합니다.", `surface("stat-tiles-example")
root = StatTiles(title="이번 주 요약", items=[{value: "22건", label: "완료", delta: "+4", kind: "success"}, {value: "3건", label: "지연", kind: "warning"}, {value: "1.2일", label: "평균 처리 시간"}])`],
  ["Steps", "순서가 있는 진행 상황을 보여 줍니다.", `surface("steps-example")
root = Steps(title="검토 진행 상황", items=[{label: "초안 작성", status: "done"}, {label: "검토", status: "current", detail: "의견 2건을 반영하는 중입니다."}, {label: "완료", status: "pending"}])`],
  ["MessageDigest", "받은 메시지와 참고 항목을 묶어 보여 줍니다.", `surface("message-digest-example")
root = MessageDigest(title="새 메시지", items=[{from: "보낸 사람 A", where: "DM", sent: "회의 시간 변경 요청", summary: "목요일 회의를 금요일 오전으로 옮길 수 있는지 묻는다.", status: "답장 필요", due: "오늘", kind: "warning"}], references=[{from: "보낸 사람 B", where: "#공지", summary: "사무실 점검 안내"}], footer="최근 1시간 기준")`],
] satisfies [Component["component"], string, string][];

export const galleryParts = parts.map(([name, description, body]) => ({ name, description, body }));

/** 갤러리가 미리 보여 주는 모든 예시. 조합 예시(지침 예시와 같다) 다음에 부품 전용 예시가 온다. */
export const galleryExamples = [...instructionExamples, ...galleryParts];
