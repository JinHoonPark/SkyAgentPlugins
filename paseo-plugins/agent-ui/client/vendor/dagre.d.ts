// dagre.js는 `npm run vendor:dagre`가 만든 자족 번들이다. 설치본에는 node_modules가 없고,
// 호스트는 선언 파일의 import/export를 전부 타입 의존성으로 해석하므로 바깥 패키지를 참조할 수 없다.
// orchestration-graph의 선언에서 이식했다. 다이어그램의 여백과 그래프 크기 조회를 추가했다.

interface DagreGraphLabel {
  rankdir?: string;
  nodesep?: number;
  ranksep?: number;
  marginx?: number;
  marginy?: number;
}

interface DagreNodeLabel {
  width?: number;
  height?: number;
}

declare class DagreGraph {
  constructor(options?: { directed?: boolean; multigraph?: boolean; compound?: boolean });
  setGraph(label: DagreGraphLabel): this;
  setDefaultEdgeLabel(label: () => unknown): this;
  setNode(id: string, label?: DagreNodeLabel): this;
  setEdge(v: string, w: string, label?: unknown, name?: string): this;
  graph(): { width: number; height: number };
  node(id: string): unknown;
  edge(v: string, w: string, name?: string): unknown;
}

declare const dagre: {
  graphlib: { Graph: typeof DagreGraph };
  layout(graph: DagreGraph, options?: DagreGraphLabel): void;
};

export default dagre;
