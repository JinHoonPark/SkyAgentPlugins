import React from "react";
import { Pressable, Text, View } from "react-native";
import type { PluginTimelineItemProps } from "@getpaseo/plugin/client";

export type PartColors = PluginTimelineItemProps["theme"]["colors"];

export function DecisionOptions({ options, selected, locked, colors, onSelect, primary, wide }: {
  options: readonly { id: string; label: string }[]; selected?: string;
  locked: boolean; colors: PartColors; onSelect: (id: string) => void;
  primary?: string; wide?: boolean;
}) {
  return <View style={{ flexDirection: "row", flexWrap: "wrap", gap: wide ? 8 : 6 }}>
    {options.map(({ id, label }) => {
      const checked = id === selected;
      const main = id === primary;
      return <Pressable key={id} accessibilityRole="radio" accessibilityLabel={label}
        aria-checked={checked} accessibilityState={{ checked, disabled: locked }}
        disabled={locked} onPress={() => onSelect(id)}
        style={{ borderWidth: 1, borderColor: checked || main ? colors.accent : colors.border, borderRadius: 8,
          backgroundColor: checked ? colors.accent : colors.surface2, paddingHorizontal: wide ? 14 : 10,
          paddingVertical: 6, alignItems: "center", justifyContent: "center",
          ...(wide ? { flexGrow: 1, flexBasis: 0, minHeight: 40 } : null) }}>
        <Text style={{ color: checked ? colors.accentForeground : main ? colors.accent : colors.foreground,
          fontWeight: checked || main ? "600" : "400" }}>{checked ? "✓ " + label : label}</Text>
      </Pressable>;
    })}
  </View>;
}
