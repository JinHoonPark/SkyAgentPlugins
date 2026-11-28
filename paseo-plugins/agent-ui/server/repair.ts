import { createHash } from "node:crypto";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { newerHuman, repairMarker, repairMetadata, repairState, repairTargets } from "../shared/repair-state.ts";
import type { FenceLanguage } from "../shared/settings.ts";
import { readTimeline, replayTimeline, type RecordedBlock, type TimelineEntry } from "../shared/timeline.ts";
import { expressFenceLanguage } from "./instructions.ts";
import { formatBlockError } from "../shared/validate.ts";

type Agent = Pick<ReturnType<PluginHandlerContext["paseo"]["agents"]["ref"]>, "id" | "metadata" | "timeline" | "send" | "setMetadata">;

function repairMessage(blocks: RecordedBlock[], fence: FenceLanguage) {
  const details = blocks.flatMap(({ result }) => result.kind === "error"
    ? result.errors.map(error => "- 블록 " + error.ordinal + " " + formatBlockError(error)) : []);
  const rewrites = blocks.some(({ block }) => block.format === "express")
    ? [
      "새 답변에 오류가 난 블록의 수정본을 원래 블록 순서대로 한 개씩 다음 형식과 코드 펜스로 다시 써라. 유효했던 블록은 반복하지 마라.",
      ...blocks.map(({ block }) => block.format === "express"
        ? "- 블록 " + block.ordinal + " Express — " + expressFenceLanguage(fence) + " 코드 펜스"
        : "- 블록 " + block.ordinal + " JSON — " + fence + " 코드 펜스"),
    ]
    : ["새 답변에 오류가 난 블록의 수정본을 원래 블록 순서대로 한 개씩 " + fence + " 코드 펜스로 다시 써라. 유효했던 블록은 반복하지 마라."];
  return [
    repairMarker + " " + JSON.stringify(blocks.map(block => block.key)),
    "직전 답변의 A2UI 블록에 아래 형식 오류가 있다.",
    ...details,
    ...rewrites,
  ].join("\n");
}

function messageId(agentId: string, key: string) {
  const hash = createHash("sha256").update(JSON.stringify([agentId, key])).digest("hex");
  return [hash.slice(0, 8), hash.slice(8, 12), "4" + hash.slice(13, 16), "8" + hash.slice(17, 20), hash.slice(20, 32)].join("-");
}

function isNewUser(entry: TimelineEntry, after: number) {
  return entry.item.type === "user_message" && entry.seqStart > after && !repairTargets(entry);
}

export function makeRepairHandler(fence: () => FenceLanguage | Promise<FenceLanguage> = () => "a2ui") {
  const running = new Map<string, Promise<void>>();
  return async (agent: Agent, turnId: string | null, completed: boolean) => {
    if (!turnId) return;
    const prior = running.get(agent.id) ?? Promise.resolve();
    const work = prior.catch(() => {}).then(async () => {
      const entries = await readTimeline(agent.timeline);
      const history = replayTimeline(entries);
      const finalized = repairState(agent.metadata?.[repairMetadata]);
      const ownRequest = history.users.find(entry => entry.turnId === turnId && repairTargets(entry));
      let originalTurn = turnId;
      if (ownRequest) {
        finalized[turnId] = true;
        const targets = repairTargets(ownRequest)!;
        const origin = history.answers.find(answer => answer.blocks.some(block => targets.includes(block.key)));
        if (!origin?.entry.turnId) {
          await agent.setMetadata({ [repairMetadata]: finalized });
          return;
        }
        originalTurn = origin.entry.turnId;
      }
      const after = entries.findLast(entry => entry.turnId === originalTurn)?.seqEnd;
      const originalKeys = new Set(history.answers.filter(answer => answer.entry.turnId === originalTurn)
        .flatMap(answer => answer.blocks.map(block => block.key)));
      const outstanding = history.users.some(entry => entry.turnId &&
        !Object.hasOwn(finalized, entry.turnId) && repairTargets(entry)?.some(key => originalKeys.has(key)));
      if (outstanding && !newerHuman(history, after ?? -1)) return;
      const requested = new Set(history.users.flatMap(entry => repairTargets(entry) ?? []));
      const failed = history.answers.filter(answer => answer.entry.turnId === originalTurn)
        .map(answer => answer.blocks.filter(block =>
          block.result.kind === "error" && !requested.has(block.key) && !Object.hasOwn(finalized, block.key)))
        .filter(blocks => blocks.length);
      const save = () => agent.setMetadata({ [repairMetadata]: finalized });
      if (after === undefined || !failed.length) {
        if (ownRequest) await save();
        return;
      }
      const decline = async () => {
        for (const block of failed.flat()) finalized[block.key] = true;
        await save();
      };
      if ((!completed && !ownRequest) || newerHuman(history, after)) {
        await decline();
        return;
      }
      if (ownRequest) await save();
      const group = failed[0];
      const message = repairMessage(group, await Promise.resolve().then(fence).catch(() => "a2ui" as const));
      const id = messageId(agent.id, group[0].key);
      let interrupted = false;
      const observation = agent.timeline.subscribe(update => {
        const { event } = update;
        if (event.type === "error" || event.type === "replacement" || event.type === "subscription_restored") {
          interrupted = true;
        } else if (event.type === "timeline" && event.item.type === "user_message" &&
            (!("seq" in update) || update.seq === undefined || update.seq > after) &&
            !repairTargets({ item: event.item })) {
          interrupted = true;
        }
      });
      try {
        await observation.ready.catch(() => { interrupted = true; });
        const tail = await agent.timeline.refetch({ direction: "tail", limit: 1, wholeTurns: true });
        if (!interrupted && !tail.error && !tail.entries.some(entry => isNewUser(entry, after))) {
          try {
            await agent.send(message, { messageId: id });
          } catch {
            for (const block of group) finalized[block.key] = true;
            await save();
          }
          return;
        }
      } finally {
        observation();
      }
      await decline();
    });
    running.set(agent.id, work);
    try { await work; } finally {
      if (running.get(agent.id) === work) running.delete(agent.id);
    }
  };
}
