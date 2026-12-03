import { useAgent, useComposers, usePaseo, useRpc, type PluginTimelineItemProps } from "@getpaseo/plugin/client";
import { Markdown, StreamedText } from "@getpaseo/plugin/client/ui";
import React, { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Pressable, Switch, Text, TextInput, View } from "react-native";
import type { z } from "zod";
import { choiceHint, type Component, type Json, type Surface } from "../shared/a2ui.ts";
import { repairDisplay, repairMetadata, repairState } from "../shared/repair-state.ts";
import { findBlock } from "../shared/timeline.ts";
import { formatBlockError } from "../shared/validate.ts";
import { asBoolean, display, evaluate } from "./functions.ts";
import { approvalValue, displayInputValue, inputErrors, isInput, otherValue, reconcileInputs, setApproval, setInput, setOtherText, setVerdict, toggleChoice, verdictValues, type Edits, type InputNode } from "./input-state.ts";
import { ApprovalCardView } from "./approval-card.tsx";
import { VerdictListView } from "./verdict-list.tsx";
import { ComparisonTableView } from "./comparison-table.tsx";
import { ResultStatusListView } from "./result-status-list.tsx";
import { MessageDigestView } from "./message-digest.tsx";
import { DiagramView } from "./diagram.tsx";
import { ChartView } from "./chart.tsx";
import { StatTilesView } from "./stat-tiles.tsx";
import { StepsView } from "./steps.tsx";
import { stepsSummary } from "./steps-state.ts";
import { cardHeaderTint, questionHeading, resultCardStatus } from "./card-header.ts";
import { SurfaceCard } from "./surface-card.tsx";
import { surfaceTree, type SurfaceNode } from "../shared/surface-tree.ts";
import { collectAnswers, buttonLabel, restoreAnswers } from "./answers.ts";
import { paginate } from "./pagination.ts";
import { composeAnswer, otherLabel, replyLayout, type ReplyLayout } from "../shared/answer.ts";
import { answerState, isReplyReadyStatus, lastHumanSequence, replyLock, replyMetadata, unresolvedReplies } from "../shared/answer-state.ts";
import { sendReply } from "../shared/rpc.ts";
import { actionDisabled, createInteraction, responsePending } from "./respond.ts";
import { observeHistory } from "./history.ts";
import { blockDisplay, blockRow, proseRow } from "./transform.ts";

type Props = PluginTimelineItemProps<z.infer<typeof blockRow>>;
type Colors = Props["theme"]["colors"];
const justify = { start: "flex-start", end: "flex-end", center: "center", spaceBetween: "space-between",
  spaceAround: "space-around", spaceEvenly: "space-evenly", stretch: "flex-start" } as const;
const past = { opacity: 0.5 };
const align = { start: "flex-start", end: "flex-end", center: "center", stretch: "stretch" } as const;

type InputView = {
  data: Json; colors: Colors; edits: Edits; locked: boolean; changed: () => void;
  errors: ReadonlyMap<string, string>; actionsDisabled: boolean; sendButton: (label: string) => void;
  questionNumbers: ReadonlyMap<string, number>; questionCount: number; past: boolean;
};

