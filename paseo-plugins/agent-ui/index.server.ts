import { defineAgentTool, type PluginServerContext } from "@getpaseo/plugin/server";
import { a2uiLooseSchema, a2uiStrictSchema, exampleInput } from "./shared/a2ui.ts";
import { instructions, catalog } from "./server/instructions.ts";
import { validate, schemaErrors } from "./server/validate.ts";

import { readTimeline, successfulCalls, type Surface } from "./shared/timeline.ts";
import { replyRpc } from "./shared/rpc.ts";
import { createReplyHandler } from "./server/reply.ts";

export default function contribute(server: PluginServerContext) {
  server.handle(replyRpc, createReplyHandler());
  const tool = defineAgentTool({
    name: "a2ui_render",
    description: "자유 조립 UI를 표시한다.\n" + catalog + "\n" + JSON.stringify(exampleInput),
    input: a2uiLooseSchema,
    async execute(raw, { agent, paseo }) {
      if (Buffer.byteLength(JSON.stringify(raw), "utf8") > 64 * 1024) {
        return { isError: true, text: "messages: 직렬화 크기가 64 KiB를 넘는다" };
      }
      const parsed = a2uiStrictSchema.safeParse(raw);
      if (!parsed.success) return { isError: true, text: schemaErrors(raw, parsed.error.issues).join("\n") };
      const known = new Map<string, Surface | null>();
      try {
        const timeline = paseo.agents.ref(agent.id).timeline;
        const entries = await readTimeline(timeline);
        entries.sort((a, b) => a.seqStart - b.seqStart);
        for (const { call } of successfulCalls(entries)) {
          const recorded = a2uiStrictSchema.safeParse(call.input);
          if (!recorded.success) throw new Error("성공 기록의 입력을 읽을 수 없다");
          const result = validate(recorded.data, known);
          if (result.errors.length) throw new Error(result.errors.join("; "));
          known.set(result.surfaceId, result.surface ?? null);
        }
      } catch (error) {
        return { isError: true, text: "messages: 기록 조회 실패: " + String(error) };
      }
      const result = validate(parsed.data, known);
      if (result.errors.length) return { isError: true, text: result.errors.join("\n") };
      return { text: "UI를 표시했다." };
    },
  });
  return server.addHook("agent.open.before", async ({ request }) => {
    try {
      return {
        ...request,
        tools: [...request.tools, tool],
        appendSystemPrompt: [...(request.appendSystemPrompt ?? []), instructions],
      };
    } catch (error) {
      console.error("agent-ui agent.open.before", error);
      return request;
    }
  });
}

