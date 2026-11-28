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
  readonly fontSize: number;
  readonly weight?: TextStyle["fontWeight"];
  readonly shimmer?: { readonly clock: MotionClock; readonly baseColor: string };
}

export function HighlightedName({ name, match, colors, color, fontSize, weight, shimmer }: HighlightedNameProps) {
  const end = match ? match.start + match.length : 0;
  const content = match ? (
    <>
      {name.slice(0, match.start)}
      <Text style={{ backgroundColor: colors.accent, color: colors.accentForeground, fontSize, fontWeight: weight }}>
        {name.slice(match.start, end)}
      </Text>
      {name.slice(end)}
    </>
  ) : name;
  const textStyle: TextStyle = { minWidth: 0, flexShrink: 1, fontSize, fontWeight: weight };

  if (shimmer) {
    return (
      <Shimmer {...shimmer} lightColor={colors.foreground} textStyle={textStyle}>
        {content}
      </Shimmer>
    );
  }
  return <Text numberOfLines={1} style={[textStyle, { color }]}>{content}</Text>;
}
