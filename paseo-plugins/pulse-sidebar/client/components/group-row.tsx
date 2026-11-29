import { useState } from "react";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import type { GroupRow as GroupModel } from "../../shared/model/tree.ts";
import type { SidebarColors } from "../theme.ts";
import { CollapseChevron } from "./collapse-chevron.tsx";

export function GroupRow({ row, colors, onToggle, children }: {
  row: GroupModel; colors: SidebarColors; onToggle: () => void; children?: ReactNode;
}) {
  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: !row.collapsed }}
        onPress={onToggle}
        onHoverIn={() => setHovered(true)}
        onHoverOut={() => setHovered(false)}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        style={{
          width: "100%", height: 24, marginTop: 2, paddingLeft: 10, paddingRight: 6,
          flexDirection: "row", alignItems: "center", gap: 5,
        }}
      >
        <CollapseChevron collapsed={row.collapsed} color={colors.foregroundMuted} size={10} />
        <Text style={{ fontSize: 11, fontWeight: "600", color: hovered || pressed ? colors.foreground : colors.foregroundMuted }}>
          {row.group === "active" ? "활성" : "비활성"}
        </Text>
        <Text style={{ fontSize: 11, color: colors.foregroundMuted, opacity: 0.7 }}>{row.count}</Text>
        <View style={{ flex: 1, height: 1, marginLeft: 6, backgroundColor: colors.border }} />
      </Pressable>
      {!row.collapsed && <View style={{ gap: 7 }}>{children}</View>}
    </View>
  );
}
