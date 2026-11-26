# Dagre 이식 고지

- 출처는 `SkyAgentPlugins/paseo-plugins` 커밋 `2b595d922f81deae96f74a540f108bdfdddc1940`의 `orchestration-graph/client/vendor/dagre.js`와 `dagre.d.ts`다. 실행 번들을 바이트 단위로 그대로 옮겼다. 타입 선언에는 다이어그램 여백과 그래프 크기 조회를 추가했다.
- 번들의 참조 대상인 `dagre.esm.js.LEGAL.txt`와 Dagre·Graphlib의 MIT 라이선스 사본 두 개를 같은 위치에 포함했다.
- `orchestration-graph/client/graph-canvas.tsx`의 React Native 회전 선분과 테두리 삼각형 화살촉을 `../diagram.tsx`로 이식했다. 애니메이션과 그래프 편집 동작을 제거하고 순서도의 고정 Dagre 좌표를 그리도록 조정했다.
- `orchestration-graph/client/motion-logic.ts`의 `basisPoints`(d3 curveBasis 방식 곡선 변환)를 `../diagram-layout.ts`의 `curvePoints`로 이식했다. 출처는 `SkyAgentPlugins/paseo-plugins` 커밋 `c4c041b6d524174764c272cdd538b58d730637fc`다. 함수와 상수 이름만 바꿨다.
