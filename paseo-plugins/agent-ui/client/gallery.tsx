import type { PluginScreenProps } from "@getpaseo/plugin/client";
import React, { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { galleryParts, instructionExamples } from "../shared/examples.ts";
import { partProperties, type PartProperty } from "../shared/part-properties.ts";
import { CardBox, GalleryButton, mockupColors, Section, space } from "./gallery-ui.tsx";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Playground } from "./playground.tsx";
import { SpikeAgentPrompt } from "./spike-agent-prompt.tsx";
import { TemplateList, TemplateSaveForm, TemplateSaveToggle, useTemplateDraft } from "./template-management.tsx";
import { ExpressPreview, type PreviewColors } from "./preview.tsx";

export const galleryScreenId = "agent-ui-gallery";

const combinations = instructionExamples.map(({ title, description, body }) => ({ name: title, description, body }));
const groups = [
  { title: "조합 예시", items: combinations },
  { title: "기본 부품", items: galleryParts.slice(0, 8) },
  { title: "전용 부품", items: galleryParts.slice(8) },
];

const tabs = [
  { id: "parts", label: "예시와 부품", icon: "LayoutGrid" },
  { id: "playground", label: "Playground", icon: "Code" },
  { id: "templates", label: "내 템플릿", icon: "Bookmark" },
] as const;
type Tab = typeof tabs[number]["id"];
type Item = typeof combinations[number];
type Group = typeof groups[number];
const groupOf = (item: Item) => groups.find(group => group.items.includes(item)) ?? groups[0];

/** 이 너비보다 좁으면 예시·부품 목록과 Playground 입력·미리보기를 위아래로 쌓는다. */
const wideMinWidth = 760;

export function GalleryScreen({ host, theme }: PluginScreenProps) {
  return <Gallery key={host.id} colors={theme.colors} />;
}

function Gallery({ colors }: { colors: PreviewColors }) {
  const [tab, setTab] = useState<Tab>("parts");
  const [selected, setSelected] = useState<Item>(combinations[0]);
  const [body, setBody] = useState("");
  const [width, setWidth] = useState<number>();
  const [agentBusy, setAgentBusy] = useState(false);
  const agentBusyRef = useRef(false);
  function changeAgentBusy(busy: boolean) {
    agentBusyRef.current = busy;
    setAgentBusy(busy);
  }
  // Only the agent's own result can replace the body while its request is pending.
  function changeBody(source: string) {
    if (agentBusyRef.current) return false;
    setBody(source);
    return true;
  }
  const templates = useTemplateDraft(body, changeBody);
  const wide = width === undefined || width >= wideMinWidth;
  function openInPlayground(source: string) {
    if (changeBody(source)) setTab("playground");
  }
  return <View style={{ flex: 1, backgroundColor: colors.surface0 }}
    onLayout={event => setWidth(event.nativeEvent.layout.width)}>
    <View accessibilityRole="tablist" style={{ flexDirection: "row", alignItems: "stretch", gap: wide ? 4 : 0, height: 52,
      paddingHorizontal: wide ? space.page : 4, borderBottomWidth: 1, borderColor: colors.border,
      backgroundColor: colors.surface1 }}>
      {tabs.map(item => {
        const active = item.id === tab;
        return <Pressable key={item.id} accessibilityRole="tab" accessibilityState={{ selected: active }}
          onPress={() => setTab(item.id)}
          style={{ justifyContent: "center", paddingHorizontal: wide ? 18 : 4, flex: wide ? undefined : 1, minWidth: 0, marginBottom: -1, borderTopLeftRadius: 8, borderTopRightRadius: 8,
            borderBottomWidth: 3, borderColor: active ? colors.accent : "transparent",
            backgroundColor: active ? mockupColors.tabSelectedBackground : "transparent" }}>
          <TabLabel colors={colors} icon={item.icon} active={active} narrow={!wide}>{item.label}</TabLabel>
        </Pressable>;
      })}
    </View>
    <View style={{ flex: 1, display: tab === "parts" ? "flex" : "none" }}>
      <PartsTab {...{ colors, wide, selected }} bodyLocked={agentBusy} onSelect={setSelected} onOpen={openInPlayground} />
    </View>
    <View style={{ flex: 1, display: tab === "playground" ? "flex" : "none" }}>
      <Playground body={body} onChangeBody={changeBody} colors={colors} wide={wide} locked={agentBusy}
        agentPrompt={<SpikeAgentPrompt colors={colors} onChangeBody={setBody} onBusyChange={changeAgentBusy} />}
        previewAside={<TemplateSaveToggle templates={templates} colors={colors} />}>
        <TemplateSaveForm templates={templates} colors={colors} />
      </Playground>
    </View>
    <View style={{ flex: 1, display: tab === "templates" ? "flex" : "none" }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: wide ? space.page : space.pageNarrow, maxWidth: 760, width: "100%" }}>
        <TemplateList templates={templates} colors={colors} bodyLocked={agentBusy} onLoad={() => setTab("playground")} />
      </ScrollView>
    </View>
  </View>;
}

