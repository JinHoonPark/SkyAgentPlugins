import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import React, { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { validatePreview, type PreviewResult } from "../shared/preview.ts";
import { formatBlockError } from "../shared/validate.ts";
import { SurfaceView } from "./render.tsx";
import { createInteraction } from "./respond.ts";

export type PreviewColors = PluginScreenProps["theme"]["colors"];

function PreviewCard({ result, colors }: {
  result: Extract<PreviewResult, { kind: "surface" }>; colors: PreviewColors;
}) {
  const [interaction] = useState(createInteraction);
  const [answer, setAnswer] = useState<string>();
  return <View testID="agent-ui-preview-stage" style={{ gap: 12, padding: 24, borderWidth: 1, borderColor: colors.border,
    borderRadius: 12, backgroundColor: colors.surface0 }}>
    <SurfaceView surface={result.surface} surfaceId={result.id} questionVersions={result.questionVersions}
      colors={colors} interaction={interaction} preview
      readiness={{ available: true, busy: false, answered: false, pending: false }}
      lastHumanSeq={0} epoch="preview" onAnswer={(_kind, text) => setAnswer(text)} />
    {answer !== undefined && <View testID="agent-ui-preview-result" accessibilityLiveRegion="polite"
      style={{ padding: 12, borderWidth: 1, borderColor: colors.accent, borderRadius: 8, backgroundColor: colors.surface1 }}>
      <Text selectable style={{ color: colors.foreground, fontSize: 13, lineHeight: 20 }}>{answer}</Text>
    </View>}
  </View>;
}

export function ExpressPreview({ body, colors }: { body: string; colors: PreviewColors }) {
  const result = useMemo(() => validatePreview(body), [body]);
  if (result.kind === "empty") return <View testID="agent-ui-preview-empty" style={{ paddingVertical: 20, paddingHorizontal: 16,
    borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, borderRadius: 10, backgroundColor: colors.surface0 }}>
    <Text style={{ color: colors.foregroundMuted, fontSize: 13, textAlign: "center" }}>Express 문장을 입력하세요.</Text>
  </View>;
  if (result.kind === "error") return <View testID="agent-ui-preview-errors" style={{ gap: 8, padding: 12, borderWidth: 1,
    borderColor: colors.statusDanger, borderRadius: 10, backgroundColor: colors.surface0 }}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <Icon name="AlertCircle" size={15} color={colors.statusDanger} />
      <Text style={{ color: colors.statusDanger, fontSize: 13, fontWeight: "700" }}>{"검증 오류 " + result.errors.length + "건"}</Text>
    </View>
    <View accessibilityRole="alert" style={{ gap: 4 }}>
      {result.errors.map((error, index) =>
        <Text key={index} selectable style={{ color: colors.foreground, fontFamily: "monospace", fontSize: 12, lineHeight: 18 }}>
          {formatBlockError(error)}</Text>)}
    </View>
  </View>;
  return <PreviewCard key={body} result={result} colors={colors} />;
}
