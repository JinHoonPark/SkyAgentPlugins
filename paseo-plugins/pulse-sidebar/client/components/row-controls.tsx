import { useMemo, useState } from "react";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable } from "react-native";
import type { PressableProps } from "react-native";
import type { SidebarColors } from "../theme.ts";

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
