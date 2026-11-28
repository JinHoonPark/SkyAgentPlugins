import { Icon } from "@getpaseo/plugin/client/ui";
import { StyleSheet, Text, View } from "react-native";
import type { StatusIndicator } from "../../shared/model/status.ts";
import { BlinkDot } from "../motion/blink-dot.tsx";
import type { MotionClock } from "../motion/clock.ts";
import type { SidebarColors } from "../theme.ts";

export function StatusMark({ status, clock, colors }: {
  status: StatusIndicator; clock: MotionClock; colors: SidebarColors;
}) {
  const { display } = status;
  const color = colors[display.colorToken];
  switch (display.kind) {
    case "badge":
      return (
        <View style={{
          height: 17, paddingHorizontal: 6, borderRadius: 9, overflow: "hidden",
          flexDirection: "row", alignItems: "center", gap: 4,
        }}>
          <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, { backgroundColor: color, opacity: 0.16 }]} />
          {display.blinkDot ? <BlinkDot clock={clock} color={color} /> : (
            <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: color }} />
          )}
          <Text style={{ fontSize: 10.5, fontWeight: "600", color }}>{display.label}</Text>
        </View>
      );
    case "icon":
      return <Icon name={display.icon} size={14} color={color} />;
    case "dot":
      return <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} />;
  }
}
