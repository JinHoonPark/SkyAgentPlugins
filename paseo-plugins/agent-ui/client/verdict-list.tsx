import React from "react";
import { Text, View } from "react-native";
import type { Json, VerdictList } from "../shared/a2ui.ts";
import { DecisionOptions, type PartColors } from "./decision-options.tsx";
import { display, type Scope } from "./functions.ts";

export function VerdictListView({ part, data, scope, colors, locked, selected, onSelect }: {
  part: VerdictList; data: Json; scope: Scope; colors: PartColors; locked: boolean;
  selected: (item: string) => string | undefined; onSelect: (item: string, option: string) => void;
}) {
  const options = part.options.map(({ id, label }) => ({ id, label: display(label, data, scope) }));
  const items = part.items.map(item => ({ ...item, value: selected(item.id) }));
  const count = items.filter(item => item.value !== undefined).length;
  return <View style={{ gap: 8, minWidth: 0 }}>
    <Text selectable style={{ color: colors.foreground, fontWeight: "600" }}>{display(part.question, data, scope)}</Text>
    <Text accessibilityLiveRegion="polite" style={{ color: colors.foregroundMuted }}>{count + "/" + items.length + " 판정됨"}</Text>
    {items.map(({ id, label, description, value }) => <View key={id} style={{ gap: 4, minWidth: 0,
      borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 8 }}>
      <Text selectable style={{ color: colors.foreground }}>{display(label, data, scope)}</Text>
      {description !== undefined && <Text selectable style={{ color: colors.foregroundMuted }}>{display(description, data, scope)}</Text>}
      <DecisionOptions options={options} selected={value} {...{ colors, locked }} onSelect={option => onSelect(id, option)} />
    </View>)}
  </View>;
}
