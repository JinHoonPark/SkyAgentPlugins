import { useSettings, type SettingsState } from "@getpaseo/plugin/client";
import { SettingsAction } from "@getpaseo/plugin/client/ui";
import React, { useRef, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { validatePreview } from "../shared/preview.ts";
import { answerSettings } from "../shared/settings.ts";
import { changeTemplates, maxTemplates, templateLimits, type TemplateChange, type UserTemplate } from "../shared/templates.ts";
import { Badge, CardBox, ConfirmPanel, FieldLabel, GalleryButton, inputStyle, Section, StatusLine } from "./gallery-ui.tsx";
import type { PreviewColors } from "./preview.tsx";

type HostSettings = SettingsState<typeof answerSettings.schema>;

export function SettingsRecovery({ state }: { state: HostSettings }) {
  const [resetFailed, setResetFailed] = useState(false);
  if (state.status !== "error" && state.status !== "invalid") return null;
  async function reset() {
    setResetFailed(false);
    if (await state.reset()) await state.reload();
    else setResetFailed(true);
  }
  return <>
    <SettingsAction label="저장된 설정을 읽을 수 없습니다" actionLabel="다시 읽기"
      error={state.error} disabled={state.saving} onPress={() => { setResetFailed(false); void state.reload(); }} />
    <SettingsAction label="Agent UI 호스트 설정" actionLabel="기본값으로 되돌리기"
      error={resetFailed ? state.saveError ?? "호스트 설정을 기본값으로 되돌리지 못했습니다." : undefined}
      disabled={state.saving} onPress={() => { void reset(); }} />
  </>;
}

export type TemplateDraft = ReturnType<typeof useTemplateDraft>;

/** 표시 위치와 사용자 이름은 별도 필드로 구분한다. */
type FeedbackPlace = { where: "form" | "list" } | { where: "row"; name: string };
type Feedback = FeedbackPlace & { kind: "busy" | "success" | "error"; text?: string };

export function useTemplateDraft(body: string, onChangeBody: (body: string) => boolean) {
  const state = useSettings(answerSettings);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [target, setTarget] = useState<string>();
  const [confirmingTarget, setConfirmingTarget] = useState<string>();
  const [feedback, setFeedback] = useState<Feedback>();
  const [formOpen, setFormOpen] = useState(false);
  const writing = useRef(false);
  const saving = state.saving || feedback?.kind === "busy";
  const disabled = state.status !== "ready" || saving;
  const templates = state.status === "ready" ? state.values.templates : [];
  const draft = { name, description, body };

  function load(template: UserTemplate) {
    if (disabled || writing.current || !onChangeBody(template.body)) return false;
    setName(template.name);
    setDescription(template.description);
    setTarget(template.name);
    setFormOpen(true);
    setConfirmingTarget(undefined);
    setFeedback(undefined);
    return true;
  }

  async function save(change: TemplateChange, place: FeedbackPlace) {
    if (state.status !== "ready" || state.saving || writing.current) return;
    setFeedback(undefined);
    const result = changeTemplates(state.values.templates, change);
    if ("error" in result) {
      setFeedback({ ...place, kind: "error", text: result.error });
      return;
    }
    writing.current = true;
    const name = change.kind === "add" ? change.draft.name.trim() : change.target;
    const progress = change.kind === "add" ? "저장 중…" : change.kind === "delete" ? "삭제하는 중…" : "덮어쓰는 중…";
    setFeedback({ ...place, kind: "busy", text: "「" + name + "」 템플릿을 " + progress });
    try {
      if (!await state.save({ ...state.values, templates: result.templates }, state.revision)) {
        setFeedback({ ...place, kind: "error" });
        return;
      }
      if (change.kind === "overwrite" && change.target === target) setTarget(change.draft.name.trim());
      if (change.kind === "delete" && change.target === target) setTarget(undefined);
      setFeedback(change.kind === "delete"
        ? { where: "list", kind: "success", text: "「" + change.target + "」 템플릿을 삭제했습니다." }
        : change.kind === "overwrite"
          ? { ...place, kind: "success", text: "「" + change.target + "」 템플릿을 덮어썼습니다. 새 세션부터 반영됩니다." }
          : { ...place, kind: "success", text: "「" + change.draft.name.trim() + "」 템플릿을 저장했습니다. 새 세션부터 반영됩니다." });
    } finally {
      writing.current = false;
    }
  }
  function feedbackAt(place: FeedbackPlace) {
    if (feedback?.where !== place.where || (place.where === "row" && (feedback.where !== "row" || feedback.name !== place.name))) return undefined;
    return { kind: feedback.kind, text: feedback.text ?? state.saveError ?? "호스트 설정에 저장하지 못했습니다." };
  }
  function toggleForm() {
    if (formOpen) setConfirmingTarget(undefined);
    setFormOpen(!formOpen);
  }
  return { state, name, setName, description, setDescription, target, confirmingTarget, setConfirmingTarget, draft, templates, disabled,
    formOpen, toggleForm, feedbackAt, load, save };
}

function Feedback({ colors, feedback }: { colors: PreviewColors; feedback?: { kind: "busy" | "success" | "error"; text: string } }) {
  return feedback ? <StatusLine colors={colors} kind={feedback.kind} text={feedback.text} /> : null;
}

/** 빈 칸·글자 수 초과·원문 검증 오류처럼 화면에서 보이는 이유만 저장 버튼을 끈다. 이름 중복·개수 초과는 누른 뒤 알린다. */
function visiblyIncomplete(draft: UserTemplate) {
  const over = (value: string, max: number) => [...value.trim()].length > max;
  return !draft.name.trim() || !draft.description.trim() || over(draft.name, templateLimits.name)
    || over(draft.description, templateLimits.description) || [...draft.body].length > templateLimits.body
    || validatePreview(draft.body).kind !== "surface";
}

/** 미리보기 섹션 머리에서 저장 양식을 열고 접는다. 불러오기는 양식을 연 상태로 만든다. */
export function TemplateSaveToggle({ templates, colors }: { templates: TemplateDraft; colors: PreviewColors }) {
  const { formOpen, toggleForm } = templates;
  return <GalleryButton colors={colors} icon={formOpen ? "ChevronDown" : "Save"} expanded={formOpen}
    label={formOpen ? "저장 접기" : "템플릿으로 저장"} onPress={toggleForm} />;
}

/** 미리보기 카드 바로 아래, 같은 섹션 안에 선 하나로 나눠 연다. 닫혀 있으면 그리지 않는다. */
export function TemplateSaveForm({ templates, colors }: { templates: TemplateDraft; colors: PreviewColors }) {
  const { state, name, setName, description, setDescription, target, draft, disabled, feedbackAt, save, formOpen } = templates;
  const { confirmingTarget, setConfirmingTarget } = templates;
  if (!formOpen) return null;
  const blocked = disabled || visiblyIncomplete(draft);
  return <View testID="agent-ui-template-save" style={{ gap: 14, paddingTop: 16, borderTopWidth: 1, borderColor: colors.border }}>
    <View style={{ gap: 14, maxWidth: 560 }}>
      <View style={{ gap: 6 }}>
        <FieldLabel colors={colors} label="템플릿 이름" count={{ value: name, max: templateLimits.name }} />
        <TextInput accessibilityLabel="템플릿 이름" value={name} onChangeText={setName} editable={!disabled}
          placeholder="예: 배포 승인 질문" placeholderTextColor={colors.foregroundMuted} style={inputStyle(colors, disabled)} />
      </View>
      <View style={{ gap: 6 }}>
        <FieldLabel colors={colors} label="언제 쓰는지" count={{ value: description, max: templateLimits.description }} />
        <TextInput accessibilityLabel="언제 쓰는지" multiline value={description} onChangeText={setDescription} editable={!disabled}
          placeholder="예: 배포 전에 진행 여부를 물을 때" placeholderTextColor={colors.foregroundMuted}
          style={{ ...inputStyle(colors, disabled), minHeight: 72, textAlignVertical: "top" }} />
      </View>
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <GalleryButton colors={colors} variant="primary" icon="Save" label="저장" disabled={blocked}
            onPress={() => { setConfirmingTarget(undefined); void save({ kind: "add", draft }, { where: "form" }); }} />
          {target !== undefined && <GalleryButton colors={colors} label={"「" + target + "」에 덮어쓰기"} disabled={blocked}
            onPress={() => setConfirmingTarget(target)} />}
          {state.status === "ready" && <View style={{ marginLeft: "auto" }}>
            <Badge colors={colors} label={templates.templates.length + "/" + maxTemplates} />
          </View>}
        </View>
        {target !== undefined && confirmingTarget === target && <ConfirmPanel colors={colors} confirmLabel="덮어쓰기 확인" disabled={blocked}
          message={"「" + target + "」 템플릿을 지금 내용으로 덮어쓸까요?"}
          onConfirm={() => { setConfirmingTarget(undefined); void save({ kind: "overwrite", target, draft }, { where: "form" }); }}
          onCancel={() => setConfirmingTarget(undefined)} />}
        <Feedback colors={colors} feedback={feedbackAt({ where: "form" })} />
        {(state.status === "error" || state.status === "invalid") && <View style={{ flexDirection: "row", flexWrap: "wrap",
          alignItems: "center", gap: 8 }}>
          <View style={{ flex: 1, minWidth: 200 }}>
            <StatusLine colors={colors} kind="error" text="저장된 설정을 읽을 수 없습니다." />
          </View>
          <GalleryButton colors={colors} icon="RefreshCw" label="다시 읽기" disabled={state.saving}
            onPress={() => { void state.reload(); }} />
        </View>}
      </View>
    </View>
  </View>;
}

export function TemplateList({ templates, colors, onLoad, bodyLocked = false }: {
  templates: TemplateDraft; colors: PreviewColors; onLoad: () => void; bodyLocked?: boolean;
}) {
  const { state, target, draft, disabled, feedbackAt, load, save } = templates;
  const [confirm, setConfirm] = useState<{ kind: "overwrite" | "delete"; target: string }>();
  // Playground 원문이 비었거나 검증 오류가 있으면 덮어쓰기를 끈다. 길이 초과는 누른 뒤 알린다.
  const bodyInvalid = validatePreview(draft.body).kind !== "surface";
  const list = state.status === "ready" ? state.values.templates : [];
  return <View style={{ gap: 16 }}>
    <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
      <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: 18, fontWeight: "700", lineHeight: 24 }}>
        사용자 템플릿</Text>
      {state.status === "ready" && <Badge colors={colors} label={list.length + "/" + maxTemplates} />}
    </View>
    <SettingsRecovery state={state} />
    {state.status === "loading" && <StatusLine colors={colors} kind="busy" text="템플릿을 읽는 중입니다." />}
    <Feedback colors={colors} feedback={feedbackAt({ where: "list" })} />
    {state.status === "ready" && list.length === 0 && <Section colors={colors} title="저장한 템플릿이 없습니다">
      <CardBox colors={colors} style={{ flexDirection: "row", padding: 16 }}>
        <GalleryButton colors={colors} variant="primary" icon="ArrowRight" label="Playground로 이동" onPress={onLoad} />
      </CardBox>
    </Section>}
    {list.map(template => {
      const editing = template.name === target;
      const asking = confirm?.target === template.name ? confirm.kind : undefined;
      return <View key={template.name} testID="agent-ui-template-row" style={{ gap: 10, padding: 14, borderWidth: 1,
        borderColor: editing ? colors.accent : colors.border, borderRadius: 10, backgroundColor: colors.surface1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <Text style={{ flexShrink: 1, color: colors.foreground, fontSize: 15, fontWeight: "700", lineHeight: 21 }}>{template.name}</Text>
          {editing && <Badge colors={colors} tone="accent" label="편집 중" />}
        </View>
        <Text style={{ color: colors.foregroundMuted, fontSize: 13, lineHeight: 19 }}>{template.description}</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <GalleryButton colors={colors} variant="primary" icon="FolderOpen" label="Playground로 불러오기" disabled={disabled || bodyLocked}
            accessibilityLabel={"「" + template.name + "」 Playground로 불러오기"}
            onPress={() => { if (load(template)) { setConfirm(undefined); onLoad(); } }} />
          <GalleryButton colors={colors} label="덮어쓰기" disabled={disabled || bodyInvalid}
            accessibilityLabel={"현재 Playground 내용으로 「" + template.name + "」 덮어쓰기"}
            onPress={() => setConfirm({ kind: "overwrite", target: template.name })} />
          <GalleryButton colors={colors} variant="danger" icon="Trash2" label="삭제" disabled={disabled}
            accessibilityLabel={"「" + template.name + "」 삭제"}
            onPress={() => setConfirm({ kind: "delete", target: template.name })} />
        </View>
        {asking === "overwrite" && <ConfirmPanel colors={colors} confirmLabel="덮어쓰기 확인" disabled={disabled || bodyInvalid}
          message={"「" + template.name + "」 원문을 현재 Playground 원문으로 덮어쓸까요?"}
          onConfirm={() => {
            setConfirm(undefined);
            void save({ kind: "overwrite", target: template.name, draft: { ...template, body: draft.body } }, { where: "row", name: template.name });
          }}
          onCancel={() => setConfirm(undefined)} />}
        {asking === "delete" && <ConfirmPanel colors={colors} danger confirmLabel="삭제 확인" disabled={disabled}
          message={"「" + template.name + "」 템플릿을 삭제할까요?"}
          onConfirm={() => { setConfirm(undefined); void save({ kind: "delete", target: template.name }, { where: "row", name: template.name }); }}
          onCancel={() => setConfirm(undefined)} />}
        <Feedback colors={colors} feedback={feedbackAt({ where: "row", name: template.name })} />
      </View>;
    })}
  </View>;
}
