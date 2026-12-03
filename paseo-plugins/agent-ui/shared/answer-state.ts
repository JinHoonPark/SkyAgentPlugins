import { z } from "zod";
import { isQuestion } from "./a2ui.ts";
import { surfaceTree, walkTree } from "./surface-tree.ts";
import { firstHumanAfter, newerHuman, repairTargets } from "./repair-state.ts";
import type { SurfaceHistory, TimelineEntry } from "./timeline.ts";

export const replyMetadata = "agent-ui.reply";
const legacyPendingSchema = z.strictObject({ after: z.int(), messageId: z.string().optional() });
const scopedPendingSchema = legacyPendingSchema.extend({
  messageId: z.string(), epoch: z.string(), surfaceId: z.string(), originKey: z.string(), text: z.string(),
  answerOrigin: z.strictObject({ messageId: z.string(), ordinal: z.int() }).optional(),
});
const pendingSchema = z.union([
  scopedPendingSchema.extend({ previous: z.array(scopedPendingSchema).optional() }), legacyPendingSchema,
]);
export type PendingReply = z.infer<typeof scopedPendingSchema>;

export function isReplyReadyStatus(status: string | null) {
  // Sending to a closed agent lets Paseo resume its persisted session.
  return status === "idle" || status === "closed";
}

export function replyRecord(reply: PendingReply, previous: PendingReply[]) {
  return previous.length ? { ...reply, previous } : reply;
}

function userMessageId(item: TimelineEntry["item"]) {
  if (item.type === "user_message") return item.clientMessageId ?? item.messageId ?? item.id;
}

function isReplayedPending(history: SurfaceHistory, reply: PendingReply) {
  const latest = history.versions.get(reply.surfaceId);
  if (!latest || history.users.some(({ item }) => userMessageId(item) === reply.messageId)) return false;

  const { answerOrigin } = reply;
  if (!answerOrigin) return true;
  const sent = history.answers.find(({ item, blocks }) => item.messageId === answerOrigin.messageId &&
    blocks.some(({ block, result }) => block.ordinal === answerOrigin.ordinal &&
      result.kind !== "error" && result.id === reply.surfaceId && result.surface));
  if (!sent) return true;

  // A positively identified version is either still current or has been superseded.
  if (latest.origin?.messageId !== answerOrigin.messageId || latest.origin.ordinal !== answerOrigin.ordinal) return false;

  const response = firstHumanAfter(history, sent.entry.seqEnd);
  if (response?.item.type !== "user_message" || userMessageId(response.item) !== undefined ||
    response.item.text !== reply.text) return true;

  return history.answers.some(({ entry, blocks }) => {
    if (entry.seqStart < sent.entry.seqStart || entry.seqStart >= response.seqStart) return false;
    return blocks.some(({ block, result }) => {
      if ((entry.seqStart === sent.entry.seqStart && block.ordinal <= answerOrigin.ordinal) ||
        result.kind === "error" || result.id === reply.surfaceId || !result.surface) return false;
      const root = surfaceTree(result.surface);
      if (!root) return false;
      for (const { part } of walkTree(root)) {
        if (isQuestion(part) || part.component === "CheckBox" || part.component === "Button") return true;
      }
      return false;
    });
  });
}

export function unresolvedReplies(history: SurfaceHistory, epoch: string, metadata: unknown): PendingReply[] {
  const parsed = pendingSchema.safeParse(metadata);
  // Legacy records cannot identify a surface. Their sequence is not evidence in this epoch.
  if (!parsed.success || !("epoch" in parsed.data)) return [];
  const { previous = [], ...pending } = parsed.data;
  return [pending, ...previous].filter(reply => {
    if (reply.epoch === epoch) return !newerHuman(history, reply.after);
    return isReplayedPending(history, reply);
  });
}

export function replyLock(replies: readonly PendingReply[], epoch: string, surfaceId: string) {
  if (replies.some(reply => reply.epoch !== epoch && reply.surfaceId === surfaceId)) return "surface";
  if (replies.some(reply => reply.epoch === epoch)) return "agent";
}

export function lastHumanSequence(history: SurfaceHistory) {
  return history.users.findLast(entry => !repairTargets(entry))?.seqStart ?? -1;
}

export function answerState(history: SurfaceHistory, surfaceId: string, originKey: string) {
  const version = history.versions.get(surfaceId);
  if (!version || history.creationKeys.get(surfaceId) !== originKey) return;
  const message = firstHumanAfter(history, version.answerEnd)?.item;
  return { version: version.key, answered: message !== undefined,
    answerText: message?.type === "user_message" ? message.text : undefined };
}
