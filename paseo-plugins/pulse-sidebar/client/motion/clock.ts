import { useEffect, useState } from "react";
import { Animated } from "react-native";
import { MOTION_CYCLE_MS } from "./phase.ts";

export type MotionClock = Animated.Value;

export function useMotionClock(): MotionClock {
  const [clock] = useState(() => new Animated.Value(0));
  useEffect(() => {
    let origin: number | undefined;
    let frame: ReturnType<typeof requestAnimationFrame>;
    // The sidebar owns the frame independently of its animated views.
    function tick(timestamp: number) {
      origin ??= timestamp;
      frame = requestAnimationFrame(tick);
      clock.setValue((timestamp - origin) % MOTION_CYCLE_MS);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [clock]);
  return clock;
}
