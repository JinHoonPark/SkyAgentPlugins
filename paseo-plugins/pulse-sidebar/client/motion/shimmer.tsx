import type { ReactNode } from "react";
import { Platform } from "react-native";
import type { TextStyle } from "react-native";
import type { MotionClock } from "./clock.ts";
import { NativeShimmer } from "./shimmer-native.tsx";
import { WebShimmer } from "./shimmer-web.tsx";

export interface ShimmerProps {
  readonly clock: MotionClock;
  readonly baseColor: string;
  readonly lightColor: string;
  readonly rowBackgroundColor: string;
  readonly textStyle: TextStyle;
  readonly children: ReactNode;
}

export function Shimmer(props: ShimmerProps) {
  return Platform.OS === "web" ? <WebShimmer {...props} /> : <NativeShimmer {...props} />;
}
