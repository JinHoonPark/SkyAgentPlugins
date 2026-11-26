import React from "react";
import { Text, View } from "react-native";
import type { Component, Json } from "../shared/a2ui.ts";
import type { PartColors } from "./decision-options.tsx";
import { display, type Scope } from "./functions.ts";
import { statusColor } from "./status-color.ts";

export function ResultStatusListView({ part, data, scope, colors }: {
  part: Extract<Component, { component: "ResultStatusList" }>; data: Json; scope: Scope; colors: PartColors;
}) {
  return <View style={{ gap: 6, minWidth: 0 }}>
    {part.items.map(({ label, status, kind }, index) => {
      const color = colors[statusColor[kind]];
      return <View key={index} style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between",
        borderLeftWidth: 3, borderLeftColor: color, backgroundColor: colors.surface1,
        borderRadius: 6, gap: 8, padding: 8 }}>
        <Text selectable style={{ color: colors.foreground, flexShrink: 1 }}>{display(label, data, scope)}</Text>
        <Text selectable testID={"agent-ui-result-" + kind} style={{ color, fontWeight: "600", flexShrink: 1 }}>
          {display(status, data, scope)}
        </Text>
      </View>;
    })}
  </View>;
}
