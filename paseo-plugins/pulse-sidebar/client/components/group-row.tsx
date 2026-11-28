import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import type { GroupRow as GroupModel } from "../../shared/model/tree.ts";
import type { SidebarColors } from "../theme.ts";
import { CollapseChevron } from "./collapse-chevron.tsx";

export function GroupRow({ row, colors, onToggle, children }: {
  row: GroupModel; colors: SidebarColors; onToggle: () => void; children?: ReactNode;
}) {
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: !row.collapsed }}
        onPress={onToggle}
        style={({ pressed }) => ({
          height: 24, paddingLeft: 12, borderRadius: 6, flexDirection: "row", alignItems: "center", gap: 5,
          backgroundColor: pressed ? colors.surface1 : undefined,
        })}
      >
        <CollapseChevron collapsed={row.collapsed} color={colors.foregroundMuted} size={10} />
        <Text style={{ fontSize: 11, fontWeight: "600", color: colors.foregroundMuted }}>
          {row.group === "active" ? "활성" : "비활성"}
        </Text>
        <Text style={{ fontSize: 11, color: colors.foregroundMuted, opacity: 0.7 }}>{row.count}</Text>
      </Pressable>
      {!row.collapsed && children}
    </View>
  );
}
