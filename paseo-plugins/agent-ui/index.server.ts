import { defineAgentTool, type PluginServerContext } from "@getpaseo/plugin/server";
import { a2uiLooseSchema, a2uiStrictSchema, exampleInput, isA2uiRenderTool } from "./shared/a2ui.ts";
import { instructions, catalog } from "./server/instructions.ts";
import { validate, schemaErrors, type Surface } from "./server/validate.ts";

function resultText(output: unknown): unknown {
  if (!output || typeof output !== "object") return output;
  if ("isError" in output && output.isError) return;
  if ("output" in output) return output.output;
  if ("content" in output && Array.isArray(output.content) && output.content.length === 1 && output.content[0]?.type === "text") {
    return output.content[0].text;
  }
}

export default function contribute(server: PluginServerContext) {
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
        let page = await timeline.refetch({ direction: "tail", limit: 500 });
        if (page.error) throw new Error(page.error);
        const entries = [...page.entries];
        const cursors = new Set<string>();
        while (page.hasOlder) {
          if (!page.startCursor) throw new Error("이전 페이지 커서가 없다");
          const key = JSON.stringify(page.startCursor);
          if (cursors.has(key)) throw new Error("반복된 기록 커서");
          cursors.add(key);
          page = await timeline.refetch({ direction: "before", cursor: page.startCursor, limit: 500 });
          if (page.error) throw new Error(page.error);
          entries.push(...page.entries);
        }
        entries.sort((a, b) => a.seqStart - b.seqStart);
        const calls = new Set<string>();
        for (const entry of entries) {
          const item = entry.item;
          if (item.type !== "tool_call" || item.status !== "completed" || item.error || !isA2uiRenderTool(item.name) || item.detail.type !== "unknown" || calls.has(item.callId)) continue;
          if (resultText(item.detail.output) !== "UI를 표시했다.") continue;
          calls.add(item.callId);
          const recorded = a2uiStrictSchema.safeParse(item.detail.input);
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

