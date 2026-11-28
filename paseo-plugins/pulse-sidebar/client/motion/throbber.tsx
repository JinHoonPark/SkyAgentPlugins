import { useMemo } from "react";
import { Animated } from "react-native";
import type { MotionClock } from "./clock.ts";
import { THROBBER_PERIOD_MS } from "./phase.ts";

export function Throbber({ clock, color }: { clock: MotionClock; color: string }) {
  const rotate = useMemo(() => Animated.modulo(clock, THROBBER_PERIOD_MS).interpolate({
    inputRange: [0, THROBBER_PERIOD_MS],
    outputRange: ["0deg", "360deg"],
  }), [clock]);
  return (
    <Animated.View style={{
      width: 11, height: 11, borderRadius: 6, borderWidth: 1.5,
      borderColor: color, borderRightColor: "transparent", transform: [{ rotate }],
    }} />
  );
}
