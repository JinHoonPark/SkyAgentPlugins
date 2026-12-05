import type { ReactNode } from "react";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import type { ViewStyle } from "react-native";
import type { HostRow as HostModel } from "../../shared/model/tree.ts";
import type { SidebarColors } from "../theme.ts";
import { CollapseChevron } from "./collapse-chevron.tsx";

export interface HostDetails {
  readonly icon: "Laptop" | "Server";
  readonly subtitle?: string;
}

const CHEVRON_SIZE = 12;

export function HostRow({ row, details, colors, onToggle, children }: {
  row: HostModel; details?: HostDetails; colors: SidebarColors; onToggle?: () => void; children?: ReactNode;
}) {
  const bandStyle: ViewStyle = {
    height: 34, paddingLeft: 10, paddingRight: 12,
    flexDirection: "row", alignItems: "center", gap: 7,
    backgroundColor: colors.surface1, borderColor: colors.border, borderTopWidth: 1, borderBottomWidth: 1,
  };
  const bandContents = (
    <>
      <View style={{ width: CHEVRON_SIZE }}>
        {row.canCollapse && <CollapseChevron collapsed={row.collapsed} color={colors.foregroundMuted} size={CHEVRON_SIZE} />}
      </View>
      <View style={{
        flexDirection: "row", alignItems: "center", flexShrink: 1, gap: 7,
        opacity: row.isOnline ? undefined : 0.55,
      }}>
        <Icon name={details?.icon ?? "Server"} size={14} color={colors.foreground} />
        <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 12.5, fontWeight: "700", color: colors.foreground }}>
          {row.name}
        </Text>
        {details?.subtitle && (
          <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 11, color: colors.foregroundMuted }}>
            {details.subtitle}
          </Text>
        )}
      </View>
      <View style={{ flex: 1, minWidth: 6 }} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
        <View style={{
          width: 6, height: 6, borderRadius: 3,
          backgroundColor: row.isOnline ? colors.statusSuccess : undefined,
          borderWidth: row.isOnline ? 0 : 1.5, borderColor: colors.foregroundMuted,
        }} />
        <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>{row.isOnline ? "온라인" : "오프라인"}</Text>
      </View>
    </>
  );

  return (
    <View>
      {row.canCollapse ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: !row.collapsed }}
          onPress={onToggle}
          style={bandStyle}
        >
          {bandContents}
        </Pressable>
      ) : <View style={bandStyle}>{bandContents}</View>}
      {row.canCollapse && !row.collapsed && (
        <View style={{ paddingTop: 4, paddingHorizontal: 6, paddingBottom: 2 }}>{children}</View>
      )}
    </View>
  );
}
