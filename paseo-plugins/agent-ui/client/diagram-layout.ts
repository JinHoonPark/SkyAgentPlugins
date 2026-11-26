import type { Flowchart } from "../shared/flowchart.ts";
import dagre from "./vendor/dagre.js";

export type Point = { x: number; y: number };
export type LabelBox = { text: string; width: number; height: number };
type PositionedBox = LabelBox & Point;
type Node = PositionedBox & { id: string };
type Edge = { from: string; to: string; points: Point[]; label?: PositionedBox };
export type DiagramLayout = { width: number; height: number; nodes: Node[]; edges: Edge[] };

function labelBox(label: string, fontSize: number, maxWidth: number): LabelBox {
  const limit = Math.floor((maxWidth - 24) / (fontSize * 1.2));
  const lines = label.split("\n").flatMap(line => {
    const chars = Array.from(line);
    return Array.from({ length: Math.max(1, Math.ceil(chars.length / limit)) },
      (_, i) => chars.slice(i * limit, (i + 1) * limit).join(""));
  });
  return {
    text: lines.join("\n"),
    width: Math.ceil(Math.max(...lines.map(line => Array.from(line).length), 1) * fontSize * 1.2 + 24),
    height: lines.length * (fontSize + 6) + 12,
  };
}

// 곡선 변환은 orchestration-graph의 client/motion-logic.ts basisPoints를 이식했다. 출처는 vendor/NOTICE.md를 참조한다.
const curveSegmentMaxLength = 16;
const curveFlatness = 0.2;

/** d3 curveBasis의 끝점 보간과 cubic B-spline 가중치를 적용해 꺾인 경로를 짧은 선분의 곡선으로 바꾼다. */
export function curvePoints(points: Point[]): Point[] {
  if (points.length < 3) return points;
  const result: Point[] = [points[0]];
  const blend = (a: Point, b: Point, wa: number, wb: number, divisor: number): Point => ({
    x: (a.x * wa + b.x * wb) / divisor,
    y: (a.y * wa + b.y * wb) / divisor,
  });
  const addLine = (to: Point) => {
    const from = result[result.length - 1];
    const count = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / curveSegmentMaxLength));
    for (let i = 1; i <= count; i++) {
      result.push({ x: from.x + (to.x - from.x) * i / count, y: from.y + (to.y - from.y) * i / count });
    }
  };
  const midpoint = (a: Point, b: Point) => blend(a, b, 1, 1, 2);
  const flatness = (p: Point, a: Point, b: Point) => {
    const span = Math.hypot(b.x - a.x, b.y - a.y);
    return span === 0 ? Math.hypot(p.x - a.x, p.y - a.y)
      : Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / span;
  };
  const cubic = (a: Point, b: Point, c: Point, d: Point): void => {
    const length = Math.hypot(b.x - a.x, b.y - a.y) + Math.hypot(c.x - b.x, c.y - b.y) + Math.hypot(d.x - c.x, d.y - c.y);
    if (length <= curveSegmentMaxLength && Math.max(flatness(b, a, d), flatness(c, a, d)) <= curveFlatness) {
      result.push(d);
      return;
    }
    const ab = midpoint(a, b), bc = midpoint(b, c), cd = midpoint(c, d);
    const abc = midpoint(ab, bc), bcd = midpoint(bc, cd), middle = midpoint(abc, bcd);
    cubic(a, ab, abc, middle);
    cubic(middle, bcd, cd, d);
  };
  addLine(blend(points[0], points[1], 5, 1, 6));
  const addBasis = (a: Point, b: Point, c: Point) => cubic(
    result[result.length - 1], blend(a, b, 2, 1, 3), blend(a, b, 1, 2, 3),
    { x: (a.x + 4 * b.x + c.x) / 6, y: (a.y + 4 * b.y + c.y) / 6 },
  );
  for (let i = 2; i < points.length; i++) addBasis(points[i - 2], points[i - 1], points[i]);
  addBasis(points[points.length - 2], points[points.length - 1], points[points.length - 1]);
  addLine(points[points.length - 1]);
  return result;
}

export function layoutDiagram(flow: Flowchart): DiagramLayout {
  const graph = new dagre.graphlib.Graph({ multigraph: true, directed: true });
  graph.setGraph({ rankdir: flow.direction === "TD" ? "TB" : "LR", marginx: 18, marginy: 18, nodesep: 36, ranksep: 56 });
  graph.setDefaultEdgeLabel(() => ({}));
  const indices = new Map(flow.nodes.map(({ id }, index) => [id, "n" + index]));
  const nodes = flow.nodes.map(({ id, label }) => {
    const box = labelBox(label, 14, 252);
    const width = Math.max(box.width, 72);
    graph.setNode(indices.get(id)!, { width, height: box.height });
    return { id, ...box, width };
  });
  const edges = flow.edges.map(({ from, to, label }, index) => {
    const box = label ? labelBox(label, 12, 170) : undefined;
    graph.setEdge(indices.get(from)!, indices.get(to)!, box ? { width: box.width, height: box.height, labelpos: "c" } : {}, String(index));
    return { from, to, box, key: String(index) };
  });

  dagre.layout(graph);
  const { width, height } = graph.graph();
  return { width: Math.ceil(width), height: Math.ceil(height),
    nodes: nodes.map(node => ({ ...node, ...(graph.node(indices.get(node.id)!) as Point) })),
    edges: edges.map(({ from, to, box, key }) => {
      const { points, x, y } = graph.edge(indices.get(from)!, indices.get(to)!, key) as { points: Point[]; x?: number; y?: number };
      return { from, to, points: curvePoints(points), ...(box && x !== undefined && y !== undefined ? { label: { ...box, x, y } } : {}) };
    }) };
}
