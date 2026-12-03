import { randomUUID } from "node:crypto";
import { replyMessageId } from "../shared/answer.ts";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import { answerState, isReplyReadyStatus, replyLock, replyMetadata, replyRecord, unresolvedReplies, type PendingReply } from "../shared/answer-state.ts";
import type { sendReply } from "../shared/rpc.ts";
import { readTimelineSnapshot, replayTimeline } from "../shared/timeline.ts";

type Agent = Pick<ReturnType<PluginHandlerContext["paseo"]["agents"]["ref"]>, "id" | "refresh" | "timeline" | "setMetadata" | "send">;
type Request = RpcInput<typeof sendReply>;
type Outcome = RpcOutput<typeof sendReply>;

function explicitlyRejected(error: unknown) {
  // The SDK turns accepted:false into a plain Error (0.17.4:2730, 0.18.1:2736).
  // Transport errors, including plain Errors, originate elsewhere.
  if (!(error instanceof Error) || error.name !== "Error" || typeof error.stack !== "string") return false;
  const headline = error.message ? "Error: " + error.message : "Error";
  if (!error.stack.startsWith(headline + "\n")) return false;
  const frame = error.stack.slice(headline.length + 1).split("\n", 1)[0];
  return /^\s*at DaemonClient\.sendAgentMessage \(.*[\\/]@getpaseo[\\/]client[\\/]dist[\\/]daemon-client\.js:(?:2730|2736):19\)$/.test(frame);
}

export function makeReplyHandler() {
  const running = new Map<string, Promise<Outcome>>();
  const knownPending = new Map<string, ReturnType<typeof replyRecord>>();

  async function send(agent: Agent, request: Request): Promise<Outcome> {
    if (agent.id !== request.agentId) return "stale";
    let pending: PendingReply | undefined;
    let previous: PendingReply[] = [];
    let sending = false;
    const clear = async () => {
      if (!pending) return true;
      try {
        const retained = previous.length ? replyRecord(previous[0], previous.slice(1)) : null;
        await agent.setMetadata({ [replyMetadata]: retained });
        if (retained) knownPending.set(agent.id, retained);
        else knownPending.delete(agent.id);
        return true;
      } catch {
        return false;
      }
    };
    try {
      const snapshot = await readTimelineSnapshot(agent.timeline);
      const history = replayTimeline(snapshot.entries);
      const record = answerState(history, request.surfaceId, request.originKey);
      if (!record || record.version !== request.version) return "stale";
      const current = (await agent.refresh())?.agent;
      if (!current || current.id !== request.agentId || current.archivedAt) return "stale";
      const { epoch } = snapshot;
      const unresolved = [knownPending.get(agent.id), current.metadata?.[replyMetadata]]
        .flatMap(metadata => unresolvedReplies(history, epoch, metadata));
      const lock = replyLock(unresolved, epoch, request.surfaceId);
      if (record.answered && lock !== "surface") return "answered";
      if (lock) return "pending";
      knownPending.delete(agent.id);
      if (!isReplyReadyStatus(current.status) || current.activeTurn) return "busy";

      previous = [...new Map(unresolved.map(reply => [reply.messageId, reply])).values()];
      const answerOrigin = history.versions.get(request.surfaceId)?.origin;
      const nonce = randomUUID();
      const messageId = request.display ? replyMessageId(request.surfaceId, nonce, request.display) : nonce;
      pending = { after: history.lastSeq, messageId, epoch, surfaceId: request.surfaceId,
        originKey: request.originKey, text: request.text, ...(answerOrigin ? { answerOrigin } : {}) };
      const recordToSave = replyRecord(pending, previous);
      knownPending.set(agent.id, recordToSave);
      await agent.setMetadata({ [replyMetadata]: recordToSave });

      // Read the record after refreshing status so the tail can detect a turn that started meanwhile.
      const ready = (await agent.refresh())?.agent;
      if (ready?.id !== request.agentId || !isReplyReadyStatus(ready.status) || ready.activeTurn || ready.archivedAt) {
        return await clear() ? "busy" : "unknown";
      }
      const tail = await agent.timeline.refetch({ direction: "tail", limit: 1 });
      if (tail.error) return await clear() ? "failed" : "unknown";
      if (tail.epoch !== snapshot.epoch || (tail.entries.at(-1)?.seqEnd ?? -1) !== pending.after) {
        return await clear() ? "stale" : "unknown";
      }
      if (tail.agent && (tail.agent.id !== request.agentId || !isReplyReadyStatus(tail.agent.status) ||
          tail.agent.activeTurn || tail.agent.archivedAt)) {
        return await clear() ? "busy" : "unknown";
      }

      sending = true;
      await agent.send(request.text, { messageId: pending.messageId });
      return "sent";
    } catch (error) {
      if (sending && !explicitlyRejected(error)) return "unknown";
      return await clear() ? "failed" : "unknown";
    }
  }

  return (agent: Agent, request: Request) => {
    const attempt = (running.get(agent.id) ?? Promise.resolve()).then(() => send(agent, request));
    running.set(agent.id, attempt);
    return attempt.finally(() => {
      if (running.get(agent.id) === attempt) running.delete(agent.id);
    });
  };
}