function TabLabel({ colors, icon, active, narrow, children }: {
  colors: PreviewColors; icon: string; active: boolean; narrow: boolean; children: string;
}) {
  const color = active ? colors.foreground : colors.foregroundMuted;
  return <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: narrow ? 6 : 8 }}>
    <Icon name={icon} size={narrow ? 15 : 17} color={color} />
    <Text numberOfLines={1} style={{ flexShrink: 1, color, fontSize: narrow ? 14 : 15, fontWeight: active ? "700" : "600" }}>{children}</Text>
  </View>;
}

function PartsTab({ colors, wide, selected, onSelect, onOpen, bodyLocked }: {
  colors: PreviewColors; wide: boolean; selected: Item; bodyLocked: boolean;
  onSelect: (item: Item) => void; onOpen: (source: string) => void;
}) {
  const properties = partProperties(selected.name);
  const [shownGroup, setShownGroup] = useState<Group>();
  const group = groupOf(selected);
  const narrowGroup = shownGroup ?? group;
  // The wide list shows every group; on return to the strip, follow its current selection.
  useEffect(() => { if (wide) setShownGroup(undefined); }, [wide]);
  function selectItem(item: Item) {
    setShownGroup(groupOf(item));
    onSelect(item);
  }
  const detail = <View>
    <View testID="agent-ui-detail-head" style={{ gap: 6, paddingBottom: 20, marginBottom: 28, borderBottomWidth: 1,
      borderColor: mockupColors.strongBorder }}>
      <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: 32, fontWeight: "800", lineHeight: 40 }}>
        {selected.name}</Text>
      <Text style={{ color: colors.foregroundMuted, fontSize: 14, lineHeight: 20 }}>{selected.description}</Text>
    </View>
    <View style={{ gap: space.between }}>
      <ExampleView key={selected.name} body={selected.body} {...{ colors, onOpen, bodyLocked }} />
      {properties && <PropertyTable properties={properties} colors={colors} wide={wide} />}
    </View>
  </View>;
  return <View style={{ flex: 1, flexDirection: wide ? "row" : "column" }}>
    {wide
      ? <ScrollView testID="agent-ui-part-list" style={{ width: 216, flexGrow: 0, borderRightWidth: 1, borderColor: colors.border,
        backgroundColor: colors.surface1 }} contentContainerStyle={{ paddingVertical: 12 }}>
        {groups.map((item, index) => <View key={item.title} style={{ gap: 2, paddingVertical: 10, paddingHorizontal: 8,
          borderTopWidth: index === 0 ? 0 : 1, borderColor: colors.border }}>
          <GroupTitle colors={colors} group={item} />
          {item.items.map(entry => <ItemRow key={entry.name} colors={colors} onSelect={selectItem} item={entry} active={entry === selected} />)}
        </View>)}
      </ScrollView>
      : <View testID="agent-ui-part-list" style={{ gap: 10, paddingVertical: 12, borderBottomWidth: 1, borderColor: colors.border,
        backgroundColor: colors.surface1 }}>
        <View accessibilityRole="tablist" style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingHorizontal: space.pageNarrow }}>
          {groups.map(item => {
            const active = item === narrowGroup;
            return <Pressable key={item.title} accessibilityRole="tab" accessibilityState={{ selected: active }}
              onPress={() => setShownGroup(item)}
              style={{ paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1,
                borderColor: active ? colors.foreground : colors.border, backgroundColor: active ? colors.foreground : "transparent" }}>
              <Text style={{ color: active ? colors.surface0 : colors.foreground, fontSize: 13, fontWeight: "600" }}>
                {item.title}</Text>
            </Pressable>;
          })}
        </View>
        <ScrollView horizontal contentContainerStyle={{ flexDirection: "row", alignItems: "center", gap: 6,
          paddingHorizontal: space.pageNarrow }}>
          {narrowGroup.items.map(entry => <ItemChip key={entry.name} colors={colors} onSelect={selectItem} item={entry} active={entry === selected} />)}
        </ScrollView>
      </View>}
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: wide ? space.page : space.pageNarrow, maxWidth: 920, width: "100%" }}>
      {detail}
    </ScrollView>
  </View>;
}

function GroupTitle({ colors, group }: { colors: PreviewColors; group: Group }) {
  return <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "700", paddingHorizontal: 10, paddingBottom: 6 }}>
    {group.title}</Text>;
}

