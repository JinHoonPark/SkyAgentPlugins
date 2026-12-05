import { useEffect, useRef } from "react";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { MenuActionId, MenuItem } from "../../shared/model/menus.ts";
import type { SidebarColors } from "../theme.ts";
import { webKeyProps } from "./web-keyboard.ts";

interface RowMenuProps {
  readonly title: string;
  readonly items: readonly MenuItem[];
  readonly colors: SidebarColors;
  readonly onSelect: (actionId: MenuActionId) => void;
  readonly onClose: () => void;
}

export function RowMenu({ title, items, colors, onSelect, onClose }: RowMenuProps) {
  const panel = useRef<View>(null);
  useEffect(() => { panel.current?.focus(); }, []);

  return (
    <View
      style={[StyleSheet.absoluteFillObject, { zIndex: 1, justifyContent: "center", alignItems: "flex-end", paddingHorizontal: 10 }]}
      {...webKeyProps((event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      })}
    >
      <Pressable accessibilityRole="button" accessibilityLabel="메뉴 닫기" onPress={onClose} style={StyleSheet.absoluteFillObject} />
      <View ref={panel} tabIndex={-1} accessibilityRole="menu" accessibilityLabel={title} style={{
        width: 234, maxWidth: "100%", padding: 4, borderWidth: 1, borderRadius: 9,
        backgroundColor: colors.surface2, borderColor: colors.border,
      }}>
        <Text numberOfLines={1} style={{ fontSize: 11, color: colors.foregroundMuted, paddingHorizontal: 8, paddingVertical: 5 }}>
          {title}
        </Text>
        {items.map((item, index) => {
          if (item.kind === "separator") return (
            <View key={`separator-${index}`} style={{ height: 1, marginVertical: 4, marginHorizontal: 2, backgroundColor: colors.border }} />
          );
          const color = item.danger ? colors.statusDanger : colors.foreground;
          return (
            <Pressable
              key={item.actionId}
              accessibilityRole="menuitem"
              accessibilityState={{ disabled: item.disabled }}
              disabled={item.disabled}
              onPress={item.disabled ? undefined : () => onSelect(item.actionId)}
              style={({ pressed }) => ({
                height: 30, paddingHorizontal: 8, borderRadius: 6, gap: 9,
                flexDirection: "row", alignItems: "center", opacity: item.disabled ? 0.4 : 1,
                backgroundColor: pressed ? colors.surface1 : undefined,
              })}
            >
              <Icon name={item.icon} size={14} color={item.danger ? color : colors.foregroundMuted} />
              <Text numberOfLines={1} style={{ color, flexShrink: 1, fontSize: 13 }}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
