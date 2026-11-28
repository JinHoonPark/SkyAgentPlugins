import { useMemo, useState } from "react";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, View } from "react-native";
import type { PressableProps } from "react-native";
import type { MotionClock } from "../motion/clock.ts";
import { RUNNING_RING_SIZE, RunningRing } from "../motion/throbber.tsx";
import { getRunningColor, type SidebarColors } from "../theme.ts";

export const PROJECT_INSET = 10;
export const PROJECT_CHEVRON_SIZE = 12;
export const PROJECT_CHEVRON_GAP = 4;
const projectIconStart = PROJECT_INSET + PROJECT_CHEVRON_SIZE + PROJECT_CHEVRON_GAP;
export const WORKSPACE_INSET = projectIconStart + RUNNING_RING_SIZE;
export const WORKSPACE_GUIDE_LEFT = projectIconStart + RUNNING_RING_SIZE / 2;

export function RowTypeIcon({ icon, colors, clock }: {
  icon: "Folder" | "GitBranch"; colors: SidebarColors; clock?: MotionClock;
}) {
  return (
    <View style={{
      position: "relative", width: RUNNING_RING_SIZE, height: RUNNING_RING_SIZE, flexShrink: 0,
      alignItems: "center", justifyContent: "center", marginRight: 6,
    }}>
      <Icon name={icon} size={14} color={colors.foregroundMuted} />
      {clock && <RunningRing clock={clock} color={getRunningColor(colors)} />}
    </View>
  );
}

type HoverProps = Pick<PressableProps, "onHoverIn" | "onHoverOut">;
type HoverRegion = "row" | "primary" | "add" | "menu";

// A child Pressable can take hover from its parent on RN Web.
export function useRowHover() {
  const [regions, setRegions] = useState<Partial<Record<HoverRegion, boolean>>>({});
  const handlers = useMemo(() => {
    function track(region: HoverRegion): HoverProps {
      const update = (hovered: boolean) => setRegions((previous) =>
        previous[region] === hovered ? previous : { ...previous, [region]: hovered },
      );
      return { onHoverIn: () => update(true), onHoverOut: () => update(false) };
    }
    return { row: track("row"), primary: track("primary"), add: track("add"), menu: track("menu") };
  }, []);
  return { isHovered: Object.values(regions).some(Boolean), ...handlers };
}

export function RowButton({ icon, label, colors, onPress, hover, expanded }: {
  icon: string; label: string; colors: SidebarColors; onPress: () => void; hover: HoverProps; expanded?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      onPress={onPress}
      {...hover}
      style={({ pressed }) => ({
        width: 20, height: 20, borderRadius: 5, justifyContent: "center", alignItems: "center",
        backgroundColor: pressed || expanded ? colors.surface2 : undefined,
      })}
    >
      <Icon name={icon} size={14} color={colors.foregroundMuted} />
    </Pressable>
  );
}
