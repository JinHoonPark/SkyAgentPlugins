import type { PluginTimelineTransformResult } from "@getpaseo/plugin";
import { z } from "zod";
import { readReplyMessageId } from "../shared/answer.ts";
import { segmentAnswer } from "../shared/segment.ts";
import type { AssistantItem, SurfaceHistory } from "../shared/timeline.ts";
import { sentReplyRows } from "./reply-display.ts";

export const proseKind = "agent-ui-prose";
export const blockKind = "agent-ui-block";
export const sentReplyKind = "agent-ui-sent-reply";
const phase = z.enum(["streaming", "complete"]);
export const proseRow = z.strictObject({ text: z.string(), phase });
export const blockRow = z.strictObject({
  phase, ordinal: z.number(), raw: z.string(), closed: z.boolean(),
  messageId: z.string().optional(), answerText: z.string().optional(),
});
export const sentReplyRow = z.strictObject({
  rows: z.array(z.union([
    z.strictObject({ label: z.string(), answers: z.array(z.string()), other: z.string().optional() }),
    z.strictObject({ heading: z.string() }),
    z.strictObject({ button: z.string() }),
  ])).min(1),
});

export function transformSentReply({ item, phase }: {
  item: { text: string; messageId?: string; clientMessageId?: string };
  phase: "streaming" | "complete";
}): PluginTimelineTransformResult | undefined {
  if (phase !== "complete") return;
  const source = readReplyMessageId(item.clientMessageId) ?? readReplyMessageId(item.messageId);
  if (!source) return;
  const rows = sentReplyRows(item.text, source.surfaceId, source.layout);
  if (!rows) return;
  return { items: [{ type: "plugin", kind: sentReplyKind, version: 1, data: { rows } }] };
}

export function transformAnswer({ item, phase }: {
  item: AssistantItem; phase: "streaming" | "complete";
}): PluginTimelineTransformResult | undefined {
  const segments = segmentAnswer(item.text);
  if (!segments.some(segment => segment.kind === "block")) return;
  // Paseo derives a unique row ID from the source item and output position.
  return { items: segments.flatMap<PluginTimelineTransformResult["items"][number]>(segment => {
    if (segment.kind === "text") {
      if (!segment.text.trim()) return [];
      return [{ type: "plugin" as const, kind: proseKind, version: 1,
        data: { text: segment.text, phase } }];
    }
    return [{ type: "plugin" as const, kind: blockKind, version: 1,
      data: { phase, ordinal: segment.ordinal, raw: segment.raw, closed: segment.closed,
        ...(item.messageId ? { messageId: item.messageId } : { answerText: item.text }) } }];
  }) };
}

export function blockDisplay(history: SurfaceHistory, key: string, result: SurfaceHistory["answers"][number]["blocks"][number]["result"]) {
  if (result.kind === "error") return { kind: "checking" } as const;
  if (result.kind === "update" || history.creationKeys.get(result.id) !== key) return { kind: "hidden" } as const;
  const surface = history.surfaces.get(result.id);
  return surface ? { kind: "surface", surface } as const : { kind: "hidden" } as const;
}
