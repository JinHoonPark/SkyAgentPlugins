import type { RecordedAnswer, RecordedBlock, SurfaceHistory, TimelineEntry } from "./timeline.ts";

export const repairMarker = "[A2UI-REPAIR]";
export const repairMetadata = "agent-ui.repair";
export type RepairState = Record<string, true>;

export function repairState(value: unknown): RepairState {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([, status]) => status === true));
}

export function repairTargets(entry: Pick<TimelineEntry, "item">): string[] | undefined {
  if (entry.item.type !== "user_message" || !entry.item.text.startsWith(repairMarker + " ")) return;
  try {
    const value: unknown = JSON.parse(entry.item.text.slice(repairMarker.length + 1).split("\n", 1)[0]);
    if (Array.isArray(value) && value.length && value.every(key => typeof key === "string")) return value;
  } catch { /* malformed header is a regular user message */ }
}

export function firstHumanAfter(history: SurfaceHistory, seq: number) {
  return history.users.find(entry => entry.seqStart > seq && !repairTargets(entry));
}

export function newerHuman(history: SurfaceHistory, seq: number) {
  return firstHumanAfter(history, seq) !== undefined;
}

export function repairDisplay(history: SurfaceHistory, answer: RecordedAnswer, record: RecordedBlock, finalized: RepairState) {
  const request = history.users.find(entry => repairTargets(entry)?.includes(record.key));
  if (request) {
    const amended = request.turnId ? history.answers
      .filter(candidate => candidate.entry.turnId === request.turnId && candidate.entry.seqStart > request.seqStart)
      .flatMap(candidate => candidate.blocks) : [];
    const targets = repairTargets(request)!;
    const replacement = amended[targets.indexOf(record.key)];
    const ended = !!request.turnId && Object.hasOwn(finalized, request.turnId);
    if (ended || newerHuman(history, request.seqEnd)) {
      if (amended.length === targets.length && replacement?.result.kind !== "error") return "repaired";
      return "failed";
    }
    return "checking";
  }
  const ownRequest = history.users.find(entry => answer.entry.turnId &&
    entry.turnId === answer.entry.turnId && entry.seqStart < answer.entry.seqStart && repairTargets(entry));
  if (ownRequest && answer.entry.turnId && Object.hasOwn(finalized, answer.entry.turnId)) return "failed";
  return Object.hasOwn(finalized, record.key) || newerHuman(history, answer.entry.seqEnd) ? "failed" : "checking";
}
