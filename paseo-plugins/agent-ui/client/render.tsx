import {
  useAgent, useComposers, usePaseo, useRpc, type PluginClientContext, type PluginTimelineItemProps,
} from "@getpaseo/plugin/client";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Pressable, Switch, Text, TextInput, View, type ViewStyle } from "react-native";
import type { z } from "zod";
import { rendererRow, type Json } from "../shared/a2ui.ts";
import { appendToComposer, chosenOptions, summarizeAnswer, type AnswerField } from "../shared/answer.ts";
import { replyRpc } from "../shared/rpc.ts";
import { checkInput, toBoolean } from "./functions.ts";
import { createHistoryStore } from "./history.ts";
import {
  boundText, createInputStore, editValue, isInput, mergeBindings, readInput, readValue, type InputPart, type InputValue,
} from "./input-state.ts";
import { buildTree, flatten, paginate, type RenderNode } from "./pagination.ts";

type Props = PluginTimelineItemProps<z.infer<typeof rendererRow>>;
type Colors = Props["theme"]["colors"];
type Field = AnswerField & { key: string; part: InputPart; scope: string[] };
const justify = { start: "flex-start", end: "flex-end", center: "center", spaceBetween: "space-between",
  spaceAround: "space-around", spaceEvenly: "space-evenly", stretch: "flex-start" } as const;
const align = { start: "flex-start", end: "flex-end", center: "center", stretch: "stretch" } as const;
const agentStatus = (agent: { status: string }) => agent.status;

function actionStyle(colors: Colors, primary: boolean, borderless: boolean): ViewStyle {
  return {
    minHeight: 44, maxWidth: "100%", justifyContent: "center", paddingHorizontal: 12, paddingVertical: 7,
    borderRadius: 8, borderWidth: borderless ? 0 : 1,
    borderColor: primary ? colors.accent : colors.border,
    backgroundColor: borderless ? undefined : primary ? colors.accent : colors.surface2,
  };
}