function ItemRow({ colors, item, active, onSelect }: {
  colors: PreviewColors; item: Item; active: boolean; onSelect: (item: Item) => void;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={() => onSelect(item)}
    style={({ pressed }) => ({ paddingVertical: 7, paddingLeft: 7, paddingRight: 10, borderRadius: 6,
      borderLeftWidth: 3, borderLeftColor: active ? colors.accent : "transparent",
      backgroundColor: active ? colors.surface2 : pressed ? colors.surface0 : "transparent" })}>
    <Text style={{ color: active ? colors.foreground : colors.foregroundMuted, fontSize: 14, fontWeight: active ? "700" : "500" }}>
      {item.name}</Text>
  </Pressable>;
}

function ItemChip({ colors, item, active, onSelect }: {
  colors: PreviewColors; item: Item; active: boolean; onSelect: (item: Item) => void;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={() => onSelect(item)}
    style={{ paddingVertical: 6, paddingHorizontal: 10, borderRadius: 6, borderWidth: 1,
      borderColor: active ? colors.accent : colors.border, backgroundColor: active ? colors.surface2 : colors.surface0 }}>
    <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: active ? "700" : "400" }}>{item.name}</Text>
  </Pressable>;
}

/** 중첩 깊이: items[].label은 1, series[].points[].x는 2. 이름 칸을 그만큼 들여 쓴다. */
const depthOf = (name: string) => (name.match(/\./g) ?? []).length;

function PropertyTable({ properties, colors, wide }: { properties: PartProperty[]; colors: PreviewColors; wide: boolean }) {
  const cell = { paddingVertical: 8, paddingHorizontal: 10 };
  const head = { color: colors.foregroundMuted, fontSize: 12, fontWeight: "700" as const };
  // 좁은 화면에서는 값 칸을 다음 줄 전체 너비로 내린다. 셀 순서는 그대로다.
  const nameCell = wide ? { width: 196 } : { flexGrow: 1, flexShrink: 1 };
  const valueCell = wide ? { flex: 1 } : { width: "100%" as const, paddingTop: 0 };
  return <Section colors={colors} title="속성"
    aside={<Text style={{ color: colors.foregroundMuted, fontSize: 13 }}>공통: weight (선택)</Text>}>
    <CardBox colors={colors} style={{ overflow: "hidden" }}>
      <View style={{ flexDirection: "row", flexWrap: wide ? "nowrap" : "wrap", backgroundColor: colors.surface2 }}>
        <Text style={{ ...cell, ...head, ...nameCell }}>속성 이름</Text>
        <Text style={{ ...cell, ...head, width: 60 }}>필수</Text>
        {wide && <Text style={{ ...cell, ...head, flex: 1 }}>값</Text>}
      </View>
      {properties.map(property => <View key={property.name} testID="agent-ui-property-row"
        style={{ flexDirection: "row", flexWrap: wide ? "nowrap" : "wrap", borderTopWidth: 1, borderColor: colors.border }}>
        <Text selectable style={{ ...cell, ...nameCell, paddingLeft: 10 + depthOf(property.name) * 14,
          color: depthOf(property.name) ? colors.foregroundMuted : colors.foreground, fontFamily: "monospace", fontSize: 13 }}>
          {property.name}</Text>
        <Text style={{ ...cell, width: 60, color: property.required ? colors.statusDanger : colors.foregroundMuted,
          fontSize: 12, fontWeight: "700" }}>{property.required ? "필수" : "선택"}</Text>
        <Text selectable style={{ ...cell, ...valueCell, color: colors.foreground, fontSize: 13, lineHeight: 19 }}>
          {property.value}</Text>
      </View>)}
    </CardBox>
  </Section>;
}

function ExampleView({ colors, body, onOpen, bodyLocked }: {
  colors: PreviewColors; body: string; onOpen: (source: string) => void; bodyLocked: boolean;
}) {
  const [sourceOpen, setSourceOpen] = useState(false);
  return <>
    <Section colors={colors} title="미리보기">
      <ExpressPreview body={body} colors={colors} />
    </Section>
    <Section colors={colors} title="Express 원문">
      <CardBox colors={colors} testID="agent-ui-source-card">
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, paddingVertical: 12,
          paddingLeft: 18, paddingRight: 12 }}>
          {sourceOpen
            ? <View style={{ flex: 1 }} />
            : <Text testID="agent-ui-source-head" numberOfLines={1} style={{ flex: 1, minWidth: 120, color: colors.foregroundMuted,
              fontFamily: "monospace", fontSize: 13 }}>{body.trim().replace(/\s*\n\s*/g, "  ")}</Text>}
          <GalleryButton colors={colors} icon={sourceOpen ? "ChevronDown" : "ChevronRight"} expanded={sourceOpen}
            label={sourceOpen ? "원문 접기" : "원문 보기"} onPress={() => setSourceOpen(open => !open)} />
          <GalleryButton colors={colors} variant="primary" icon="ArrowRight" label="Playground에서 열기"
            disabled={bodyLocked} onPress={() => onOpen(body)} />
        </View>
        {sourceOpen && <Text selectable style={{ color: colors.foreground, fontFamily: "monospace", fontSize: 13, lineHeight: 20,
          padding: 18, borderTopWidth: 1, borderColor: colors.border }}>{body}</Text>}
      </CardBox>
    </Section>
  </>;
}
