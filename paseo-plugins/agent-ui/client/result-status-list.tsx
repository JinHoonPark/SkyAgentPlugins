import React, { useState } from "react";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import type { Component, Json } from "../shared/a2ui.ts";
import type { PartColors } from "./decision-options.tsx";
import { display, type Scope } from "./functions.ts";
import { statusColor } from "./status-color.ts";

const statusIcons = {
  success: { name: "CircleCheck", label: "성공" },
  warning: { name: "TriangleAlert", label: "경고" },
  failure: { name: "CircleX", label: "실패" },
  info: { name: "Info", label: "정보" },
} as const;

type ResultStatusList = Extract<Component, { component: "ResultStatusList" }>;

function ResultStatusRow({ question, answer, description, kind, index, colors }: {
  question: string; answer: string; description: string;
  kind: ResultStatusList["items"][number]["kind"]; index: number; colors: PartColors;
}) {
  const color = colors[statusColor[kind]];
  const icon = statusIcons[kind];
  const defaultExpanded = kind === "warning" || kind === "failure";
  const [expansion, setExpansion] = useState<boolean>();
  const expanded = expansion ?? defaultExpanded;
  const line = <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
    <View accessible accessibilityRole="image" accessibilityLabel={icon.label} style={{ marginTop: 2 }}>
      <Icon name={icon.name} size={16} color={color} />
    </View>
    <Text selectable={!description} style={{ color: colors.foreground, fontSize: 14, flexShrink: 1, minWidth: 0 }}>
      {question}
      <Text style={{ color: colors.foregroundMuted }}>{" →\u00a0"}</Text>
      <Text testID={"agent-ui-result-" + kind} style={{ color, fontWeight: "600" }}>{answer}</Text>
      {description && <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
        {expanded ? "  접기\u00a0⌃" : "  자세히\u00a0⌄"}
      </Text>}
    </Text>
  </View>;
  return <View style={{ paddingHorizontal: 2, paddingVertical: 10 }}>
    {index > 0 && <View pointerEvents="none" style={{ position: "absolute", top: 0, right: 0, left: 0,
      height: 1, backgroundColor: colors.foreground, opacity: 0.13 }} />}
    {description ? <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
      accessibilityLabel={`${icon.label}, ${question} ${answer}${expanded ? " " + description : ""}`}
      onPress={() => setExpansion(value => !(value ?? defaultExpanded))}
      style={{ marginVertical: -6, paddingVertical: 6, borderRadius: 6 }}>
      {line}
      {expanded && <Text numberOfLines={3} style={{ marginTop: 6, marginLeft: 26, maxWidth: 480,
        color: colors.foregroundMuted, fontSize: 13, lineHeight: 19.5 }}>{description}</Text>}
    </Pressable> : <View>{line}</View>}
  </View>;
}

export function ResultStatusListView({ part, data, scope, colors }: {
  part: ResultStatusList; data: Json; scope: Scope; colors: PartColors;
}) {
  const { items } = part;
  const completed = items.filter(({ kind }) => kind === "success").length;
  const occurrences = new Map<string, number>();
  return <View style={{ minWidth: 0 }}>
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 12, rowGap: 4,
      paddingHorizontal: 2, paddingBottom: 12 }}>
      <Text style={{ color: colors.foregroundMuted, fontSize: 13, flexShrink: 1 }}>
        <Text style={{ color: colors.foreground, fontWeight: "600" }}>{`${items.length}건 중 ${completed}건`}</Text>
        {" 확인 완료"}
      </Text>
      <View aria-hidden style={{ flexDirection: "row", flexGrow: 1, flexShrink: 1, flexBasis: 96,
        maxWidth: 240, columnGap: items.length > 32 ? 0 : 3 }}>
        {items.map(({ kind }, index) => (
          <View key={index} style={{ flex: 1, height: 6, borderRadius: 3, overflow: "hidden",
            backgroundColor: kind === "info" ? colors.surface2 : colors[statusColor[kind]] }}>
            {kind === "info" && <View pointerEvents="none" style={{ flex: 1,
              backgroundColor: colors[statusColor.info], opacity: 0.45 }} />}
          </View>
        ))}
      </View>
    </View>
    {items.map(({ label, status, kind, detail }, index) => {
      const question = display(label, data, scope);
      const answer = display(status, data, scope);
      const description = display(detail, data, scope);
      const identity = JSON.stringify([question, answer, kind, description]);
      const occurrence = occurrences.get(identity) ?? 0;
      occurrences.set(identity, occurrence + 1);
      return <ResultStatusRow key={identity + ":" + occurrence} {...{ question, answer, description, kind, index, colors }} />;
    })}
  </View>;
}