function Choices({ node, view }: { node: InputNode & { part: Extract<Component, { component: "ChoicePicker" }> }; view: InputView }) {
  const [filter, setFilter] = useState("");
  const { part, scope } = node;
  const { data, colors, edits, locked, changed } = view;
  const { value, answered } = displayInputValue(node, view);
  const selected = Array.isArray(value) ? value : [];
  const other = otherValue(edits, node);
  const chips = part.displayStyle === "chips";
  const label = display(part.label, data, scope);
  const number = view.questionNumbers.get(node.key);
  const visible = part.options.filter(option => display(option.label, data, scope).toLowerCase().includes(filter.toLowerCase()));
  return <SurfaceCard colors={colors} insideCard={node.insideCard} gap={10}
    tint={cardHeaderTint({ component: part.component, past: view.past })}
    heading={questionHeading(number, view.questionCount)} title={label}
    status={view.past ? "응답됨" : answered ? "✓ 선택됨" : "미선택"} successful={answered && !view.past}>
    {part.filterable && <TextInput accessibilityLabel={label + " 선택지 검색"}
      placeholder="선택지 검색" placeholderTextColor={colors.foregroundMuted}
      value={filter} onChangeText={setFilter}
      style={{ minHeight: 36, color: colors.foreground, borderColor: colors.border, borderWidth: 1, paddingHorizontal: 8 }} />}
    <View style={{ flexDirection: chips ? "row" : "column", flexWrap: chips ? "wrap" : "nowrap", gap: chips ? 6 : 0 }}>
      {[...visible, undefined].map((option, index) => {
        const optionLabel = option ? display(option.label, data, scope) : otherLabel;
        const checked = option ? selected.includes(option.value) : other !== undefined;
        const hint = option && choiceHint(part, option.value);
        const multiple = part.variant === "multipleSelection";
        const key = option ? part.options.indexOf(option) : "other";
        const onPress = () => { toggleChoice(node, data, edits, option?.value); changed(); };
        const badge = hint?.recommended && <Text style={{ color: chips && checked ? colors.accentForeground : colors.accent,
          fontSize: 11, fontWeight: "700", borderWidth: 1, borderColor: chips && checked ? colors.accentForeground : colors.accent,
          borderRadius: 9, paddingHorizontal: 6, overflow: "hidden" }}>추천</Text>;
        if (chips) return <Pressable key={key} accessibilityRole={multiple ? "checkbox" : "radio"}
          accessibilityLabel={option ? undefined : otherLabel} disabled={locked} onPress={onPress}
          accessibilityState={{ checked, disabled: locked }} aria-checked={checked}
          style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36, borderWidth: 1, borderRadius: 18,
            borderColor: checked ? colors.accent : colors.border, backgroundColor: checked ? colors.accent : colors.surface2,
            paddingHorizontal: 12, paddingVertical: 5 }}>
          <Text selectable style={{ color: checked ? colors.accentForeground : colors.foreground, flexShrink: 1 }}>{optionLabel}</Text>
          {badge}
        </Pressable>;
        return <Pressable key={key} accessibilityRole={multiple ? "checkbox" : "radio"}
          accessibilityLabel={option ? undefined : otherLabel} disabled={locked} onPress={onPress}
          accessibilityState={{ checked, disabled: locked }} aria-checked={checked}
          style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 40, paddingHorizontal: 10, paddingVertical: 8,
            borderTopWidth: index ? 1 : 0, borderTopColor: colors.border, borderLeftWidth: 3,
            borderLeftColor: checked ? colors.accent : "transparent" }}>
          {checked && <View pointerEvents="none" style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0,
            backgroundColor: colors.accent, opacity: 0.14 }} />}
          <View style={{ width: 16, height: 16, borderRadius: multiple ? 4 : 8, alignItems: "center", justifyContent: "center",
            borderWidth: 1.5, borderColor: checked ? colors.accent : colors.foregroundMuted,
            backgroundColor: multiple && checked ? colors.accent : undefined }}>
            {checked && (multiple
              ? <Text style={{ color: colors.accentForeground, fontSize: 11, lineHeight: 13, fontWeight: "700" }}>✓</Text>
              : <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent }} />)}
          </View>
          <View style={{ flexShrink: 1, gap: 3 }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
              <Text selectable style={{ color: colors.foreground, fontWeight: checked ? "600" : "400", flexShrink: 1 }}>{optionLabel}</Text>
              {badge}
            </View>
            {hint?.description && <Text selectable style={{ color: colors.foregroundMuted, fontSize: 12 }}>
              {hint.description}</Text>}
          </View>
        </Pressable>;
      })}
    </View>
    {other !== undefined && <TextInput accessibilityLabel={`${label} 기타 답변`} placeholder="기타 답변"
      placeholderTextColor={colors.foregroundMuted} multiline={false} editable={!locked} value={other}
      onChangeText={text => { setOtherText(edits, node, text); changed(); }}
      style={{ minHeight: 36, color: colors.foreground, borderColor: colors.border, borderWidth: 1,
        borderRadius: 8, paddingHorizontal: 8 }} />}
    <InputError message={view.errors.get(node.key)} colors={colors} />
  </SurfaceCard>;
}

function InputError({ message, colors }: { message?: string; colors: Colors }) {
  return message ? <Text accessibilityRole="alert" style={{ color: colors.statusDanger }}>{message}</Text> : null;
}

