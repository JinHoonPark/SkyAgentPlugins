import { useSettings } from "@getpaseo/plugin/client";
import { SettingsAction, SettingsSection, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { answerSettings, settingsHint } from "../shared/settings.ts";

export function SettingsScreen() {
  const state = useSettings(answerSettings);
  const ready = state.status === "ready";
  const error = state.status === "error" || state.status === "invalid" ? state.error : state.saveError;
  return (
    <SettingsSection title="답변 형식">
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
      {state.status === "invalid" ? (
        <SettingsAction label="저장된 설정을 읽을 수 없습니다" actionLabel="기본값으로 되돌리기"
          disabled={state.saving} onPress={() => { void state.reset(); }} />
      ) : null}
    </SettingsSection>
  );
}
