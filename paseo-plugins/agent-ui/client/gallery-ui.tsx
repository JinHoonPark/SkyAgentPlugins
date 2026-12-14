import { Icon } from "@getpaseo/plugin/client/ui";
import React, { useState, type ReactNode } from "react";
import { Pressable, Text, View, type ViewStyle } from "react-native";
import type { PreviewColors } from "./preview.tsx";

/*
 * 갤러리 세 탭이 같이 쓰는 모양 규칙.
 * - 탭 바탕은 surface0. 섹션 이름은 카드 바깥 바로 위에 20/700 강조색으로 두고(이름→내용 10, 섹션 사이 36),
 *   내용은 입력·미리보기 무대·원문 카드 같은 상자 하나만 둔다(상자 안 상자 없음). 카드는 CardBox(surface1·1px 테두리·모서리 12).
 * - 제목 아래 설명 문장은 두지 않는다. 라벨·placeholder·버튼 켜짐/꺼짐으로 이해되게 한다.
 * - 입력 라벨 14/600. 글자 수는 한도의 80%를 넘었을 때만 오른쪽에 표시한다.
 * - 버튼은 주(accent 채움, 섹션마다 하나)·보조(surface2)·위험(statusDanger 테두리)·위험 확정(statusDanger 채움).
 * - 상태 문장은 실제 오류·경고·결과가 생겼을 때만 아이콘과 한 줄로 해당 작업 바로 아래에 둔다.
 */

export const space = { page: 24, pageNarrow: 16, between: 36 } as const;

/** 테마에 대응값이 없는 시안 고유색: 섹션·탭 강조 글자색, 제목 아래 구분선, 고른 탭 바탕. */
export const mockupColors = { sectionTitle: "#8fb4ff", strongBorder: "#3a3d4b", tabSelectedBackground: "rgba(59, 111, 207, 0.16)" } as const;

/** 섹션 이름 줄 아래에 놓는 카드 한 겹. */
export function CardBox({ colors, children, style, testID }: {
  colors: PreviewColors; children?: ReactNode; style?: ViewStyle; testID?: string;
}) {
  return <View testID={testID} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12,
    backgroundColor: colors.surface1, ...style }}>{children}</View>;
}

export function Section({ colors, title, aside, children, grow, testID }: {
  colors: PreviewColors; title: string; aside?: ReactNode; children?: ReactNode; grow?: boolean; testID?: string;
}) {
  return <View testID={testID} style={{ flex: grow ? 1 : undefined, alignSelf: "stretch", gap: 10 }}>
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12, minHeight: 28 }}>
      <Text accessibilityRole="header" style={{ flex: 1, minWidth: 160, color: mockupColors.sectionTitle, fontSize: 20,
        fontWeight: "700", lineHeight: 28 }}>{title}</Text>
      {aside}
    </View>
    {children}
  </View>;
}

/** 글자 수는 한도의 이 비율 이상일 때만 보인다. */
export const countVisibleRatio = 0.8;

export function CharCount({ colors, length, max }: { colors: PreviewColors; length: number; max: number }) {
  if (length < max * countVisibleRatio) return null;
  return <Text style={{ marginLeft: "auto", fontSize: 12, color: length > max ? colors.statusDanger : colors.foregroundMuted }}>
    {length + "/" + max}</Text>;
}

export function FieldLabel({ colors, label, count }: {
  colors: PreviewColors; label: string; count?: { value: string; max: number };
}) {
  return <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
    <Text style={{ color: colors.foreground, fontSize: 14, fontWeight: "600" }}>{label}</Text>
    {count && <CharCount colors={colors} length={[...count.value.trim()].length} max={count.max} />}
  </View>;
}

export const inputStyle = (colors: PreviewColors, locked = false) => ({
  paddingVertical: 10, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.foregroundMuted, borderRadius: 8,
  backgroundColor: locked ? colors.surface2 : colors.surface0, color: colors.foreground, fontSize: 14, lineHeight: 20,
}) as const;

export type ButtonVariant = "primary" | "secondary" | "danger" | "dangerSolid";

