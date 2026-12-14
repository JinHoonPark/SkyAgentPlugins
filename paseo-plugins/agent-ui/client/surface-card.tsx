import React, { type ReactNode } from "react";
import { Text, View } from "react-native";
import type { PartColors } from "./decision-options.tsx";
import type { cardHeaderTint } from "./card-header.ts";

const radius = 12;
const padding = 12;

export function SurfaceCard({ colors, insideCard, tint, heading, title, status, successful, liveStatus, inlineStatus, gap, children }: {
  colors: PartColors; insideCard: boolean; tint: ReturnType<typeof cardHeaderTint>;
  heading?: string; title?: string; status?: string; successful?: boolean; liveStatus?: boolean;
  inlineStatus?: boolean; gap?: number; children: ReactNode;
}) {
  return <View style={insideCard ? { minWidth: 0 } : { minWidth: 0, marginVertical: 4, borderWidth: 1,
    borderRadius: radius, borderColor: colors.border, backgroundColor: colors.surface1 }}>
    <View style={{ flexDirection: "row", alignItems: inlineStatus ? "baseline" : "flex-start",
      flexWrap: inlineStatus ? "wrap" : undefined, gap: inlineStatus ? 10 : 8, padding,
      borderTopLeftRadius: insideCard ? 0 : radius - 1, borderTopRightRadius: insideCard ? 0 : radius - 1,
      overflow: "hidden", backgroundColor: tint === "surface2" ? colors.surface2 : undefined }}>
      {tint !== "surface2" && <View pointerEvents="none" style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0,
        backgroundColor: colors[tint], opacity: 0.14 }} />}
      <View style={{ flex: inlineStatus ? undefined : 1, flexShrink: inlineStatus ? 1 : undefined, minWidth: 0, gap: 2 }}>
        {heading !== undefined && <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{heading}</Text>}
        {title !== undefined && <Text selectable style={{ color: colors.foreground, fontSize: 16, fontWeight: "700" }}>{title}</Text>}
      </View>
      {status !== undefined && <Text accessibilityLiveRegion={liveStatus ? "polite" : undefined}
        style={{ color: successful ? colors.statusSuccess : inlineStatus && tint !== "surface2" ? colors[tint] : colors.foregroundMuted,
          fontSize: 12, fontWeight: inlineStatus ? "600" : undefined }}>{status}</Text>}
    </View>
    <View style={{ gap, minWidth: 0, padding: insideCard ? 0 : padding, paddingTop: insideCard ? 8 : padding }}>{children}</View>
  </View>;
}
