import { useMemo } from "react";
import { Animated } from "react-native";
import type { TextStyle } from "react-native";
import { SHIMMER_PERIOD_MS, SHIMMER_SWEEP_MS } from "./phase.ts";
import type { ShimmerProps } from "./shimmer.tsx";

type WebTextStyle = TextStyle & {
  backgroundImage: string;
  backgroundSize: string;
  backgroundPosition: Animated.AnimatedInterpolation<string>;
  backgroundClip: "text";
  WebkitBackgroundClip: "text";
};

export function WebShimmer({ clock, baseColor, lightColor, textStyle, children }: ShimmerProps) {
  const position = useMemo(() => Animated.modulo(clock, SHIMMER_PERIOD_MS).interpolate({
    inputRange: [0, SHIMMER_SWEEP_MS, SHIMMER_PERIOD_MS],
    outputRange: ["100% 0%", "0% 0%", "0% 0%"],
  }), [clock]);
  const gradient: WebTextStyle = {
    color: "transparent",
    backgroundImage: `linear-gradient(90deg, ${baseColor} 36%, ${lightColor} 48%, ${lightColor} 52%, ${baseColor} 64%)`,
    backgroundSize: "300% 100%",
    backgroundPosition: position,
    backgroundClip: "text",
    WebkitBackgroundClip: "text",
  };
  return <Animated.Text numberOfLines={1} style={[textStyle, gradient]}>{children}</Animated.Text>;
}
