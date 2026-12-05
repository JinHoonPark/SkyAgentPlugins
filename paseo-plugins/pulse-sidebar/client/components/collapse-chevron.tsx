import { Icon } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";

export function CollapseChevron({ collapsed, color, size = 12 }: { collapsed: boolean; color: string; size?: number }) {
  return (
    <View style={{ transform: [{ rotate: collapsed ? "0deg" : "90deg" }] }}>
      <Icon name="ChevronRight" size={size} color={color} />
    </View>
  );
}
