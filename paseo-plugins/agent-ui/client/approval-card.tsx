import React from "react";
import { Text, View } from "react-native";
import type { ApprovalCard, Json } from "../shared/a2ui.ts";
import { DecisionOptions, type PartColors } from "./decision-options.tsx";
import { display, evaluate, type Scope } from "./functions.ts";
import { approvalOptions } from "./input-state.ts";
import { cardHeaderTint, questionHeading } from "./card-header.ts";
import { SurfaceCard } from "./surface-card.tsx";

export function ApprovalCardView({ part, data, scope, colors, selected, locked, onSelect, number, total, past, insideCard }: {
  part: ApprovalCard; data: Json; scope: Scope; colors: PartColors;
  selected?: string; locked: boolean; onSelect: (id: string) => void;
  number?: number; total: number; past: boolean; insideCard: boolean;
}) {
  const reversible = evaluate(part.reversible, data, scope) === true;
  const meta = [part.count !== undefined ? part.count + "회" : "", part.scale !== undefined ? display(part.scale, data, scope) : ""]
    .filter(Boolean).join(" · ");
  const choice = approvalOptions.find(option => option.id === selected);
  const status = past ? "응답됨" : choice ? "✓ " + choice.label : "미선택";
  return <SurfaceCard {...{ colors, insideCard, status }} gap={12}
    tint={cardHeaderTint({ component: part.component, past, reversible })}
    heading={questionHeading(number, total, "승인 요청")} title={display(part.question, data, scope)} successful={!!choice && !past}>
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
        <Text style={{ width: 64, color: colors.foregroundMuted, fontSize: 12 }}>실행할 일</Text>
        <Text selectable style={{ flex: 1, color: colors.foreground, fontSize: 15, fontWeight: "600" }}>{display(part.operation, data, scope)}</Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
        <Text style={{ width: 64, color: colors.foregroundMuted, fontSize: 12 }}>대상</Text>
        <Text selectable style={{ flex: 1, color: colors.foreground }}>{display(part.target, data, scope)}</Text>
      </View>
      {meta !== "" && <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
        <Text style={{ width: 64, color: colors.foregroundMuted, fontSize: 12 }}>규모</Text>
        <Text selectable style={{ flex: 1, color: colors.foreground }}>{meta}</Text>
      </View>}
      {!reversible && <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text style={{ width: 64, color: colors.foregroundMuted, fontSize: 12 }}>되돌리기</Text>
        <Text style={{ color: colors.statusDanger, fontSize: 12, fontWeight: "700", borderWidth: 1, borderColor: colors.statusDanger,
          borderRadius: 9, paddingHorizontal: 8, paddingVertical: 1, overflow: "hidden" }}>⚠ 되돌릴 수 없음</Text>
      </View>}
    </View>
    <DecisionOptions options={approvalOptions} primary="approve" wide {...{ colors, selected, locked, onSelect }} />
  </SurfaceCard>;
}
