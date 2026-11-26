// 선분과 테두리 삼각형 화살촉은 orchestration-graph의 graph-canvas.tsx에서 이식했다.
// 애니메이션·상호작용을 걷어내고 Dagre의 고정 좌표에 직접 그린다. 출처는 vendor/NOTICE.md를 참조한다.
import React, { useMemo } from "react";
import { ScrollView, Text, View } from "react-native";
import { parseFlowchart } from "../shared/flowchart.ts";
import type { PartColors } from "./decision-options.tsx";
import { layoutDiagram, type Point } from "./diagram-layout.ts";

const headWidth = 9;
const headHeight = 8;

function Segment({ from, to, head, colors }: { from: Point; to: Point; head: boolean; colors: PartColors }) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (!length) return null;
  const rotation = Math.atan2(dy, dx) + "rad";
  return <View pointerEvents="none" style={{
    position: "absolute", left: from.x, top: from.y - 1, width: length, height: 2,
    backgroundColor: colors.foregroundMuted, transformOrigin: "0 50%", transform: [{ rotate: rotation }],
  }}>
    {head && <View testID="agent-ui-diagram-arrow" style={{
      position: "absolute", right: 0, top: 1 - headHeight / 2, width: 0, height: 0,
      borderLeftWidth: headWidth, borderTopWidth: headHeight / 2, borderBottomWidth: headHeight / 2,
      borderLeftColor: colors.accent, borderTopColor: colors.surface1, borderBottomColor: colors.surface1,
    }} />}
  </View>;
}

export function DiagramView({ source, colors }: { source: string; colors: PartColors }) {
  const layout = useMemo(() => layoutDiagram(parseFlowchart(source)), [source]);
  return <View style={{ minWidth: 0, alignSelf: "stretch", backgroundColor: colors.surface1 }}>
    <ScrollView nestedScrollEnabled testID="agent-ui-diagram-scroll-y" accessibilityLabel="다이어그램 세로 스크롤"
      style={{ height: Math.min(layout.height, 360), flexGrow: 0 }}>
      <ScrollView horizontal nestedScrollEnabled testID="agent-ui-diagram-scroll-x" accessibilityLabel="다이어그램 가로 스크롤"
        style={{ height: layout.height, flexGrow: 0 }}>
        <View style={{ width: layout.width, height: layout.height, position: "relative" }}>
          {layout.edges.map(({ points }, index) => {
            const segments = points.slice(1).map((to, i) => ({ from: points[i], to }))
              .filter(({ from, to }) => from.x !== to.x || from.y !== to.y);
            return <React.Fragment key={index}>{segments.map(({ from, to }, i) =>
              <Segment key={i} {...{ from, to, colors }} head={i === segments.length - 1} />)}</React.Fragment>;
          })}
          {layout.nodes.map(({ id, x, y, width, height, text }) => <View key={id} testID="agent-ui-diagram-node"
            style={{ position: "absolute", left: x - width / 2, top: y - height / 2, width, height,
              borderColor: colors.border, borderWidth: 1, borderRadius: 8, justifyContent: "center", alignItems: "center",
              backgroundColor: colors.surface2 }}>
            <Text selectable allowFontScaling={false}
              style={{ fontSize: 14, lineHeight: 20, textAlign: "center", color: colors.foreground }}>{text}</Text>
          </View>)}
          {layout.edges.map(({ label }, index) => label && <View pointerEvents="none" testID="agent-ui-diagram-edge-label" key={index}
            style={{ position: "absolute", left: label.x - label.width / 2, top: label.y - label.height / 2,
              width: label.width, height: label.height, justifyContent: "center", alignItems: "center",
              backgroundColor: colors.surface1, borderRadius: 4 }}>
            <Text allowFontScaling={false} style={{ color: colors.foreground, fontSize: 12, lineHeight: 18, textAlign: "center" }}>
              {label.text}
            </Text>
          </View>)}
        </View>
      </ScrollView>
    </ScrollView>
  </View>;
}
