import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, View } from "react-native";
import type { ViewStyle } from "react-native";
import type { WorkspaceRow as WorkspaceModel } from "../../shared/model/tree.ts";
import type { MotionClock } from "../motion/clock.ts";
import { Throbber } from "../motion/throbber.tsx";
import { getRunningColor, type SidebarColors } from "../theme.ts";
import { HighlightedName } from "./highlighted-name.tsx";
import { InlineRename } from "./inline-rename.tsx";
import { RowButton, useRowHover } from "./row-controls.tsx";
import { StatusMark } from "./status-mark.tsx";

interface WorkspaceRowProps {
  row: WorkspaceModel;
  colors: SidebarColors;
  clock: MotionClock;
  compact: boolean;
  menuOpen: boolean;
  onOpen: () => void;
  onOpenMenu: () => void;
  rename?: { onConfirm: (title: string) => void; onCancel: () => void };
}

export function WorkspaceRow({ row, colors, clock, compact, menuOpen, onOpen, onOpenMenu, rename }: WorkspaceRowProps) {
  const hover = useRowHover();
  const emphasize = row.status?.display.emphasizeName;
  const icon = row.isRunning ? <Throbber clock={clock} color={getRunningColor(colors)} /> : (
    <Icon name="GitBranch" size={14} color={colors.foregroundMuted} />
  );
  const primaryStyle: ViewStyle = {
    flex: 1, minWidth: 0, height: "100%", paddingLeft: 44,
    flexDirection: "row", alignItems: "center", gap: 7,
  };
  const mark = row.status && (
    <View style={{ paddingHorizontal: 4 }}>
      <StatusMark status={row.status} clock={clock} colors={colors} />
    </View>
  );

  return (
    <Pressable
      tabIndex={-1}
      accessible={false}
      {...hover.row}
      style={{
        height: 28, paddingRight: 6, borderRadius: 6, flexDirection: "row", alignItems: "center",
        backgroundColor: row.isSelected ? colors.surface2 : hover.isHovered ? colors.surface1 : undefined,
      }}
    >
      {rename ? (
        <View style={primaryStyle}>
          {icon}
          <InlineRename initialName={row.name} colors={colors} {...rename} />
          {mark}
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={row.name}
          accessibilityState={{ selected: row.isSelected }}
          onPress={onOpen}
          {...hover.primary}
          style={primaryStyle}
        >
          {icon}
          <HighlightedName
            name={row.name} match={row.match} colors={colors}
            color={row.isSelected || emphasize ? colors.foreground : colors.foregroundMuted}
            weight={emphasize ? "600" : undefined} clock={row.isRunning ? clock : undefined}
          />
          <View style={{ flex: 1 }} />
          {mark}
        </Pressable>
      )}
      {(compact || hover.isHovered || menuOpen) && (
        <RowButton icon="Ellipsis" label="워크스페이스 메뉴" colors={colors} onPress={onOpenMenu} hover={hover.menu} expanded={menuOpen} />
      )}
    </Pressable>
  );
}
