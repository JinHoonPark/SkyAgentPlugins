import React, { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import type { Component, Json } from "../shared/a2ui.ts";
import type { PartColors } from "./decision-options.tsx";
import { display, type Scope } from "./functions.ts";
import { estimateTextWidth } from "./text-size.ts";
import { tableCellPadding, tableColumnWidths, tableMaxWidth } from "./table-widths.ts";

const measurementKey = (text: string, header: boolean) => JSON.stringify([header, text]);
const horizontalLimit = tableMaxWidth - tableCellPadding * 2 - 1;

export function ComparisonTableView({ part, data, scope, colors }: {
  part: Extract<Component, { component: "ComparisonTable" }>; data: Json; scope: Scope; colors: PartColors;
}) {
  const [measured, setMeasured] = useState<ReadonlyMap<string, number>>(new Map());
  const resolve = (entry: Json) => display(entry, data, scope);
  const rows = [
    ["기준", ...part.targets.map(resolve)],
    ...part.rows.map(({ criterion, cells }) => [resolve(criterion), ...cells.map(resolve)]),
  ];
  const widths = tableColumnWidths(rows, (text, header) =>
    measured.get(measurementKey(text, header)) ?? estimateTextWidth(text));
  const labels = new Map(rows.flatMap((row, i) => row.map(text => [measurementKey(text, i === 0), { text, header: i === 0 }] as const)));

  return <View style={{ minWidth: 0, alignSelf: "stretch" }}>
    <View aria-hidden pointerEvents="none" style={{
      position: "absolute", width: horizontalLimit, height: 0, overflow: "hidden", opacity: 0,
    }}>
      {[...labels].map(([key, { text, header }]) =>
        <Text key={key} style={{ alignSelf: "flex-start", fontSize: 14, fontWeight: header ? "600" : "400" }}
          onLayout={({ nativeEvent }) => {
            const width = nativeEvent.layout.width;
            setMeasured(old => old.get(key) === width ? old : new Map(old).set(key, width));
          }}>{text}</Text>)}
    </View>
    <ScrollView horizontal nestedScrollEnabled accessibilityLabel="비교표 가로 스크롤" testID="agent-ui-comparison-scroll"
      style={{ alignSelf: "stretch", minWidth: 0 }}>
      <View style={{ borderWidth: 1, borderColor: colors.border }}>
        {rows.map((row, index) => <View key={index} style={{ flexDirection: "row" }}>
          {row.map((text, column) => <View testID={"agent-ui-comparison-column-" + column} key={column}
            style={{ width: widths[column], paddingHorizontal: tableCellPadding, paddingVertical: 6,
              borderRightWidth: column + 1 < row.length ? 1 : 0, borderTopWidth: index > 0 ? 1 : 0,
              borderColor: colors.border, backgroundColor: index === 0 ? colors.surface2 : colors.surface1 }}>
            <Text selectable style={{ color: colors.foreground, fontSize: 14, fontWeight: index === 0 ? "600" : "400" }}>{text}</Text>
          </View>)}
        </View>)}
      </View>
    </ScrollView>
  </View>;
}
