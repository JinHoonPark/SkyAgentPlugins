import React, { useState } from "react";
import { Text, View } from "react-native";
import type { Component, Json } from "../shared/a2ui.ts";
import { barChartScale, barLabelPercent, barRowGap, barValueGutter, chartSegment, chartValueText,
  lineChartLabels, lineChartLayout, shouldStackBars } from "./chart-layout.ts";
import type { PartColors } from "./decision-options.tsx";
import { display, type Scope } from "./functions.ts";

type Chart = Extract<Component, { component: "Chart" }>;
const plotHeight = 168;
const seriesColors = ["accent", "statusSuccess", "statusWarning"] as const;

function Bars({ points, highlight, colors }: { points: Chart["series"][number]["points"]; highlight?: string; colors: PartColors }) {
  const [width, setWidth] = useState(0);
  const stacked = shouldStackBars(width);
  const { ratios, ticks } = barChartScale(points.map(({ y }) => y));
  const labelWidth = `${barLabelPercent}%` as const;
  return <View style={{ gap: barRowGap }} onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
    {points.map(({ x, y }, index) => {
      const highlighted = x === highlight;
      const position = `${ratios[index] * 100}%` as const;
      const label = <Text selectable style={{ ...(stacked ? { maxWidth: "100%" as const } : { width: labelWidth, flexShrink: 0 }),
        color: colors.foreground, fontSize: 12 }}>{x}</Text>;
      const value = <Text selectable numberOfLines={1} style={{
        ...(stacked ? {} : { position: "absolute" as const, left: position, marginLeft: 5, width: barValueGutter - 5 }),
        color: colors.foreground, fontSize: 12, fontWeight: highlighted ? "700" : "400",
      }}>{chartValueText(y)}</Text>;
      return <View key={index} style={stacked ? { gap: 4, minWidth: 0 }
        : { flexDirection: "row", alignItems: "center", gap: barRowGap, minHeight: 26 }}>
        {stacked ? <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 4 }}>
          {label}
          {value}
        </View> : label}
        <View style={stacked ? undefined : { flex: 1, marginRight: barValueGutter, minHeight: 22, justifyContent: "center" }}>
          <View style={{ height: 12, borderRadius: 6, backgroundColor: colors.surface2 }}>
            <View style={{ width: position, height: 12, borderRadius: 6,
              backgroundColor: highlighted ? colors.accent : colors.foregroundMuted, opacity: highlighted ? 1 : 0.45 }} />
          </View>
          {!stacked && value}
        </View>
      </View>;
    })}
    <View style={{ flexDirection: "row", gap: barRowGap }}>
      {!stacked && <View style={{ width: labelWidth }} />}
      <View style={{ flex: 1, marginRight: stacked ? 0 : barValueGutter, flexDirection: "row", justifyContent: "space-between",
        borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 4 }}>
        {ticks.map((value, index) => <View key={index} style={{ flex: 1, alignItems: index === 0 ? "flex-start" : index === 1 ? "center" : "flex-end" }}>
          <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>{chartValueText(value)}</Text>
        </View>)}
      </View>
    </View>
  </View>;
}

function Lines({ series, colors, data, scope }: { series: Chart["series"]; colors: PartColors; data: Json; scope: Scope }) {
  const [width, setWidth] = useState(0);
  const { ticks, points } = lineChartLayout(series, width, plotHeight);
  const categories = series[0].points;
  const labels = lineChartLabels(points[0], width);
  return <View style={{ gap: 8 }}>
    <View style={{ flexDirection: "row", gap: 6, paddingTop: 18 + 12 * (series.length - 1) }}>
      <View style={{ width: 54, height: plotHeight }}>
        {ticks.map((value, index) => <Text key={index} style={{ position: "absolute", right: 0, top: index * plotHeight / 2 - 7,
          color: colors.foregroundMuted, fontSize: 11 }}>{chartValueText(value)}</Text>)}
      </View>
      <View style={{ flex: 1, minWidth: 0 }} onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
        <View style={{ height: plotHeight }}>
          {ticks.map((_, index) => <View key={index} style={{ position: "absolute", left: 0, right: 0,
            top: index * plotHeight / 2, height: 1, backgroundColor: colors.border }} />)}
          {width > 0 && points.map((line, seriesIndex) => <React.Fragment key={seriesIndex}>
            {line.slice(1).map((to, index) => {
              const { rotation, ...geometry } = chartSegment(line[index], to);
              return <View key={index} style={{ position: "absolute", ...geometry, height: 2,
                backgroundColor: colors[seriesColors[seriesIndex]], transformOrigin: "0 50%", transform: [{ rotate: rotation }] }} />;
            })}
          </React.Fragment>)}
          {width > 0 && points.map((line, seriesIndex) => <React.Fragment key={seriesIndex}>
            {line.map(({ x, y }, index) => {
              const color = colors[seriesColors[seriesIndex]];
              const valueBox = labels.values[index];
              return <React.Fragment key={index}>
                <View style={{ position: "absolute", left: x - 3.5, top: y - 3.5, width: 7, height: 7, borderRadius: 4, backgroundColor: color }} />
                {valueBox && <Text selectable style={{ position: "absolute", ...valueBox, top: y - 18 - 12 * seriesIndex,
                  color, textAlign: "center", fontSize: 10, fontWeight: "600" }}>
                  {chartValueText(series[seriesIndex].points[index].y)}
                </Text>}
              </React.Fragment>;
            })}
          </React.Fragment>)}
        </View>
        <View style={{ height: 36 }}>
          {categories.map(({ x }, index) => {
            const categoryBox = labels.categories[index];
            return categoryBox && <Text key={index} selectable numberOfLines={2}
              style={{ position: "absolute", top: 5, ...categoryBox, color: colors.foregroundMuted, textAlign: "center", fontSize: 11 }}>{x}</Text>;
          })}
        </View>
      </View>
    </View>
    {series.length > 1 && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
      {series.map(({ label }, index) => <View key={index} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors[seriesColors[index]] }} />
        <Text selectable style={{ color: colors.foreground, fontSize: 12 }}>{display(label, data, scope)}</Text>
      </View>)}
    </View>}
  </View>;
}

export function ChartView({ part, colors, data, scope }: { part: Chart; colors: PartColors; data: Json; scope: Scope }) {
  return <View style={{ gap: 10, minWidth: 0 }}>
    <Text selectable style={{ color: colors.foreground, fontSize: 16, fontWeight: "700" }}>{display(part.title, data, scope)}</Text>
    {part.type === "bar" ? <Bars points={part.series[0].points} highlight={part.highlight} colors={colors} />
      : <Lines {...{ colors, data, scope }} series={part.series} />}
  </View>;
}
