import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { z } from "zod";
import { replyRpc } from "../shared/rpc.ts";
import { readTimeline, replayTimeline } from "../shared/timeline.ts";

type Input = z.output<typeof replyRpc.input>;
type Result = z.output<typeof replyRpc.output>;

export function createReplyHandler() {
  const busy = new Map<string, Promise<Result>>();
  const awaitingHistory = new Map<string, number>();
  return (input: Input, context: PluginHandlerContext): Promise<Result> => {
    const { agentId, surfaceId } = input;
    const key = JSON.stringify([agentId, surfaceId]);
    const existing = busy.get(key);
    if (existing) return existing;
    const request = send(key, input, context).finally(() => { busy.delete(key); });
    busy.set(key, request);
    return request;
  };

  async function send(key: string, { agentId, surfaceId, text }: Input, { paseo }: PluginHandlerContext): Promise<Result> {
    try {
      const agent = paseo.agents.ref(agentId);
      const history = replayTimeline(await readTimeline(agent.timeline));
      const current = history.surfaces.get(surfaceId);
      if (!current?.surface) {
        awaitingHistory.delete(key);
        return { status: "rejected", message: "응답할 수 있는 UI가 없습니다." };
      }
      const previousReply = awaitingHistory.get(key);
      if (previousReply !== undefined) {
        if (history.lastUserSeq <= previousReply) return { status: "pending" };
        awaitingHistory.delete(key);
      }
      if (history.lastUserSeq > current.seqEnd) return { status: "answered" };
      if (agent.status === "running") return { status: "rejected", message: "작업이 끝나면 다시 보내 주세요." };
      awaitingHistory.set(key, current.seqEnd);
      try {
        await agent.send(text);
        return { status: "sent" };
      } catch {
        try {
          const observed = replayTimeline(await readTimeline(agent.timeline));
          if (observed.lastUserSeq > current.seqEnd) {
            awaitingHistory.delete(key);
            return { status: "answered" };
          }
        } catch {
          // Keep the send locked until a later timeline read confirms it.
        }
        return { status: "uncertain", message: "메시지 수락 여부를 확인하고 있습니다." };
      }
    } catch {
      return { status: "rejected", message: "기록을 읽지 못했습니다. 다시 보내 주세요." };
    }
  }
}