function Action({ label, colors, disabled, onPress }: {
  label: string; colors: Colors; disabled: boolean; onPress: () => void;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 8,
      backgroundColor: colors.surface2, opacity: disabled ? 0.5 : 1 }}>
    <Text style={{ color: colors.foreground }}>{label}</Text>
  </Pressable>;
}

function SurfaceView({ surface, surfaceId, questionVersions, colors, interaction, readiness, lastHumanSeq, epoch, answerText, onAnswer }: {
  surface: Surface; surfaceId: string; questionVersions: ReadonlyMap<string, string>; colors: Colors; interaction: ReturnType<typeof createInteraction>;
  readiness: Parameters<typeof actionDisabled>[0]; lastHumanSeq: number; epoch: string; answerText?: string;
  onAnswer: (kind: "send" | "draft", text: string, display?: ReplyLayout) => void;
}) {
  const { edits } = interaction;
  const response = useSyncExternalStore(interaction.subscribe, interaction.snapshot);
  const disabled = actionDisabled(readiness, response, lastHumanSeq, epoch);
  const root = useMemo(() => surfaceTree(surface, questionVersions), [surface, questionVersions]);
  const pagination = useMemo(() => root && paginate(root), [root]);
  const [page, setPage] = useState(0);
  const [checked, setChecked] = useState(false);
  const [, redraw] = useState(0);
  const { data } = surface;
  useEffect(() => {
    if (root) reconcileInputs(root, edits);
  }, [root, edits]);
  if (!root || !pagination) return null;
  const { pages, pageByKey, questionNumbers, questionCount } = pagination;
  const current = Math.min(page, pages.length - 1);
  const answer = collectAnswers(root, data, edits);
  const errors = checked ? inputErrors(root, data, edits) : new Map<string, string>();
  function act(kind: "send" | "draft", button?: string) {
    if (!root || actionDisabled(readiness, interaction.snapshot(), lastHumanSeq, epoch)) return;
    const latest = collectAnswers(root, data, edits);
    if (!button && !latest.hasAnswer) return;
    const failures = inputErrors(root, data, edits);
    setChecked(true);
    if (failures.size) {
      const first = failures.keys().next().value!;
      setPage(pageByKey.get(first) ?? 0);
      return;
    }
    const text = composeAnswer(latest.rows, button, surfaceId);
    onAnswer(kind, text, kind === "send" ? replyLayout(latest.rows, button, text) : undefined);
  }
  const waiting = responsePending(response, lastHumanSeq, epoch);
  const locked = readiness.answered || readiness.pending || waiting;
  const responseMessage = response.kind === "waiting" && !waiting ? undefined : response.message;
  const visibleEdits = readiness.answered && answerText !== undefined ? restoreAnswers(root, data, edits, answerText, surfaceId) : edits;
  const view = { data, colors, edits: visibleEdits, locked, changed: () => redraw(count => count + 1), errors,
    actionsDisabled: disabled, sendButton: (label: string) => act("send", label), questionNumbers, questionCount,
    past: readiness.answered };
  return <View style={{ gap: 10 }}>
    <Tree node={readiness.answered ? root : pages[current]} view={view} />
    {answer.rows.length > 0 && readiness.answered && <Text style={{ color: colors.foregroundMuted }}>응답됨</Text>}
    {answer.rows.length > 0 && !readiness.answered && <View style={{ gap: 6 }}>
      <Text style={{ color: colors.foregroundMuted }}>{answer.selected}/{answer.total} 선택됨</Text>
      {pages.length > 1 && <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Action label="이전" colors={colors} disabled={current === 0} onPress={() => setPage(current - 1)} />
        <Text style={{ color: colors.foreground }}>{current + 1}/{pages.length} 페이지</Text>
        <Action label="다음" colors={colors} disabled={current + 1 === pages.length} onPress={() => setPage(current + 1)} />
      </View>}
      {errors.size > 0 && <InputError message="표시된 입력값을 확인해 주세요." colors={colors} />}
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8 }}>
        <Action label="보내기" colors={colors} disabled={disabled || !answer.hasAnswer} onPress={() => act("send")} />
        <Action label="입력창에 담기" colors={colors} disabled={disabled || !answer.hasAnswer} onPress={() => act("draft")} />
      </View>
    </View>}
    {root.part.component !== "MessageDigest" && !readiness.answered && (responseMessage || locked) &&
      <Text accessibilityLiveRegion="polite" style={{ color: colors.foregroundMuted }}>
        {responseMessage ?? "응답 확인 중"}
      </Text>}
  </View>;
}

