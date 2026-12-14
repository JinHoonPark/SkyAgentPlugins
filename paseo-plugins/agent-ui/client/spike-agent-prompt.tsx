import { usePaseo, useRpc } from "@getpaseo/plugin/client";
import React, { useState } from "react";
import { TextInput, View } from "react-native";
import { playgroundCwd } from "../shared/rpc.ts";
import { validatePreview } from "../shared/preview.ts";
import { formatBlockError } from "../shared/validate.ts";
import { extractSpikeExpress, extractSpikeUnsupported, playgroundAgentMetadata, spikePurposeGuidance, spikeRepairPrompt, spikeUnsupportedMarker } from "../shared/spike-playground.ts";
import { CardBox, FieldLabel, GalleryButton, inputStyle, Section, StatusLine } from "./gallery-ui.tsx";
import type { PreviewColors } from "./preview.tsx";

// SPIKE: fixed provider/model and default host cwd; keep the agent for follow-up prompts.
const model = "codex/gpt-6.2-sol";
export function SpikeAgentPrompt({ colors, onChangeBody, onBusyChange }: {
  colors: PreviewColors; onChangeBody: (value: string) => void; onBusyChange?: (busy: boolean) => void;
}) {
  const paseo = usePaseo();
  const getCwd = useRpc(playgroundCwd);
  const [prompt, setPrompt] = useState("");
  const [agentId, setAgentId] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: "success" | "warning" | "error"; text: string }>();
  const disabled = busy || !prompt.trim();

  async function run() {
    if (disabled) return;
    onBusyChange?.(true);
    setBusy(true);
    setStatus(undefined);
    const start = Date.now();
    try {
      const agent = agentId ? paseo.agents.ref(agentId) : await paseo.agents.create({
        cwd: await getCwd({}), title: "Agent UI Playground", config: { provider: model }, background: true,
        metadata: { [playgroundAgentMetadata]: true },
      });
      setAgentId(agent.id);
      let message =
        "도구나 파일을 사용하지 말고, 현재 카탈로그의 부품으로 사용자의 목적을 이룰 수 있으면 새 화면 한 개를 A2UI Express 코드 펜스로 답하세요.\n" +
        spikePurposeGuidance + "\n" +
        "목적 자체를 현재 카탈로그의 부품 조합으로 표현할 수 없을 때만 Express 블록이나 대체 화면을 만들지 말고, 다음 형식으로만 답하세요. 첫 줄은 표지를 그대로 쓰고 빠진 기능을 한국어로 구체적으로 한 줄에 하나씩(한 개 이상) 나열하세요.\n" +
        spikeUnsupportedMarker + "\n- 빠진 기능 1\n- 빠진 기능 2\n\n" + prompt;
      const maxRepairs = 2;
      for (let attempt = 0; attempt <= maxRepairs; attempt++) {
        const result = await (attempt === 0 ? agent : paseo.agents.ref(agent.id)).run(message, { timeoutMs: 120000 });
        if (result.status !== "idle") throw new Error(result.error ?? result.status);
        const answer = result.lastMessage ?? "";
        const unsupported = extractSpikeUnsupported(answer);
        if (unsupported) {
          const warning = ["현재 카탈로그에서 지원하지 않는 기능입니다.",
            ...unsupported.map(feature => "- " + feature)].join("\n");
          setStatus({ kind: "warning", text: warning });
          return;
        }
        let body: string;
        try {
          body = extractSpikeExpress(answer);
        } catch (error) {
          if (attempt === maxRepairs) throw error;
          message = spikeRepairPrompt([error instanceof Error ? error.message : String(error)]);
          continue;
        }
        const preview = validatePreview(body);
        if (preview.kind === "error") {
          if (attempt === maxRepairs) {
            onChangeBody(body);
            return;
          }
          message = spikeRepairPrompt(preview.errors.map(formatBlockError));
          continue;
        }
        onChangeBody(body);
        setStatus({ kind: "success", text: "완료: 미리보기를 확인하세요. (" + ((Date.now() - start) / 1000).toFixed(1) + "초)" });
        return;
      }
    } catch (error) {
      setStatus({ kind: "error", text: "오류: " + (error instanceof Error ? error.message : String(error)) });
    } finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  }
  return <Section colors={colors} title="에이전트에게 지시" testID="agent-ui-agent-prompt">
    <CardBox colors={colors} style={{ gap: 14, padding: 16 }}>
    <View style={{ gap: 6 }}>
      <FieldLabel colors={colors} label="지시문" />
      <TextInput accessibilityLabel="에이전트 지시문" multiline editable={!busy} value={prompt} onChangeText={setPrompt}
        placeholder="예: 한국어로 옵션 가/나를 고르는 선택 질문을 한 화면으로 만들어줘"
        placeholderTextColor={colors.foregroundMuted}
        style={{ ...inputStyle(colors, busy), minHeight: 88, textAlignVertical: "top" }} />
    </View>
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row" }}>
        <GalleryButton colors={colors} variant="primary" icon="Send" disabled={disabled} onPress={run}
          label={busy ? "답변 대기 중…" : agentId ? "같은 에이전트에게 수정 지시" : "에이전트에게 지시"} />
      </View>
      {status && <StatusLine colors={colors} kind={status.kind} text={status.text} />}
    </View>
    </CardBox>
  </Section>;
}
