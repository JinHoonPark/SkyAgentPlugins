import { statusColor } from "./status-color.ts";

type HeaderContext =
  | { component: "ChoicePicker" | "CheckBox" | "VerdictList"; past: boolean }
  | { component: "ApprovalCard"; past: boolean; reversible: boolean }
  | { component: "Diagram" | "Chart" | "StatTiles" | "Steps" }
  | { component: "ResultStatusList" | "MessageDigest"; kind?: "failure" | "warning" };

export function cardHeaderTint(context: HeaderContext) {
  if ("past" in context) {
    if (context.past) return "foregroundMuted";
    if (context.component === "ApprovalCard" && !context.reversible) return statusColor.failure;
    return "accent";
  }
  if ("kind" in context && context.kind) return statusColor[context.kind];
  return "surface2";
}

export function resultCardStatus(items: readonly { kind: keyof typeof statusColor }[]): {
  status: string; tint: ReturnType<typeof cardHeaderTint>;
} {
  const failures = items.filter(item => item.kind === "failure").length;
  const warnings = items.filter(item => item.kind === "warning").length;
  const kind = failures ? "failure" : warnings ? "warning" : undefined;
  const status = failures ? `실패 ${failures}건` : warnings ? `경고 ${warnings}건` : `${items.length}건`;
  return { status, tint: cardHeaderTint({ component: "ResultStatusList", kind }) };
}

export function messageDigestCardStatus(items: readonly { status: string; kind: keyof typeof statusColor }[], references: number): {
  status: string; tint: ReturnType<typeof cardHeaderTint>;
} {
  const counts = new Map<string, number>();
  for (const { status } of items) counts.set(status, (counts.get(status) ?? 0) + 1);
  const labels = Array.from(counts, ([status, count]) => `${status} ${count}`);
  if (references) labels.push(`참고 ${references}`);
  const kind = items.some(item => item.kind === "failure") ? "failure" :
    items.some(item => item.kind === "warning") ? "warning" : undefined;
  return { status: labels.join(" · "), tint: cardHeaderTint({ component: "MessageDigest", kind }) };
}

export function questionHeading(number: number | undefined, total: number, label?: string) {
  if (number === undefined || total < 2) return label;
  const position = `질문 ${number}/${total}`;
  return label ? `${label} · ${position}` : position;
}
