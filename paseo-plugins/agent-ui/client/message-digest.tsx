import { openExternalUrl } from "@getpaseo/plugin/client";
import React, { useState } from "react";
import { Text, View } from "react-native";
import type { Component, Json } from "../shared/a2ui.ts";
import { messageDigestCardStatus } from "./card-header.ts";
import type { PartColors } from "./decision-options.tsx";
import { display, type Scope } from "./functions.ts";
import { statusColor } from "./status-color.ts";
import { SurfaceCard } from "./surface-card.tsx";

const details = [
  ["sent", "보낸 것"], ["attachment", "첨부"], ["context", "앞선 대화"], ["summary", "요점"],
] as const;

export function MessageDigestView({ part, data, scope, colors, insideCard, title, preview }: {
  part: Extract<Component, { component: "MessageDigest" }>; data: Json; scope: Scope; colors: PartColors;
  insideCard: boolean; title: string; preview?: boolean;
}) {
  const [failedLinks, setFailedLinks] = useState<ReadonlySet<string>>(() => new Set());
  const text = (value: Json) => display(value, data, scope);
  const items = part.items ?? [];
  const references = part.references ?? [];
  const linkKey = (group: "items" | "references", index: number, url: string) => JSON.stringify([group, index, url]);
  const link = (url: string, key: string) => preview
    ? <Text style={{ color: colors.foregroundMuted, flexShrink: 0 }}>원문</Text>
    : <Text accessibilityRole="link" style={{ color: colors.accent,
    textDecorationLine: "underline", flexShrink: 0 }} onPress={async () => {
    let failed = false;
    try { await openExternalUrl(url); } catch { failed = true; }
    setFailedLinks(previous => {
      const next = new Set(previous);
      if (failed) next.add(key);
      else next.delete(key);
      return next;
    });
  }}>원문</Text>;
  const linkError = () => <Text accessibilityRole="alert" style={{ color: colors.statusDanger, fontSize: 12 }}>
    원문을 열지 못했습니다.
  </Text>;
  const header = messageDigestCardStatus(items.map(({ status, kind }) => ({ status: text(status), kind })), references.length);

  return <SurfaceCard {...{ colors, insideCard, title }} {...header} gap={8}>
    {items.map((item, index) => {
      const { from, where, status, due, kind, url } = item;
      const key = url && linkKey("items", index, url);
      const fields = details.flatMap(([field, label]) => {
        const value = item[field];
        return value === undefined ? [] : [{ field, label, value }];
      });
      return <View key={index} style={{ gap: 4, padding: 8, borderRadius: 6, minWidth: 0,
        backgroundColor: colors.surface2 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "baseline" }}>
          <Text selectable style={{ color: colors.foreground, fontWeight: "600", maxWidth: "100%" }}>
            {where === undefined ? text(from) : text(from) + " · " + text(where)}
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "nowrap", marginLeft: "auto", alignItems: "baseline",
            gap: 8, maxWidth: "100%" }}>
            <Text selectable style={{ color: colors[statusColor[kind]], fontWeight: "600", flexShrink: 1 }}>
              {due === undefined ? text(status) : text(status) + " · " + text(due)}
            </Text>
            {url && key && link(url, key)}
          </View>
        </View>
        {fields.length > 0 && <View style={{ gap: 8 }}>
          {fields.map(({ field, label, value }, fieldIndex) => {
            const divided = field === "summary" && fieldIndex > 0;
            return <View key={field} style={{ gap: 2, ...(divided && {
              borderTopWidth: 1, borderColor: colors.foregroundMuted, paddingTop: 8,
            }) }}>
              <Text selectable style={{ fontSize: 12, color: colors.foregroundMuted, flexShrink: 1 }}>{label}</Text>
              <Text selectable style={{ color: colors.foreground }}>{text(value)}</Text>
            </View>;
          })}
        </View>}
        {key && failedLinks.has(key) && linkError()}
      </View>;
    })}
    {references.length > 0 && <View style={{ gap: 4 }}>
      <Text selectable style={{ color: colors.foregroundMuted }}>
        {references.map(({ from, where, summary, url }, index) => <React.Fragment key={index}>
          {(index === 0 ? "참고 · " : " · ") + text(from) +
            (where === undefined ? "" : "(" + text(where) + ")") + " " + text(summary)}
          {url && <>{" "}{link(url, linkKey("references", index, url))}</>}
        </React.Fragment>)}
      </Text>
      {references.some(({ url }, index) => url && failedLinks.has(linkKey("references", index, url))) && linkError()}
    </View>}
    {part.footer !== undefined && <Text selectable style={{ color: colors.foregroundMuted }}>{text(part.footer)}</Text>}
  </SurfaceCard>;
}
