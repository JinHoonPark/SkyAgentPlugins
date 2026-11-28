import { useMemo, useState } from "react";
import { Animated, Text, View } from "react-native";
import { SHIMMER_PERIOD_MS, SHIMMER_SWEEP_MS } from "./phase.ts";
import type { ShimmerProps } from "./shimmer.tsx";

const BAND_WIDTH = 32;
const bandLayers = [0.03, 0.09, 0.16, 0.22, 0.16, 0.09, 0.03];

export function NativeShimmer({ clock, baseColor, lightColor, textStyle, children }: ShimmerProps) {
  const [width, setWidth] = useState(0);
  const bandWidth = Math.min(width / 2, BAND_WIDTH);
  const distance = width - bandWidth;
  const phase = useMemo(() => Animated.modulo(clock, SHIMMER_PERIOD_MS), [clock]);
  const opacity = useMemo(() => phase.interpolate({
    inputRange: [0, 0.20 * SHIMMER_PERIOD_MS, 0.42 * SHIMMER_PERIOD_MS, SHIMMER_SWEEP_MS, SHIMMER_PERIOD_MS],
    outputRange: [0, 1, 1, 0, 0],
  }), [phase]);
  const translateX = useMemo(() => phase.interpolate({
    inputRange: [0, SHIMMER_SWEEP_MS, SHIMMER_PERIOD_MS],
    outputRange: [0, distance, distance],
  }), [phase, distance]);

  return (
    <View style={{ flexShrink: 1, overflow: "hidden" }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <Text numberOfLines={1} style={[textStyle, { color: baseColor }]}>{children}</Text>
      {bandWidth > 0 && (
        <Animated.View pointerEvents="none" style={{
          position: "absolute", left: 0, top: 0, bottom: 0, width: bandWidth,
          opacity, transform: [{ translateX }],
        }}>
          <View style={{ flex: 1, flexDirection: "row", transform: [{ skewX: "-18deg" }] }}>
            {bandLayers.map((layerOpacity, index) => (
              <View key={index} style={{ flex: 1, backgroundColor: lightColor, opacity: layerOpacity }} />
            ))}
          </View>
        </Animated.View>
      )}
    </View>
  );
}
