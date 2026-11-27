import React from "react";
import { Text, View } from "react-native";
import type { Component, Json } from "../shared/a2ui.ts";
import type { PartColors } from "./decision-options.tsx";
import { display, type Scope } from "./functions.ts";
import { statusColor } from "./status-color.ts";

export function StatTilesView({ part, colors, data, scope }: {
  part: Extract<Component, { component: "StatTiles" }>; colors: PartColors; data: Json; scope: Scope;
}) {
  return <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
    {part.items.map(({ value, label, delta, kind }, index) => <View key={index}
      style={{ flexBasis: 120, flexGrow: 1, flexShrink: 1, minWidth: 0, maxWidth: "100%", gap: 3,
        borderRadius: 8, padding: 10, backgroundColor: colors.surface2 }}>
      <Text selectable style={{ color: kind ? colors[statusColor[kind]] : colors.foreground, fontSize: 24, fontWeight: "700" }}>
        {display(value, data, scope)}
      </Text>
      <Text selectable style={{ color: colors.foreground, fontSize: 13 }}>{display(label, data, scope)}</Text>
      {delta !== undefined && <Text selectable style={{ color: colors.foregroundMuted, fontSize: 12 }}>{display(delta, data, scope)}</Text>}
    </View>)}
  </View>;
}
