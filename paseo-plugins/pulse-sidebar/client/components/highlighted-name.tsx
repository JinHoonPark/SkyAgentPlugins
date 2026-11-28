import { Text } from "react-native";
import type { TextStyle } from "react-native";
import type { NameMatch } from "../../shared/model/search.ts";
import type { MotionClock } from "../motion/clock.ts";
import { Shimmer } from "../motion/shimmer.tsx";
import type { SidebarColors } from "../theme.ts";

interface HighlightedNameProps {
  readonly name: string;
  readonly match: NameMatch | null;
  readonly colors: SidebarColors;
  readonly color: string;
  readonly weight?: TextStyle["fontWeight"];
  readonly clock?: MotionClock;
}

export function HighlightedName({ name, match, colors, color, weight, clock }: HighlightedNameProps) {
  const end = match ? match.start + match.length : 0;
  const content = match ? (
    <>
      {name.slice(0, match.start)}
      <Text style={{ backgroundColor: colors.accent, color: colors.accentForeground }}>
        {name.slice(match.start, end)}
      </Text>
      {name.slice(end)}
    </>
  ) : name;
  const textStyle: TextStyle = { minWidth: 0, flexShrink: 1, fontSize: 13, fontWeight: weight };

  if (clock) {
    const runningStyle = color === colors.foregroundMuted ? { ...textStyle, opacity: 0.86 } : textStyle;
    return (
      <Shimmer clock={clock} baseColor={colors.foregroundMuted} lightColor={colors.foreground} textStyle={runningStyle}>
        {content}
      </Shimmer>
    );
  }
  return <Text numberOfLines={1} style={[textStyle, { color }]}>{content}</Text>;
}