function Tree({ node, view, foreground }: { node: SurfaceNode; view: InputView; foreground?: string }) {
  const { part, scope, children, insideCard } = node;
  const { data, colors } = view;
  const cardTitle = (value: Json | undefined, fallback: string) => {
    const title = display(value, data, scope);
    return title.trim() ? title : fallback;
  };
  const child = (node: SurfaceNode | undefined, color = foreground) =>
    node && <Tree node={node} view={view} foreground={color} />;
  const attrs = part["@accessibility"];
  const accessibility = attrs ? {
    accessibilityLabel: display(attrs.label, data, scope) || undefined,
    accessibilityHint: display(attrs.description, data, scope) || undefined,
    accessibilityElementsHidden: asBoolean(evaluate(attrs.hidden, data, scope)),
    accessibilityLiveRegion: attrs.live === "off" ? "none" as const : attrs.live,
  } : undefined;
  switch (part.component) {
    case "Column":
    case "Row": {
      const row = part.component === "Row";
      return <View {...accessibility} style={{ flexDirection: row ? "row" : "column", gap: 10, minWidth: 0,
        justifyContent: justify[part.justify ?? "start"], alignItems: align[part.align ?? "stretch"] }}>
        {children.map(entry => {
          const weight = entry.part.weight;
          return <View key={entry.key} style={{ minWidth: 0, flexShrink: 1,
            flexGrow: weight ?? (part.justify === "stretch" ? 1 : undefined),
            flexBasis: row && weight !== undefined ? 0 : undefined }}>{child(entry)}</View>;
        })}
      </View>;
    }
    case "Card":
      return <View {...accessibility} style={{ padding: 12, borderWidth: 1, borderColor: colors.border,
        borderRadius: 12, backgroundColor: colors.surface1 }}>{child(children[0])}</View>;
    case "Text":
      return <Text {...accessibility} selectable style={{
        color: foreground ?? (part.variant === "caption" ? colors.foregroundMuted : colors.foreground),
        fontSize: part.variant === "caption" ? 12 : 14, flexShrink: 1,
      }}>{display(part.text, data, scope)}</Text>;
    case "Divider":
      return <View {...accessibility} style={part.axis === "vertical" ? {
        width: 1, minHeight: 16, alignSelf: "stretch", backgroundColor: colors.border,
      } : { height: 1, alignSelf: "stretch", backgroundColor: colors.border }} />;
    case "Button": {
      const primary = part.variant === "primary";
      const borderless = part.variant === "borderless";
      const label = buttonLabel(node, data);
      const disabled = view.actionsDisabled || !label;
      return <View><Pressable {...accessibility} accessibilityRole="button" accessibilityLabel={label || undefined}
        disabled={disabled} accessibilityState={{ disabled }} onPress={() => view.sendButton(label)}
        style={{ minHeight: 36, justifyContent: "center", paddingHorizontal: 10, borderRadius: 8, opacity: disabled ? 0.5 : 1,
          borderWidth: borderless ? 0 : 1, borderColor: primary ? colors.accent : colors.border,
          backgroundColor: borderless ? undefined : primary ? colors.accent : colors.surface2 }}>
        {child(children[0], primary ? colors.accentForeground : colors.foreground)}
      </Pressable><InputError message={view.errors.get(node.key)} colors={colors} /></View>;
    }
    case "ApprovalCard":
      return <View {...accessibility} style={view.past ? past : undefined}><ApprovalCardView {...{ part, data, scope, colors, insideCard }} locked={view.locked} past={view.past}
        number={view.questionNumbers.get(node.key)} total={view.questionCount}
        selected={approvalValue(view.edits, node)?.id}
        onSelect={option => { setApproval(view.edits, node, option); view.changed(); }} /></View>;
    case "VerdictList": {
      const values = verdictValues(view.edits, node);
      return <View {...accessibility} style={view.past ? past : undefined}><VerdictListView {...{ part, data, scope, colors, insideCard }} locked={view.locked} past={view.past}
        number={view.questionNumbers.get(node.key)} total={view.questionCount}
        selected={item => values.get(item)?.id}
        onSelect={(item, option) => { setVerdict(view.edits, node, item, option); view.changed(); }} /></View>;
    }
    case "ComparisonTable":
      return <View {...accessibility} style={{ minWidth: 0 }}><ComparisonTableView {...{ part, data, scope, colors }} /></View>;
    case "ResultStatusList":
      return <View {...accessibility}>
        <SurfaceCard {...{ colors, insideCard }} {...resultCardStatus(part.items)} title={cardTitle(part.title, "결과")}>
          <ResultStatusListView {...{ part, data, scope, colors }} />
        </SurfaceCard>
      </View>;
    case "MessageDigest":
      return <View {...accessibility}>
        <MessageDigestView {...{ part, data, scope, colors, insideCard }} title={cardTitle(part.title, "받은 메시지")} />
      </View>;
    case "Diagram":
      return <View {...accessibility} style={{ minWidth: 0 }}>
        <SurfaceCard {...{ colors, insideCard }} tint={cardHeaderTint({ component: part.component })} title={cardTitle(part.title, "다이어그램")}>
          <DiagramView source={display(part.source, data, scope)} colors={colors} />
        </SurfaceCard>
      </View>;
    case "Chart":
      return <View {...accessibility} style={{ minWidth: 0 }}>
        <SurfaceCard {...{ colors, insideCard }} tint={cardHeaderTint({ component: part.component })} title={cardTitle(part.title, "차트")}
          status={part.unit === undefined ? undefined : "단위: " + display(part.unit, data, scope)}>
          <ChartView {...{ part, data, scope, colors }} />
        </SurfaceCard>
      </View>;
    case "StatTiles":
      return <View {...accessibility} style={{ minWidth: 0 }}>
        <SurfaceCard {...{ colors, insideCard }} tint={cardHeaderTint({ component: part.component })} title={cardTitle(part.title, "요약")}>
          <StatTilesView {...{ part, data, scope, colors }} />
        </SurfaceCard>
      </View>;
    case "Steps":
      return <View {...accessibility} style={{ minWidth: 0 }}>
        <SurfaceCard {...{ colors, insideCard }} tint={cardHeaderTint({ component: part.component })} title={cardTitle(part.title, "진행")}
          status={stepsSummary(part.items)}>
          <StepsView {...{ part, data, scope, colors }} />
        </SurfaceCard>
      </View>;
    case "ChoicePicker":
      return <View {...accessibility} style={view.past ? past : undefined}><Choices node={{ ...node, part }} view={view} /></View>;
    case "CheckBox": {
      const label = display(part.label, data, scope);
      if (!isInput(node)) return null;
      const { value, answered } = displayInputValue(node, view);
      const number = view.questionNumbers.get(node.key);
      return <View {...accessibility} style={view.past ? past : undefined}>
        <SurfaceCard {...{ colors, insideCard }} gap={4} tint={cardHeaderTint({ component: part.component, past: view.past })}
          heading={questionHeading(number, view.questionCount, "확인란")}
          status={view.past ? "응답됨" : answered ? "✓ 선택됨" : "미선택"} successful={answered && !view.past}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text selectable style={{ color: colors.foreground, flexShrink: 1 }}>{label}</Text>
            <Switch accessibilityLabel={label} disabled={view.locked} value={value === true}
              onValueChange={value => { setInput(view.edits, node, value); view.changed(); }}
              trackColor={{ false: colors.border, true: colors.accent }} />
          </View>
          <InputError message={view.errors.get(node.key)} colors={colors} />
        </SurfaceCard>
      </View>;
    }
  }
}

