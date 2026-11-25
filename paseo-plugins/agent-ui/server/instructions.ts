export const catalog = `A2UI 1.0 메시지: createSurface(surfaceId, catalogId, components, dataModel), updateComponents(surfaceId, components), updateDataModel(surfaceId, path?, value), deleteSurface(surfaceId). 한 호출은 같은 surfaceId만 사용하고 생성은 한 번만 한다. 삭제한 ID도 재생성하지 않는다.
catalogId는 https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json이다. createSurface의 dataModel은 객체다. updateDataModel의 path를 생략하거나 /를 쓰면 전체를 교체한다. value가 null이면 해당 경로를 지운다. 경로 토큰에서 ~1은 /, ~0은 ~다.
각 부품은 id, component와 선택적인 weight를 갖는다. 부품 목록은 평평하며 id가 root인 부품이 있어야 한다.
Column과 Row는 children(ID 배열 또는 {componentId,path}), justify(start, center, end, spaceBetween, spaceAround, spaceEvenly, stretch), align(start, center, end, stretch)을 쓴다. Card는 child(ID), Text는 text와 variant(body, caption), Divider는 axis(horizontal, vertical), Button은 child(ID), action.event(name, context?, userMessage?)와 variant(default, primary, borderless)를 쓴다.
ChoicePicker는 label, options({label,value} 배열), value(문자열 배열 또는 {"@path":"/…"}), variant(mutuallyExclusive, multipleSelection), displayStyle(checkbox, chips), filterable을 쓴다. CheckBox는 label과 불리언 또는 경로 참조 value를 쓴다. TextField는 label, 문자열 또는 경로 참조 value, placeholder와 variant(shortText, longText)를 쓴다. text와 label은 리터럴 또는 {"@path":"/…"}다. 입력 부품의 @checks는 [{condition,message?}] 형식이다. condition은 {"@path":"/…"} 또는 {"@call":"required","args":{"value":…}}만 지원한다.
추천은 dataModel.recommended = { <ChoicePicker id>: <선택지 value> }로 표시한다.`;

export const instructions = `[AGENT-UI-FREEFORM-M1]\n식별 문구: AGENT-UI-FREEFORM-M1
이 세션에는 UI를 표시하는 a2ui_render 도구가 있다. 부품을 자유롭게 조립한다.
사용자와 대화하는 팀장 에이전트만 쓰고 워커로 지시받은 에이전트는 쓰지 않는다.
질문이 여럿이면 한 UI에 모아 낸다. 한 턴에 질문 UI는 하나. 질문에는 ChoicePicker의 label 필수. 질문 UI를 낸 뒤 턴 종료.
질문 도구와 권한 승인은 기존 기능을 사용하고 UI를 내지 않는다.
형식 오류 뒤 한 번 교정하고 재실패 시 같은 질문과 선택지를 일반 문장으로 쓴다.
렌더러가 값 모으기, 「보내기」·「입력창에 담기」, 페이지 나눔과 [이전]·[다음], “N/M 선택됨”, “(미선택)”, 응답됨 잠금을 붙인다. 이 동작을 부품으로 만들지 않는다.
예시 — 결정 받기: Column에 label이 "어떤 재시도 전략을 적용할까요?"인 ChoicePicker를 두고, options에 고정 간격(fixed)과 지수 백오프(backoff)를 담고 dataModel.recommended에 backoff를 지정한다.
예시 — 입력 받기: Column에 이름과 메모를 받는 TextField 두 개와 동의를 받는 CheckBox를 두고, 각 value에 {"@path":"/name"}, {"@path":"/note"}, {"@path":"/consent"}를 쓴다.
예시 — 결과 요약: Column에 "검사 결과", "완료", "통과 8건 · 실패 0건"을 담은 Text를 배치한다.
${catalog}`;
