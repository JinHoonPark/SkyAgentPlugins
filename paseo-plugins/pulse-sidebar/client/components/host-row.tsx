import type { ReactNode } from "react";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import type { HostRow as HostModel } from "../../shared/model/tree.ts";
import type { SidebarColors } from "../theme.ts";
import { CollapseChevron } from "./collapse-chevron.tsx";

export interface HostDetails {
  readonly icon: "Laptop" | "Server";
  readonly subtitle?: string;
}

export function HostRow({ row, details, colors, onToggle, children }: {
  row: HostModel; details?: HostDetails; colors: SidebarColors; onToggle: () => void; children?: ReactNode;
}) {
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: !row.collapsed }}
        onPress={onToggle}
        style={({ pressed }) => ({
          height: 32, paddingHorizontal: 6, borderRadius: 6,
          flexDirection: "row", alignItems: "center", gap: 6,
          backgroundColor: pressed ? colors.surface1 : undefined,
        })}
      >
        <CollapseChevron collapsed={row.collapsed} color={colors.foregroundMuted} />
        <Icon name={details?.icon ?? "Server"} size={14} color={colors.foregroundMuted} />
        <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 12.5, fontWeight: "600", color: colors.foreground }}>
          {row.name}
        </Text>
        {details?.subtitle && (
          <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 11, color: colors.foregroundMuted }}>
            {details.subtitle}
          </Text>
        )}
        <View style={{ flex: 1 }} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
          <View style={{
            width: 6, height: 6, borderRadius: 3,
            backgroundColor: row.isOnline ? colors.statusSuccess : undefined,
            borderWidth: row.isOnline ? 0 : 1.5, borderColor: colors.foregroundMuted,
          }} />
          <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>{row.isOnline ? "온라인" : "오프라인"}</Text>
        </View>
      </Pressable>
      {row.isOnline && !row.collapsed && children}
    </View>
  );
}
