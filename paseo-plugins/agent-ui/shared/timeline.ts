import type { Surface } from "./a2ui.ts";
import { segmentAnswer, type AnswerBlock } from "./segment.ts";
import { validateBlock, type BlockResult, type SurfaceChange } from "./validate.ts";
import { applyQuestionChanges } from "./question-versions.ts";

type TimelineCursor = { epoch: string; seq: number };
export type AssistantItem = { type: "assistant_message"; text: string; messageId?: string };
export type TimelineEntry = {
  item: AssistantItem
    | { type: "user_message"; text: string; id?: string; messageId?: string; clientMessageId?: string }
    | { type: "reasoning" | "tool_call" | "todo" | "error" | "notification" | "compaction" | "plugin" };
  timestamp: string;
  turnId?: string;
  seqStart: number;
  seqEnd: number;
};
export type TimelineReader = {
  refetch(options: { direction: "tail" | "before"; cursor?: TimelineCursor; limit: number }): Promise<{
    epoch: string;
    entries: TimelineEntry[];
    error: string | null;
    hasOlder: boolean;
    startCursor: TimelineCursor | null;
  }>;
};
export type RecordedBlock = { key: string; block: AnswerBlock; result: BlockResult };
export type RecordedAnswer = { entry: TimelineEntry; item: AssistantItem; blocks: RecordedBlock[] };
export type SurfaceVersion = { key: string; answerEnd: number; origin?: { messageId: string; ordinal: number } };

export async function readTimelineSnapshot(timeline: TimelineReader) {
  let page = await timeline.refetch({ direction: "tail", limit: 500 });
  const epoch = page.epoch;
  const entries = new Map<number, TimelineEntry>();
  const cursors = new Set<string>();
  for (;;) {
    if (page.error) throw new Error(page.error);
    if (page.epoch !== epoch) throw new Error("기록 조회 중 대화 기록이 교체됐다.");
    for (const entry of page.entries) {
      if (!entries.has(entry.seqStart)) entries.set(entry.seqStart, entry);
    }
    if (!page.hasOlder) break;
    if (!page.startCursor) throw new Error("이전 기록의 커서가 없다.");
    const key = JSON.stringify(page.startCursor);
    if (cursors.has(key)) throw new Error("기록 조회 커서가 반복됐다.");
    cursors.add(key);
    page = await timeline.refetch({ direction: "before", cursor: page.startCursor, limit: 500 });
  }
  return { entries: [...entries.values()].sort((a, b) => a.seqStart - b.seqStart), epoch };
}

export async function readTimeline(timeline: TimelineReader): Promise<TimelineEntry[]> {
  return (await readTimelineSnapshot(timeline)).entries;
}

export function replayTimeline(entries: readonly TimelineEntry[], trackQuestionVersions = false) {
  const questionVersions = new Map<string, ReadonlyMap<string, string>>();
  const surfaces = new Map<string, Surface | null>();
  const creationKeys = new Map<string, string>();
  const versions = new Map<string, SurfaceVersion>();
  const deletedIds = new Set<string>();
  const answers: RecordedAnswer[] = [];
  const users: TimelineEntry[] = [];
  const ordered = [...entries].sort((a, b) => a.seqStart - b.seqStart);
  for (const entry of ordered) {
    if (entry.item.type === "user_message") users.push(entry);
    if (entry.item.type !== "assistant_message") continue;
    const blocks: RecordedBlock[] = [];
    for (const block of segmentAnswer(entry.item.text)) {
      if (block.kind !== "block") continue;
      const key = JSON.stringify([entry.turnId ?? null, entry.seqStart, block.ordinal]);
      let changes: readonly SurfaceChange[] = [];
      const result = validateBlock(block, surfaces, trackQuestionVersions ? applied => { changes = applied; } : undefined);
      blocks.push({ key, block, result });
      if (result.kind === "error") continue;
      if (result.kind === "create") creationKeys.set(result.id, key);
      surfaces.set(result.id, result.surface);
      if (result.surface) {
        const versionKey = JSON.stringify([key, entry.item.messageId ?? null, entry.seqEnd]);
        const origin = entry.item.messageId ? { messageId: entry.item.messageId, ordinal: block.ordinal } : undefined;
        versions.set(result.id, { key: versionKey, answerEnd: entry.seqEnd, origin });
        if (trackQuestionVersions) {
          questionVersions.set(result.id, applyQuestionChanges(questionVersions.get(result.id), changes, key));
        }
      } else {
        deletedIds.add(result.id);
        versions.delete(result.id);
        questionVersions.delete(result.id);
      }
    }
    if (blocks.length) answers.push({ entry, item: entry.item, blocks });
  }
  return { surfaces, creationKeys, versions, questionVersions, deletedIds, answers, users,
    lastUserSeq: users.at(-1)?.seqStart ?? -1, lastSeq: ordered.at(-1)?.seqEnd ?? -1 };
}

export type SurfaceHistory = ReturnType<typeof replayTimeline>;

export function findBlock(history: SurfaceHistory, row: {
  messageId?: string; answerText?: string; ordinal: number; raw: string;
}, timestamp: Date) {
  const candidates = history.answers.filter(({ entry, item }) => row.messageId
    ? item.messageId === row.messageId
    : !item.messageId && (Date.parse(entry.timestamp) === timestamp.getTime() || item.text === row.answerText));
  const matches = candidates.flatMap(answer => {
    const block = answer.blocks.find(({ block }) => block.ordinal === row.ordinal && block.raw === row.raw);
    return block ? [{ answer, block }] : [];
  });
  if (matches.length <= 1) return matches[0];
  const timed = matches.filter(({ answer }) => Date.parse(answer.entry.timestamp) === timestamp.getTime());
  return timed.length === 1 ? timed[0] : undefined;
}
