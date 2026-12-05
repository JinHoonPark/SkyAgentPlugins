import { useMemo } from "react";
import { Animated, processColor } from "react-native";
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

const CONTRAST_OPACITY = 0.78;

function contrastStop(color: string): string {
  const argb = processColor(color);
  if (typeof argb !== "number") {
    return `color-mix(in srgb, ${color} ${CONTRAST_OPACITY * 100}%, transparent)`;
  }
  const rgb = (argb & 0xffffff).toString(16).padStart(6, "0");
  const alpha = Math.round((argb >>> 24) * CONTRAST_OPACITY).toString(16).padStart(2, "0");
  return `#${rgb}${alpha}`;
}

export function WebShimmer({ clock, baseColor, lightColor, textStyle, children }: ShimmerProps) {
  const position = useMemo(() => Animated.modulo(clock, SHIMMER_PERIOD_MS).interpolate({
    inputRange: [0, SHIMMER_SWEEP_MS, SHIMMER_PERIOD_MS],
    outputRange: ["100% 0%", "0% 0%", "0% 0%"],
  }), [clock]);
  const highlight = `${lightColor} 48%, ${lightColor} 52%`;
  const contrast = baseColor === lightColor ? contrastStop(baseColor) : null;
  // When the highlight already matches the name color, let the row show through on either side of it.
  const sweep = contrast ? `${contrast} 43%, ${highlight}, ${contrast} 57%` : highlight;
  const gradient: WebTextStyle = {
    color: "transparent",
    backgroundImage: `linear-gradient(90deg, ${baseColor} 36%, ${sweep}, ${baseColor} 64%)`,
    backgroundSize: "300% 100%",
    backgroundPosition: position,
    backgroundClip: "text",
    WebkitBackgroundClip: "text",
  };
  return <Animated.Text numberOfLines={1} style={[textStyle, gradient]}>{children}</Animated.Text>;
}
