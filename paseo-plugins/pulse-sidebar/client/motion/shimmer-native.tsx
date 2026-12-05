import { Children, Fragment, cloneElement, isValidElement, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Animated, processColor, Text, View } from "react-native";
import type { TextProps } from "react-native";
import { SHIMMER_PERIOD_MS, SHIMMER_SWEEP_MS } from "./phase.ts";
import type { ShimmerProps } from "./shimmer.tsx";

const MAX_WINDOW_WIDTH = 32;

function overlayGlyphs(children: ReactNode): ReactNode {
  return Children.map(children, (child) => {
    if (!isValidElement<TextProps>(child)) return child;
    if (child.type === Fragment) {
      return cloneElement(child, undefined, overlayGlyphs(child.props.children));
    }
    if (child.type !== Text) return child;
    // Keep the search foreground and metrics, and let the base text supply the accent background.
    return cloneElement(child, { style: [child.props.style, { backgroundColor: "transparent" }] },
      overlayGlyphs(child.props.children));
  });
}

function getContrastColor(baseColor: string, rowBackgroundColor: string): string | undefined {
  const base = processColor(baseColor);
  const background = processColor(rowBackgroundColor);
  if (typeof base !== "number" || typeof background !== "number") return undefined;
  const rgb = [16, 8, 0].map((shift) => {
    const baseChannel = (base >>> shift) & 255;
    const backgroundChannel = (background >>> shift) & 255;
    return Math.round(0.8 * baseChannel + 0.2 * backgroundChannel).toString(16).padStart(2, "0");
  }).join("");
  return `#${rgb}${(base >>> 24).toString(16).padStart(2, "0")}`;
}

export function NativeShimmer({ clock, baseColor, lightColor, rowBackgroundColor, textStyle, children }: ShimmerProps) {
  const [width, setWidth] = useState(0);
  const phase = useMemo(() => Animated.modulo(clock, SHIMMER_PERIOD_MS), [clock]);
  const windows = useMemo(() => {
    if (width === 0) return [];
    const contrast = baseColor === lightColor ? getContrastColor(baseColor, rowBackgroundColor) : undefined;
    const crest = { color: lightColor, opacity: 1 };
    const layers = contrast ? [{ color: contrast, opacity: 0.6 }, crest, { color: contrast, opacity: 0.75 }] : [crest];
    const windowWidth = Math.min(width / 2, MAX_WINDOW_WIDTH) / layers.length;
    const middle = (layers.length - 1) / 2;
    const inputRange = [0, SHIMMER_SWEEP_MS, SHIMMER_PERIOD_MS];
    // Every window clears the name at both ends, even when "start" anchors on the right.
    const travel = width + middle * windowWidth;
    return layers.map((layer, index) => {
      const offset = (index - middle) * windowWidth;
      const outputRange = [-travel + offset, travel + offset, travel + offset];
      return {
        ...layer,
        width: windowWidth,
        windowX: phase.interpolate({ inputRange, outputRange }),
        glyphX: phase.interpolate({ inputRange, outputRange: outputRange.map((x) => -x) }),
      };
    });
  }, [phase, width, baseColor, lightColor, rowBackgroundColor]);
  const glyphs = useMemo(() => overlayGlyphs(children), [children]);

  return (
    <View style={{ minWidth: 0, flexShrink: 1, overflow: "hidden" }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <Animated.Text numberOfLines={1} ellipsizeMode="tail" style={[textStyle, { color: baseColor }]}>
        {children}
      </Animated.Text>
      {windows.map((clip, index) => (
        <Animated.View
          key={index}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            position: "absolute", start: 0, top: 0, bottom: 0,
            width: clip.width, overflow: "hidden", opacity: clip.opacity, transform: [{ translateX: clip.windowX }],
          }}
        >
          <Animated.Text numberOfLines={1} ellipsizeMode="tail" style={[textStyle, {
            position: "absolute", start: 0, top: 0, width, color: clip.color, transform: [{ translateX: clip.glyphX }],
          }]}>
            {glyphs}
          </Animated.Text>
        </Animated.View>
      ))}
    </View>
  );
}
