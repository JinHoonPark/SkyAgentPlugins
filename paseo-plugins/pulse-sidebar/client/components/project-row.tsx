import type { ReactNode } from "react";
import { Pressable, processColor, View } from "react-native";
import type { ProjectRow as ProjectModel } from "../../shared/model/tree.ts";
import type { MotionClock } from "../motion/clock.ts";
import type { SidebarColors } from "../theme.ts";
import { CollapseChevron } from "./collapse-chevron.tsx";
import { HighlightedName } from "./highlighted-name.tsx";
import {
  PROJECT_CHEVRON_GAP, PROJECT_CHEVRON_SIZE, PROJECT_INSET, RowButton, RowTypeIcon, useRowHover, WORKSPACE_GUIDE_LEFT,
} from "./row-controls.tsx";
import { StatusMark } from "./status-mark.tsx";

interface ProjectRowProps {
  row: ProjectModel;
  colors: SidebarColors;
  clock: MotionClock;
  compact: boolean;
  menuOpen: boolean;
  onToggle: () => void;
  onCreate: () => void;
  onOpenMenu: () => void;
  children?: ReactNode;
}

function projectShimmerColor(colors: SidebarColors): string {
  const foreground = processColor(colors.foreground);
  const muted = processColor(colors.foregroundMuted);
  if (typeof foreground !== "number" || typeof muted !== "number") return colors.foregroundMuted;

  // RN packs colors as ARGB. Read the channels in CSS hex order.
  const channels = [16, 8, 0, 24].map((shift) => {
    const brightChannel = (foreground >>> shift) & 255;
    const mutedChannel = (muted >>> shift) & 255;
    return Math.round((brightChannel + 2 * mutedChannel) / 3).toString(16).padStart(2, "0");
  });
  return `#${channels.join("")}`;
}

export function ProjectRow({ row, colors, clock, compact, menuOpen, onToggle, onCreate, onOpenMenu, children }: ProjectRowProps) {
  const hover = useRowHover();
  const runningClock = row.isRunning ? clock : undefined;
  return (
    <View>
      <Pressable
        tabIndex={-1}
        accessible={false}
        {...hover.row}
        style={{
          height: 30, marginTop: 1, paddingRight: 6, borderRadius: 6, flexDirection: "row", alignItems: "center",
          backgroundColor: hover.isHovered ? colors.surface1 : undefined,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={row.name}
          accessibilityState={{ expanded: !row.collapsed }}
          onPress={onToggle}
          {...hover.primary}
          style={{ flex: 1, minWidth: 0, height: "100%", paddingLeft: PROJECT_INSET, flexDirection: "row", alignItems: "center" }}
        >
          <View style={{ width: PROJECT_CHEVRON_SIZE, marginRight: PROJECT_CHEVRON_GAP }}>
            <CollapseChevron collapsed={row.collapsed} color={colors.foregroundMuted} size={PROJECT_CHEVRON_SIZE} />
          </View>
          <RowTypeIcon icon="Folder" colors={colors} clock={runningClock} />
          <HighlightedName
            name={row.name} match={row.match} colors={colors} color={colors.foreground}
            fontSize={13.5} weight="600"
            shimmer={runningClock ? { clock: runningClock, baseColor: projectShimmerColor(colors) } : undefined}
          />
          <View style={{ flex: 1 }} />
          {row.collapsed && row.statusCollection.length > 0 && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 4 }}>
              {row.statusCollection.map((status) => (
                <StatusMark key={status.id} status={status} clock={clock} colors={colors} />
              ))}
            </View>
          )}
        </Pressable>
        {(compact || hover.isHovered || menuOpen) && (
          <>
            <RowButton icon="Plus" label="새 워크스페이스" colors={colors} onPress={onCreate} hover={hover.add} />
            <RowButton icon="Ellipsis" label="프로젝트 메뉴" colors={colors} onPress={onOpenMenu} hover={hover.menu} expanded={menuOpen} />
          </>
        )}
      </Pressable>
      {!row.collapsed && row.workspaces.length > 0 && (
        <View style={{ position: "relative" }}>
          <View pointerEvents="none" style={{
            position: "absolute", left: WORKSPACE_GUIDE_LEFT, top: 0, bottom: 6, width: 1, backgroundColor: colors.border,
          }} />
          {children}
        </View>
      )}
    </View>
  );
}
