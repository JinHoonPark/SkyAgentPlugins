import { useEffect, useState } from "react";
import { Animated, Easing } from "react-native";
import { MOTION_CYCLE_MS } from "./phase.ts";

export type MotionClock = Animated.Value;

export function useMotionClock(): MotionClock {
  const [clock] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const animation = Animated.loop(Animated.timing(clock, {
      toValue: MOTION_CYCLE_MS,
      duration: MOTION_CYCLE_MS,
      easing: Easing.linear,
      useNativeDriver: false,
      isInteraction: false,
    }));
    animation.start();
    return () => animation.stop();
  }, [clock]);
  return clock;
}
