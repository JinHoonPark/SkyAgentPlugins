import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { sendReply } from "../shared/rpc.ts";
import { appendToComposer } from "./composer.ts";
import type { Edits } from "./input-state.ts";

type Reply = (request: RpcInput<typeof sendReply>) => Promise<RpcOutput<typeof sendReply>>;
type Composers = Parameters<typeof appendToComposer>[0];
type State = { kind: "idle" | "working"; message?: string } |
  { kind: "waiting"; after: number; epoch: string; message?: string };

export function responsePending(state: State, lastHumanSeq: number, epoch: string) {
  return state.kind === "working" || (state.kind === "waiting" && state.epoch === epoch && lastHumanSeq <= state.after);
}

export function actionDisabled(flags: { available: boolean; busy: boolean; answered: boolean; pending: boolean },
  state: State, lastHumanSeq: number, epoch: string) {
  return !flags.available || flags.busy || flags.answered || flags.pending || responsePending(state, lastHumanSeq, epoch);
}

function replyNotDelivered(error: unknown) {
  if (!(error instanceof Error) || !("code" in error)) return false;
  // Paseo's sendWhenConnected/flushPendingSendQueue reject these before sending.
  if (error.name === "DaemonConnectionError") {
    return error.code === "DAEMON_CONNECTION_LOST" &&
      (!("outcome" in error) || error.outcome === undefined) &&
      (error.message === "Transport not connected" || error.message === "Connection lost before message could be sent");
  }
  // Paseo 0.19.3 wraps pre-dispatch rejections in DaemonRpcError; handler_error alone is ambiguous.
  if (error.name !== "DaemonRpcError" || !("requestType" in error) ||
      error.requestType !== "plugin.rpc.invoke.request" || !("userMessage" in error) ||
      typeof error.userMessage !== "string") return false;
  if (error.code === "access_denied") {
    return error.userMessage === "Session is not authorized for plugin.rpc.invoke.request";
  }
  return error.code === "handler_error" && (
    error.userMessage === "Request failed: Plugin service is unavailable" ||
    /^Request failed: Plugin is not available: [a-z][a-z0-9-]*$/.test(error.userMessage) ||
    /^Request failed: Plugin [a-z][a-z0-9-]* (?:has no server entry|does not contribute RPC send-reply)$/.test(error.userMessage));
}

export function createInteraction() {
  const edits: Edits = new Map();
  const listeners = new Set<() => void>();
  let state: State = { kind: "idle" };
  function publish(next: State) {
    state = next;
    for (const listener of listeners) listener();
  }
  return {
    edits,
    snapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    async draft(composers: Composers, text: string) {
      if (state.kind === "working") return;
      publish({ kind: "working" });
      try {
        const result = await appendToComposer(composers, text);
        publish({ kind: "idle", message: result === "unavailable" ? "이 에이전트의 입력창을 찾지 못했습니다." :
          result === "unfocused" ? "답을 담았습니다. 입력창으로 포커스를 옮기지 못했습니다." : undefined });
      } catch {
        publish({ kind: "idle", message: "입력창에 답을 담지 못했습니다." });
      }
    },
    async send(reply: Reply, request: RpcInput<typeof sendReply>, after: number, epoch: string) {
      if (state.kind === "working") return;
      publish({ kind: "working" });
      let result: RpcOutput<typeof sendReply>;
      try { result = await reply(request); } catch (error) { result = replyNotDelivered(error) ? "failed" : "unknown"; }
      switch (result) {
        case "sent":
        case "answered":
        case "pending":
          publish({ kind: "waiting", after, epoch });
          break;
        case "unknown":
          publish({ kind: "waiting", after, epoch, message: "응답 접수 여부를 확인 중입니다." });
          break;
        case "busy":
          publish({ kind: "idle", message: "에이전트가 작업 중입니다." });
          break;
        case "stale":
          publish({ kind: "idle", message: "UI가 갱신되었습니다. 최신 내용을 확인해 주세요." });
          break;
        case "failed":
          publish({ kind: "idle", message: "응답을 보내지 못했습니다. 다시 시도해 주세요." });
      }
    },
  };
}
