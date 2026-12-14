import React, { useMemo, type ReactNode } from "react";
import { ScrollView, TextInput, View } from "react-native";
import { validatePreview } from "../shared/preview.ts";
import { templateLimits } from "../shared/templates.ts";
import { Badge, CharCount, Section, space } from "./gallery-ui.tsx";
import { ExpressPreview, type PreviewColors } from "./preview.tsx";

/**
 * 넓은 배치와 좁은 배치가 같은 트리를 써서 너비가 바뀌어도 미리보기의 답 상태가 남는다.
 * 지시(agentPrompt) → 원문 → 미리보기 순서로 섹션을 쌓는다(섹션 이름은 내용 카드 바깥 위). 템플릿 저장은 미리보기 섹션 머리(previewAside)와
 * 미리보기 무대 아래(children)에 둔다. 저장 양식을 열고 닫아도 미리보기 트리는 그대로라 답 상태가 남는다.
 * locked이면 에이전트 답변을 기다리는 중이라 원문을 고칠 수 없다.
 */
export function Playground({ body, onChangeBody, colors, wide = false, agentPrompt, locked = false, previewAside, children }: {
  body: string; onChangeBody: (body: string) => void; colors: PreviewColors; wide?: boolean; agentPrompt?: ReactNode;
  locked?: boolean; previewAside?: ReactNode; children?: ReactNode;
}) {
  const result = useMemo(() => validatePreview(body), [body]);
  // 본문 글자 수는 템플릿 저장 한도 기준이며 다른 칸처럼 80% 이상일 때만 보인다(shared/templates.ts와 같은 셈).
  const bodyAside = <>
    <CharCount colors={colors} length={[...body].length} max={templateLimits.body} />
    {result.kind === "error" && <Badge colors={colors} tone="danger" label={"검증 오류 " + result.errors.length + "건"} />}
  </>;
  return <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }}
    contentContainerStyle={{ flexGrow: 1, gap: space.between, padding: wide ? space.page : space.pageNarrow }}>
    {agentPrompt}
    <View testID="agent-ui-playground-work" style={{ flexDirection: wide ? "row" : "column", alignItems: wide ? "stretch" : undefined,
      gap: wide ? space.page : space.between }}>
      <Section colors={colors} grow={wide} title="Express 원문" aside={bodyAside}>
        <TextInput accessibilityLabel="Express 문장" multiline value={body} onChangeText={onChangeBody} editable={!locked}
          autoCapitalize="none" autoCorrect={false} spellCheck={false}
          placeholder={"surface(\"my-ui\")\nroot = Text(\"안녕하세요\")"} placeholderTextColor={colors.foregroundMuted}
          style={{ flex: wide ? 1 : undefined, minHeight: wide ? 320 : 240, maxHeight: wide ? undefined : 360,
            padding: 14, borderWidth: 1, borderColor: colors.foregroundMuted, borderRadius: 8, color: colors.foreground,
            backgroundColor: locked ? colors.surface2 : colors.surface0, fontSize: 13, lineHeight: 20,
            textAlignVertical: "top", fontFamily: "monospace" }} />
      </Section>
      <Section colors={colors} grow={wide} title="미리보기" aside={previewAside}>
        <ExpressPreview body={body} colors={colors} />
        {children}
      </Section>
    </View>
  </ScrollView>;
}
