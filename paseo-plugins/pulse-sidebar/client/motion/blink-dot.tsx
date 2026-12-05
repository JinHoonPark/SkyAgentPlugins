import { useMemo } from "react";
import { Animated } from "react-native";
import type { MotionClock } from "./clock.ts";
import { PERMISSION_PERIOD_MS } from "./phase.ts";

export function BlinkDot({ clock, color }: { clock: MotionClock; color: string }) {
  const opacity = useMemo(() => Animated.modulo(clock, PERMISSION_PERIOD_MS).interpolate({
    inputRange: [0, PERMISSION_PERIOD_MS / 2, PERMISSION_PERIOD_MS],
    outputRange: [1, 0.35, 1],
  }), [clock]);
  return <Animated.View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: color, opacity }} />;
}
