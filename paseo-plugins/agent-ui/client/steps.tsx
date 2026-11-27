import React, { useState } from "react";
import { Text, View } from "react-native";
import type { Component, Json } from "../shared/a2ui.ts";
import type { PartColors } from "./decision-options.tsx";
import { display, type Scope } from "./functions.ts";

type Steps = Extract<Component, { component: "Steps" }>;
const stepColor = {
  done: "statusSuccess", current: "accent", pending: "border", failed: "statusDanger",
} as const;
const markerSize = 24;
const connectorThickness = 1;

export function StepsView({ part, colors, data, scope }: { part: Steps; colors: PartColors; data: Json; scope: Scope }) {
  const [width, setWidth] = useState(0);
  const count = part.items.length;
  const horizontal = width >= count * 96;
  const columnWidth = 100 / count;
  const horizontalText = horizontal ? { maxWidth: "100%" as const, paddingHorizontal: 4 } : undefined;
  return <View onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
    <View style={{ flexDirection: horizontal ? "row" : "column", minWidth: 0 }}>
      {horizontal && part.items.slice(1).map((_, index) => <View key={index} pointerEvents="none"
        style={{ position: "absolute", left: `${(index + 0.5) * columnWidth}%`, width: `${columnWidth}%`,
          top: (markerSize - connectorThickness) / 2, height: connectorThickness, backgroundColor: colors.border }} />)}
      {part.items.map(({ label, detail, status }, index) => {
        const color = colors[stepColor[status]];
        const last = index === count - 1;
        const marker = <View style={{ width: markerSize, height: markerSize, borderWidth: 2, borderColor: color, borderRadius: markerSize / 2,
          backgroundColor: status === "current" ? color : horizontal ? colors.surface1 : undefined,
          marginBottom: horizontal ? 5 : undefined, justifyContent: "center", alignItems: "center" }}>
          {(status === "done" || status === "failed") && <Text style={{ color, fontSize: 14, fontWeight: "700" }}>
            {status === "done" ? "✓" : "✕"}
          </Text>}
        </View>;
        const title = <Text selectable style={{ ...horizontalText, fontSize: 13, color: colors.foreground,
          textAlign: horizontal ? "center" : "left", fontWeight: status === "current" ? "700" : "400" }}>
          {display(label, data, scope)}
        </Text>;
        const description = status === "current" && detail !== undefined && <Text selectable numberOfLines={1}
          style={{ ...horizontalText, marginTop: horizontal ? 2 : undefined,
            color: colors.foregroundMuted, fontSize: 11, textAlign: horizontal ? "center" : "left" }}>
          {display(detail, data, scope)}
        </Text>;

        if (horizontal) return <View key={index} style={{ flex: 1, minWidth: 0, alignItems: "center" }}>
          {marker}
          {title}
          {description}
        </View>;

        return <View key={index} style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ alignItems: "center" }}>
            {marker}
            {!last && <View style={{ flex: 1, width: 1, backgroundColor: colors.border }} />}
          </View>
          <View style={{ paddingTop: 2, paddingBottom: last ? 0 : 12, paddingHorizontal: 0, flex: 1, minWidth: 0, gap: 2 }}>
            {title}
            {description}
          </View>
        </View>;
      })}
    </View>
  </View>;
}
