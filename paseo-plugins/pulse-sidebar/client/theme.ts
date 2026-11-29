import { RUNNING_FALLBACK_COLOR } from "../shared/colors.ts";

export interface SidebarColors {
  readonly surface0: string;
  readonly surface1: string;
  readonly surface2: string;
  readonly border: string;
  readonly foreground: string;
  readonly foregroundMuted: string;
  readonly accent: string;
  readonly accentForeground: string;
  readonly statusSuccess: string;
  readonly statusWarning: string;
  readonly statusDanger: string;
  readonly statusDotRunning?: unknown;
}

export function getRunningColor(colors: SidebarColors): string {
  return typeof colors.statusDotRunning === "string" ? colors.statusDotRunning : RUNNING_FALLBACK_COLOR;
}