export function GalleryButton({ colors, label, onPress, variant = "secondary", disabled = false, icon,
  accessibilityLabel, expanded }: {
  colors: PreviewColors; label: string; onPress: () => void; variant?: ButtonVariant; disabled?: boolean;
  icon?: string; accessibilityLabel?: string; expanded?: boolean;
}) {
  const [hovered, setHovered] = useState(false);
  const look = disabled ? { background: colors.surface2, border: colors.border, text: colors.foregroundMuted } : {
    primary: { background: colors.accent, border: colors.accent, text: colors.accentForeground },
    secondary: { background: hovered ? colors.surface0 : colors.surface2, border: hovered ? colors.foregroundMuted : colors.border,
      text: colors.foreground },
    danger: { background: hovered ? colors.surface2 : "transparent", border: colors.statusDanger, text: colors.statusDanger },
    dangerSolid: { background: colors.statusDanger, border: colors.statusDanger, text: colors.surface0 },
  }[variant];
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel}
    accessibilityState={{ disabled, ...expanded === undefined ? {} : { expanded } }}
    disabled={disabled} onPress={onPress} onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
    style={({ pressed }) => ({ minHeight: 36, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
      paddingVertical: 8, paddingHorizontal: 14, borderRadius: 8, borderWidth: 1, borderColor: look.border,
      backgroundColor: look.background, opacity: pressed ? 0.8 : hovered && !disabled && variant !== "secondary" ? 0.9 : 1 })}>
    {icon && <Icon name={icon} size={15} color={look.text} />}
    <Text style={{ color: look.text, fontSize: 13, fontWeight: "600", lineHeight: 18 }}>{label}</Text>
  </Pressable>;
}

export type StatusKind = "success" | "warning" | "error" | "info" | "busy";

export function StatusLine({ colors, kind, text, testID }: {
  colors: PreviewColors; kind: StatusKind; text: string; testID?: string;
}) {
  const { color, icon } = {
    success: { color: colors.statusSuccess, icon: "CheckCircle" },
    warning: { color: colors.statusWarning, icon: "AlertTriangle" },
    error: { color: colors.statusDanger, icon: "AlertCircle" },
    info: { color: colors.foregroundMuted, icon: "Info" },
    busy: { color: colors.foregroundMuted, icon: "Clock" },
  }[kind];
  return <View testID={testID} style={{ flexDirection: "row", alignItems: "flex-start", gap: 6 }}>
    <View style={{ paddingTop: 2 }}><Icon name={icon} size={15} color={color} /></View>
    <Text accessibilityRole={kind === "error" ? "alert" : undefined} accessibilityLiveRegion="polite" selectable
      style={{ flex: 1, color: kind === "info" || kind === "busy" ? colors.foregroundMuted : color, fontSize: 13, lineHeight: 19 }}>
      {text}</Text>
  </View>;
}

export function Badge({ colors, label, tone = "muted" }: {
  colors: PreviewColors; label: string; tone?: "muted" | "accent" | "success" | "danger";
}) {
  const color = { muted: colors.foregroundMuted, accent: colors.accent, success: colors.statusSuccess,
    danger: colors.statusDanger }[tone];
  return <View style={{ paddingVertical: 2, paddingHorizontal: 8, borderRadius: 999, borderWidth: 1, borderColor: color }}>
    <Text style={{ color, fontSize: 12, fontWeight: "700", lineHeight: 16 }}>{label}</Text>
  </View>;
}

/** 덮어쓰기·삭제처럼 되돌릴 수 없는 변경을 실행하기 전에 한 번 더 묻는다. */
export function ConfirmPanel({ colors, message, confirmLabel, danger, onConfirm, onCancel, disabled }: {
  colors: PreviewColors; message: string; confirmLabel: string; danger?: boolean;
  onConfirm: () => void; onCancel: () => void; disabled?: boolean;
}) {
  return <View testID="agent-ui-confirm" style={{ gap: 10, padding: 12, borderWidth: 1, borderRadius: 8,
    borderColor: danger ? colors.statusDanger : colors.statusWarning, backgroundColor: colors.surface0 }}>
    <StatusLine colors={colors} kind="warning" text={message} />
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      <GalleryButton colors={colors} variant={danger ? "dangerSolid" : "primary"} label={confirmLabel}
        disabled={disabled} onPress={onConfirm} />
      <GalleryButton colors={colors} label="취소" onPress={onCancel} />
    </View>
  </View>;
}