function Action({ label, colors, disabled, primary, onPress }: {
  label: string; colors: Colors; disabled: boolean; primary?: boolean; onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled }}
      onPress={onPress}
      style={({ pressed }) => [actionStyle(colors, !!primary, false), { opacity: disabled ? 0.55 : pressed ? 0.78 : 1 }]}>
      <Text selectable style={{ color: primary ? colors.accentForeground : colors.foreground, fontSize: 14, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}

function FieldView({ field, colors, data, locked, error, onEdit }: {
  field: Field; colors: Colors; data: Json; locked: boolean; error?: string; onEdit: (value: InputValue) => void;
}) {
  const [filter, setFilter] = useState("");
  const border = error ? colors.statusDanger : colors.border;
  const inputStyle = { minHeight: 44, borderWidth: 1, borderColor: border, borderRadius: 8, paddingHorizontal: 10,
    color: colors.foreground, backgroundColor: colors.surface0, minWidth: 0, fontSize: 14 } as const;
  const { part, label } = field;
  const labelText = <Text selectable style={{ color: colors.foreground, fontSize: 14, fontWeight: "600", flexShrink: 1 }}>{label}</Text>;
  let control;
  if (field.kind === "choice" && part.component === "ChoicePicker") {
    const selected = chosenOptions(field.value, field.options, field.multiple).map(option => option.value);
    const chips = part.displayStyle === "chips";
    const recommendation = readValue(data, ["recommended", part.id]);
    const query = locked ? "" : filter.toLowerCase();
    control = <>
      {labelText}
      {part.filterable && !locked && <TextInput accessibilityLabel={label + " 선택지 검색"}
        style={inputStyle} placeholder="선택지 검색" placeholderTextColor={colors.foregroundMuted} value={filter} onChangeText={setFilter} />}
      <View style={{ flexDirection: chips ? "row" : "column", flexWrap: chips ? "wrap" : "nowrap", gap: 6 }}>
        {field.options.map((option, index) => {
          if (!option.label.toLowerCase().includes(query)) return null;
          const checked = selected.includes(option.value);
          const recommended = recommendation === option.value;
          return (
            <Pressable key={index} accessibilityRole={field.multiple ? "checkbox" : "radio"}
              accessibilityLabel={option.label + (recommended ? " (추천)" : "")}
              accessibilityState={{ checked, disabled: locked }} disabled={locked}
              onPress={() => onEdit(checked ? selected.filter(value => value !== option.value) :
                field.multiple ? [...selected, option.value] : [option.value])}
              style={({ pressed }) => ({
                minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8, maxWidth: "100%",
                borderWidth: 1, borderRadius: chips ? 20 : 8, borderColor: recommended ? colors.accent : colors.border,
                backgroundColor: checked ? colors.accent : colors.surface1,
                paddingHorizontal: 10, paddingVertical: 7, opacity: pressed ? 0.78 : 1,
              })}>
              {!chips && <View style={{
                width: 15, height: 15, flexShrink: 0, borderRadius: field.multiple ? 3 : 8,
                borderWidth: checked ? 4 : 1, borderColor: checked ? colors.accentForeground : colors.foregroundMuted,
                backgroundColor: checked ? colors.accent : colors.surface0,
              }} />}
              <Text selectable style={{ color: checked ? colors.accentForeground : colors.foreground, flexShrink: 1 }}>{option.label}</Text>
              {recommended && <Text selectable style={{ color: checked ? colors.accentForeground : colors.accent, fontWeight: "600" }}>추천</Text>}
            </Pressable>
          );
        })}
      </View>
    </>;
  } else if (part.component === "CheckBox") {
    control = (
      <View style={{ flexDirection: "row", gap: 12, alignItems: "center", minHeight: 44 }}>
        {labelText}
        <Switch accessibilityLabel={label} disabled={locked} value={toBoolean(field.value)}
          trackColor={{ false: colors.border, true: colors.accent }} thumbColor={colors.surface0} onValueChange={onEdit} />
      </View>
    );
  } else if (part.component === "TextField") {
    const multiline = part.variant === "longText";
    control = <>
      {labelText}
      <TextInput accessibilityLabel={label} value={typeof field.value === "string" ? field.value : ""}
        editable={!locked} multiline={multiline} onChangeText={onEdit}
        placeholder={part.placeholder === undefined ? undefined : boundText(part.placeholder, data, field.scope)}
        placeholderTextColor={colors.foregroundMuted}
        style={[inputStyle, multiline ? { minHeight: 88, textAlignVertical: "top", paddingTop: 10 } : undefined]} />
    </>;
  }
  return <View style={{ gap: 6, minWidth: 0 }}>
    {control}
    {error && <Text selectable accessibilityRole="alert" style={{ color: colors.statusDanger, fontSize: 13 }}>{error}</Text>}
  </View>;
}

function Tree({ node, colors, data, fields, errors, locked, actionDisabled, onEdit, onSend, foreground }: {
  node: RenderNode; colors: Colors; data: Json; fields: ReadonlyMap<string, Field>; errors: ReadonlyMap<string, string>;
  locked: boolean; actionDisabled: boolean; onEdit: (field: Field, value: InputValue) => void;
  onSend: (button: string) => void; foreground?: string;
}) {
  const { part, scope } = node;
  const children = (color = foreground) => node.children.map(child => (
    <View key={child.key} style={{ minWidth: 0, flexShrink: 1, flexGrow: child.part.weight,
      flexBasis: child.part.weight !== undefined && part.component === "Row" ? 0 : undefined }}>
      <Tree node={child} colors={colors} data={data} fields={fields} errors={errors} locked={locked}
        actionDisabled={actionDisabled} onEdit={onEdit} onSend={onSend} foreground={color} />
    </View>
  ));
  switch (part.component) {
    case "Row":
    case "Column":
      return <View style={{ flexDirection: part.component === "Row" ? "row" : "column", gap: 10, minWidth: 0,
        justifyContent: justify[part.justify ?? "start"], alignItems: align[part.align ?? "stretch"] }}>{children()}</View>;
    case "Card":
      return <View style={{ padding: 12, borderWidth: 1, borderColor: colors.border,
        borderRadius: 12, backgroundColor: colors.surface1 }}>{children()}</View>;
    case "Text":
      return <Text selectable style={{ color: foreground ?? (part.variant === "caption" ? colors.foregroundMuted : colors.foreground),
        fontSize: part.variant === "caption" ? 12 : 14, flexShrink: 1 }}>{boundText(part.text, data, scope)}</Text>;
    case "Divider":
      return <View style={part.axis === "vertical" ? { width: 1, minHeight: 16, flexGrow: 1, backgroundColor: colors.border } :
        { height: 1, alignSelf: "stretch", backgroundColor: colors.border }} />;
    case "Button": {
      const primary = part.variant === "primary";
      const label = flatten(node).flatMap(({ part: child, scope }) => child.component === "Text" ? [boundText(child.text, data, scope)] : []).join(" ");
      return <Pressable accessibilityRole="button" accessibilityLabel={label || "보내기"} disabled={actionDisabled}
        accessibilityState={{ disabled: actionDisabled }} onPress={() => onSend(label)}
        style={({ pressed }) => [actionStyle(colors, primary, part.variant === "borderless"),
          { opacity: actionDisabled ? 0.55 : pressed ? 0.78 : 1 }]}>
        {children(primary ? colors.accentForeground : colors.foreground)}
      </Pressable>;
    }
    default: {
      const field = fields.get(node.key);
      return field && <FieldView field={field} colors={colors} data={data} locked={locked}
        error={errors.get(node.key)} onEdit={value => onEdit(field, value)} />;
    }
  }
}

export function makeRenderer(client: PluginClientContext) {
  const history = createHistoryStore();
  const drafts = createInputStore();
  function Component({ item: { data: row }, agentId, host, theme }: Props) {
    const { surfaceId } = row;
    const agentKey = JSON.stringify([host.id, agentId]);
    const draftKey = JSON.stringify([host.id, agentId, surfaceId]);
    const paseo = usePaseo();
    const agent = useMemo(() => paseo.agents.ref(agentId), [paseo, agentId]);
    const status = useAgent(agentId, agentStatus);
    const selector = useMemo(() => ({ agentId }), [agentId]);
    const composers = useComposers(selector);
    const rpc = useRpc(replyRpc);
    const recorded = useSyncExternalStore(
      useCallback(notify => history.subscribe(agentKey, agent.timeline, notify), [agentKey, agent]),
      useCallback(() => history.snapshot(agentKey), [agentKey]),
    );
    const draft = useSyncExternalStore(
      useCallback(notify => drafts.subscribe(draftKey, notify), [draftKey]),
      useCallback(() => drafts.read(draftKey), [draftKey]),
    );
    const [page, setPage] = useState(0);
    const [showChecks, setShowChecks] = useState(false);
    const [notice, setNotice] = useState<string>();
    const entry = recorded instanceof Error ? undefined : recorded?.surfaces.get(surfaceId);
    useEffect(() => {
      if (entry?.surface === null) drafts.remove(draftKey);
    }, [draftKey, entry?.surface]);
    const surface = entry?.surface;
    const model = useMemo(() => surface && mergeBindings(surface, draft.edits).data, [surface, draft.edits]);
    const tree = useMemo(() => surface && model !== undefined ? buildTree(surface.components, model) : undefined, [surface, model]);
    const pages = useMemo(() => tree && paginate(tree), [tree]);
    const pageIndex = Math.min(page, (pages?.count ?? 1) - 1);
    useEffect(() => { setPage(previous => Math.min(previous, (pages?.count ?? 1) - 1)); }, [pages?.count]);

    const { colors } = theme;
    if (recorded instanceof Error) return <Text selectable accessibilityRole="alert" style={{ color: colors.statusDanger }}>UI를 불러오지 못했습니다.</Text>;
    if (!recorded || !entry || !surface || !tree || !pages || model === undefined) return null;
    const fields = flatten(tree).flatMap<Field>(({ part, key, scope }) => {
      if (!isInput(part)) return [];
      const { value, edited } = readInput({ part, key, scope }, surface, model, draft.edits);
      const label = boundText(part.label, model, scope);
      const base = { part, key, scope, label, value };
      if (part.component === "ChoicePicker") return [{ ...base, kind: "choice", multiple: part.variant === "multipleSelection",
        options: part.options.map(option => ({ ...option, label: boundText(option.label, model, scope) })) }];
      if (part.component === "CheckBox") return [{ ...base, kind: "checkbox", value: toBoolean(value), edited }];
      return [{ ...base, kind: "text" }];
    });
    const hasInputs = fields.length > 0;
    const answer = summarizeAnswer(fields);
    const activeDelivery = draft.delivery && (draft.delivery.status === "sending" || recorded.lastUserSeq <= draft.delivery.seqEnd) ? draft.delivery : undefined;
    const answered = recorded.lastUserSeq > entry.seqEnd || activeDelivery?.status === "answered";
    const locked = answered || !!activeDelivery;
    const actionDisabled = locked || status === "running";
    const failures = new Map(fields.flatMap(field => {
      const error = checkInput(field.part, model, field.scope);
      return error ? [[field.key, error] as const] : [];
    }));
    const visible = pages.page(pageIndex);
    const send = async (button?: string) => {
      const latest = drafts.read(draftKey);
      if (actionDisabled || (latest.delivery && recorded.lastUserSeq <= latest.delivery.seqEnd)) return;
      if (failures.size) {
        setShowChecks(true);
        const first = failures.keys().next();
        if (!first.done) setPage(pages.pageOf(first.value));
        return;
      }
      setNotice(undefined);
      drafts.write(draftKey, { ...latest, delivery: { seqEnd: entry.seqEnd, status: "sending" } });
      try {
        const result = await rpc({ agentId, surfaceId, text: answer.text(button) });
        const current = drafts.read(draftKey);
        if (result.status === "rejected") {
          drafts.write(draftKey, { ...current, delivery: undefined });
          setNotice(result.message ?? "보내지 못했습니다. 다시 시도해 주세요.");
        } else {
          drafts.write(draftKey, { ...current, delivery: { seqEnd: entry.seqEnd, status: result.status, message: result.message } });
        }
      } catch {
        drafts.write(draftKey, { ...drafts.read(draftKey), delivery: {
          seqEnd: entry.seqEnd, status: "uncertain", message: "메시지 수락 여부를 확인하고 있습니다.",
        } });
      } finally {
        void history.refresh(agentKey);
      }
    };
    const fill = () => {
      if (actionDisabled || !answer.hasAnswer) return;
      void appendToComposer(agentId, selector => client.composers(selector), answer.text())
        ?.catch(() => setNotice("입력창에 포커스를 옮기지 못했습니다."));
    };
    return (
      <View style={{ gap: 12, minWidth: 0, maxWidth: "100%" }}>
        {visible && <Tree node={visible} colors={colors} data={model} fields={new Map(fields.map(field => [field.key, field]))}
          errors={showChecks ? failures : new Map()} locked={locked} actionDisabled={actionDisabled}
          onEdit={(field, value) => {
            const current = drafts.read(draftKey);
            drafts.write(draftKey, { ...current, edits: editValue(current.edits, surface, field, value) });
          }} onSend={label => { void send(label); }} />}
        {pages.count > 1 && <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <Action label="이전" colors={colors} disabled={pageIndex === 0} onPress={() => setPage(pageIndex - 1)} />
          <Text selectable style={{ color: colors.foregroundMuted }}>{pageIndex + 1}/{pages.count}</Text>
          <Action label="다음" colors={colors} disabled={pageIndex === pages.count - 1} onPress={() => setPage(pageIndex + 1)} />
        </View>}
        {hasInputs && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          {answer.questions > 0 && <Text selectable accessibilityLiveRegion="polite" style={{ color: colors.foregroundMuted }}>
            {answer.answered}/{answer.questions} 선택됨
          </Text>}
          <Action label="보내기" primary colors={colors} disabled={actionDisabled || !answer.hasAnswer} onPress={() => { void send(); }} />
          <Action label="입력창에 담기" colors={colors} disabled={actionDisabled || !answer.hasAnswer || !composers.length} onPress={fill} />
        </View>}
        {answered ? hasInputs && <Text selectable accessibilityLiveRegion="polite" style={{ color: colors.statusSuccess }}>응답됨</Text> :
          activeDelivery ? <Text selectable accessibilityLiveRegion="polite" style={{ color: colors.foregroundMuted }}>
            {activeDelivery.message ?? (activeDelivery.status === "sending" ? "보내는 중" : "기록 반영을 확인하고 있습니다.")}
          </Text> : notice && <Text selectable accessibilityRole="alert" style={{ color: colors.statusDanger }}>{notice}</Text>}
      </View>
    );
  }
  return { Component, close() { history.close(); drafts.close(); } };
}
