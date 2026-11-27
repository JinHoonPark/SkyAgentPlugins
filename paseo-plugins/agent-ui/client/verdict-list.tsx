import React from "react";
import { Pressable, Text, View } from "react-native";
import type { Json, VerdictList } from "../shared/a2ui.ts";
import type { PartColors } from "./decision-options.tsx";
import { display, type Scope } from "./functions.ts";
import { verdictHeader } from "./verdict-header.ts";
import { cardHeaderTint } from "./card-header.ts";
import { SurfaceCard } from "./surface-card.tsx";

function VerdictOptions({ options, selected, colors, locked, onSelect }: {
  options: readonly { id: string; label: string }[]; selected?: string;
  colors: PartColors; locked: boolean; onSelect: (id: string) => void;
}) {
  return <View style={{ flexDirection: "row", maxWidth: "100%", borderWidth: 1, borderRadius: 8,
    borderColor: colors.border, overflow: "hidden" }}>
    {options.map(({ id, label }, index) => {
      const checked = id === selected;
      return <Pressable key={id} accessibilityRole="radio" accessibilityLabel={label}
        aria-checked={checked} accessibilityState={{ checked, disabled: locked }}
        disabled={locked} onPress={() => onSelect(id)}
        style={{ flexShrink: 1, minWidth: 0, minHeight: 40, paddingHorizontal: 10, paddingVertical: 6,
          alignItems: "center", justifyContent: "center", borderLeftWidth: index ? 1 : 0, borderLeftColor: colors.border,
          backgroundColor: checked ? colors.accent : colors.surface2 }}>
        <Text style={{ color: checked ? colors.accentForeground : colors.foreground,
          textAlign: "center", fontWeight: checked ? "600" : "400" }}>{checked ? "✓ " + label : label}</Text>
      </Pressable>;
    })}
  </View>;
}

export function VerdictListView({ part, data, scope, colors, locked, selected, onSelect, number, total, past, insideCard }: {
  part: VerdictList; data: Json; scope: Scope; colors: PartColors; locked: boolean;
  selected: (item: string) => string | undefined; onSelect: (item: string, option: string) => void;
  number?: number; total: number; past: boolean; insideCard: boolean;
}) {
  const options = part.options.map(({ id, label }) => ({ id, label: display(label, data, scope) }));
  const items = part.items.map(item => ({ ...item, value: selected(item.id) }));
  const count = items.filter(item => item.value !== undefined).length;
  const { heading, status, complete } = verdictHeader(number, total, count, items.length, past);
  return <SurfaceCard {...{ colors, insideCard, heading, status }} successful={complete} liveStatus
    tint={cardHeaderTint({ component: part.component, past })} title={display(part.question, data, scope)}>
    <View>
      {items.map(({ id, label, description, value }, index) => {
        const judged = value !== undefined;
        return <View key={id} style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10,
          paddingHorizontal: 10, paddingVertical: 8, borderTopWidth: index ? 1 : 0, borderTopColor: colors.border,
          borderLeftWidth: 3, borderLeftColor: judged ? colors.accent : "transparent" }}>
          {judged && <View pointerEvents="none" style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0,
            backgroundColor: colors.accent, opacity: 0.14 }} />}
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8,
            flexBasis: 160, flexGrow: 1, flexShrink: 1, maxWidth: "100%" }}>
            <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{index + 1}.</Text>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", gap: 6 }}>
                <Text selectable style={{ flexShrink: 1, color: colors.foreground, fontWeight: "600" }}>
                  {display(label, data, scope)}
                </Text>
                {!judged && <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>미판정</Text>}
              </View>
              {description !== undefined && <Text selectable style={{ color: colors.foregroundMuted, fontSize: 12 }}>
                {display(description, data, scope)}
              </Text>}
            </View>
          </View>
          <VerdictOptions options={options} selected={value} {...{ colors, locked }} onSelect={option => onSelect(id, option)} />
        </View>;
      })}
    </View>
  </SurfaceCard>;
}
