import { useMemo } from "react";
import { Animated, View } from "react-native";
import type { ViewStyle } from "react-native";
import type { MotionClock } from "./clock.ts";
import { RUNNING_RING_PERIOD_MS } from "./phase.ts";

export function RunningRing({ clock, color, size }: { clock: MotionClock; color: string; size: number }) {
  const ring: ViewStyle = {
    position: "absolute", top: 0, left: 0, width: size, height: size,
    borderRadius: size / 2, borderWidth: 1.5,
  };
  const rotate = useMemo(() => Animated.modulo(clock, RUNNING_RING_PERIOD_MS).interpolate({
    inputRange: [0, RUNNING_RING_PERIOD_MS],
    outputRange: ["0deg", "360deg"],
  }), [clock]);
  return (
    <>
      <View pointerEvents="none" style={[ring, { borderColor: color, opacity: 0.18 }]} />
      <Animated.View pointerEvents="none" style={[ring, {
        borderColor: "transparent", borderTopColor: color, borderRightColor: color, transform: [{ rotate }],
      }]} />
    </>
  );
}
