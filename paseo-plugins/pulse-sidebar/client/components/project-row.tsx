import type { ReactNode } from "react";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, View } from "react-native";
import type { ProjectRow as ProjectModel } from "../../shared/model/tree.ts";
import type { MotionClock } from "../motion/clock.ts";
import { Throbber } from "../motion/throbber.tsx";
import { getRunningColor, type SidebarColors } from "../theme.ts";
import { CollapseChevron } from "./collapse-chevron.tsx";
import { HighlightedName } from "./highlighted-name.tsx";
import { RowButton, useRowHover } from "./row-controls.tsx";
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

export function ProjectRow({ row, colors, clock, compact, menuOpen, onToggle, onCreate, onOpenMenu, children }: ProjectRowProps) {
  const hover = useRowHover();
  return (
    <View>
      <Pressable
        tabIndex={-1}
        accessible={false}
        {...hover.row}
        style={{
          height: 28, paddingRight: 6, borderRadius: 6, flexDirection: "row", alignItems: "center",
          backgroundColor: hover.isHovered ? colors.surface1 : undefined,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={row.name}
          accessibilityState={{ expanded: !row.collapsed }}
          onPress={onToggle}
          {...hover.primary}
          style={{ flex: 1, minWidth: 0, height: "100%", paddingLeft: 12, flexDirection: "row", alignItems: "center", gap: 4 }}
        >
          <CollapseChevron collapsed={row.collapsed} color={colors.foregroundMuted} />
          <View style={{ width: 16, alignItems: "center" }}>
            {row.isRunning ? <Throbber clock={clock} color={getRunningColor(colors)} /> : (
              <Icon name="Folder" size={14} color={colors.foregroundMuted} />
            )}
          </View>
          <HighlightedName
            name={row.name} match={row.match} colors={colors} color={colors.foreground}
            weight="500" clock={row.isRunning ? clock : undefined}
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
            position: "absolute", left: 36, top: 0, bottom: 6, width: 1, backgroundColor: colors.border,
          }} />
          {children}
        </View>
      )}
    </View>
  );
}
