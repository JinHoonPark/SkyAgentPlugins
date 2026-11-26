import { z } from "zod";
import { newerHuman, repairTargets } from "./repair-state.ts";
import type { SurfaceHistory } from "./timeline.ts";

export const replyMetadata = "agent-ui.reply";
const pendingSchema = z.strictObject({ after: z.int(), messageId: z.string() });
export type PendingReply = z.infer<typeof pendingSchema>;

export function unresolvedReply(history: SurfaceHistory, metadata: unknown): PendingReply | undefined {
  const pending = pendingSchema.safeParse(metadata);
  if (pending.success && !newerHuman(history, pending.data.after)) return pending.data;
}

export function lastHumanSequence(history: SurfaceHistory) {
  return history.users.findLast(entry => !repairTargets(entry))?.seqStart ?? -1;
}

export function answerState(history: SurfaceHistory, surfaceId: string, originKey: string) {
  const version = history.versions.get(surfaceId);
  if (!version || history.creationKeys.get(surfaceId) !== originKey) return;
  return { version: version.key, answered: newerHuman(history, version.answerEnd) };
}