export function Prose({ item }: PluginTimelineItemProps<z.infer<typeof proseRow>>) {
  const { text, phase } = item.data;
  return phase === "streaming" ? <StreamedText text={text} phase={phase} /> : <Markdown>{text}</Markdown>;
}

const emptySubscribe = () => () => {};
const emptySnapshot = () => undefined;

export function makeRenderer() {
  const stores = new Map<string, ReturnType<typeof observeHistory>>();
  const interactions = new Map<string, ReturnType<typeof createInteraction>>();
  function Block({ agentId, host, item, timestamp, theme }: Props) {
    const paseo = usePaseo();
    const metadata = useAgent(agentId, agent => agent.metadata[repairMetadata]);
    const answerMetadata = useAgent(agentId, agent => agent.metadata[replyMetadata]);
    const agentStatus = useAgent(agentId, agent => agent.status);
    const isRunning = agentStatus === "running";
    const composers = useComposers({ agentId });
    const reply = useRpc(sendReply);
    const finalized = useMemo(() => repairState(metadata), [metadata]);
    const [expanded, setExpanded] = useState(false);
    const key = JSON.stringify([host.id, agentId]);
    const [active, setActive] = useState<{ key: string; store: ReturnType<typeof observeHistory> }>();
    useEffect(() => {
      let store = stores.get(key);
      if (!store) {
        store = observeHistory(paseo.agents.ref(agentId).timeline);
        stores.set(key, store);
      }
      const release = store.subscribe(() => {});
      setActive({ key, store });
      return () => {
        release();
        if (store.size() === 0) {
          store.close();
          if (stores.get(key) === store) stores.delete(key);
        }
      };
    }, [key, paseo, agentId]);
    const store = active?.key === key ? active.store : undefined;
    const snapshot = useSyncExternalStore(store?.subscribe ?? emptySubscribe, store?.snapshot ?? emptySnapshot);
    const row = item.data;
    const colors = theme.colors;
    const status = (text: string) => <Text selectable style={{ color: colors.foregroundMuted }}>{text}</Text>;
    if (!row.closed && row.phase === "streaming") return status("UI 작성 중");
    if (!snapshot || snapshot instanceof Error) return status("UI 확인 중");
    const record = findBlock(snapshot, row, timestamp);
    if (!record) return status("UI 확인 중");
    // A live answer first mounted from a page can arrive with the complete projection.
    const turn = record.answer.entry.turnId;
    if (!row.closed && isRunning && turn && turn === snapshot.users.at(-1)?.turnId &&
        record.answer === snapshot.answers.at(-1)) return status("UI 작성 중");
    const result = blockDisplay(snapshot, record.block.key, record.block.result);
    if (result.kind === "hidden") return null;
    if (result.kind === "surface" && record.block.result.kind === "create") {
      const surfaceId = record.block.result.id;
      const originKey = record.block.key;
      const version = answerState(snapshot, surfaceId, originKey);
      const questionVersions = snapshot.questionVersions.get(surfaceId);
      if (!version || !questionVersions) return status("UI 확인 중");
      const identity = JSON.stringify([host.id, agentId, originKey]);
      let interaction = interactions.get(identity);
      if (!interaction) interactions.set(identity, interaction = createInteraction());
      const state = interaction;
      const lock = replyLock(unresolvedReplies(snapshot, snapshot.epoch, answerMetadata), snapshot.epoch, surfaceId);
      const readiness = { available: !!agentStatus,
        busy: !isReplyReadyStatus(agentStatus), answered: version.answered && lock !== "surface", pending: !!lock };
      const lastHumanSeq = lastHumanSequence(snapshot);
      return <SurfaceView key={identity} surface={result.surface} surfaceId={surfaceId} questionVersions={questionVersions} colors={colors} interaction={state}
        readiness={readiness} lastHumanSeq={lastHumanSeq} epoch={snapshot.epoch} answerText={version.answerText} onAnswer={(kind, text, display) => {
          if (kind === "draft") void state.draft(composers, text);
          else void state.send(reply, { agentId, surfaceId, originKey, version: version.version, text, display }, snapshot.lastSeq, snapshot.epoch)
            .then(() => store?.refresh());
        }} />;
    }
    const decision = repairDisplay(snapshot, record.answer, record.block, finalized);
    if (decision === "repaired") return status("수리됨");
    if (decision !== "failed" || record.block.result.kind !== "error") return status("UI 확인 중");
    return <View style={{ gap: 6, borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 10 }}>
      <Text accessibilityRole="alert" selectable style={{ color: colors.statusDanger }}>UI를 표시하지 못했다</Text>
      {record.block.result.errors.map((error, index) =>
        <Text key={index} selectable style={{ color: colors.foreground }}>{formatBlockError(error)}</Text>)}
      <Pressable onPress={() => setExpanded(value => !value)} accessibilityRole="button"
        accessibilityState={{ expanded }}>
        <Text style={{ color: colors.foreground }}>{expanded ? "원문 접기" : "원문 펼치기"}</Text>
      </Pressable>
      {expanded && <Text selectable style={{ color: colors.foregroundMuted }}>{row.raw}</Text>}
    </View>;
  }
  return {
    Block,
    close() {
      for (const store of stores.values()) store.close();
      stores.clear();
      interactions.clear();
    },
  };
}
