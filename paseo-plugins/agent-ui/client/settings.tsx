import React from "react";
import { useSettings } from "@getpaseo/plugin/client";
import { SettingsAction, SettingsSection, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { SettingsRecovery } from "./template-management.tsx";
import { answerSettings, settingsHint } from "../shared/settings.ts";

export function SettingsScreen({ openGallery }: { openGallery: () => void }) {
  const state = useSettings(answerSettings);
  const ready = state.status === "ready";
  const error = state.status === "error" || state.status === "invalid" ? state.error : state.saveError;
  return (
    <SettingsSection title="답변 형식">
      <SettingsAction label="부품과 예시" actionLabel="갤러리 열기" onPress={openGallery} />
      <SettingsSwitch
        label="Better Paseo 호환 모드"
        hint={settingsHint}
        value={ready ? state.values.betterPaseoCompat : false}
        disabled={!ready || state.saving}
        error={error}
        testID="agent-ui-better-paseo-compat"
        onValueChange={value => {
          if (state.status === "ready") void state.save({ ...state.values, betterPaseoCompat: value }, state.revision);
        }}
      />
      <SettingsRecovery state={state} />
    </SettingsSection>
  );
}
