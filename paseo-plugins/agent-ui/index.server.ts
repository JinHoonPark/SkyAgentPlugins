import type { PluginServerContext } from "@getpaseo/plugin/server";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { appendInstructions, instructions } from "./server/instructions.ts";
import { makeRepairHandler } from "./server/repair.ts";
import { makeReplyHandler } from "./server/reply.ts";
import { playgroundCwd, sendReply } from "./shared/rpc.ts";
import { answerSettings, fenceLanguage, readAnswerSettings, readFenceLanguage } from "./shared/settings.ts";
import { playgroundAgentMetadata } from "./shared/spike-playground.ts";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(answerSettings);
  const fence = () => readFenceLanguage(settings);
  const repair = makeRepairHandler(fence);
  const reply = makeReplyHandler();
  server.handle(sendReply, (input, { paseo }) => reply(paseo.agents.ref(input.agentId), input));
  server.handle(playgroundCwd, async () => {
    const cwd = join(homedir(), ".paseo", "agent-ui-playground");
    await mkdir(cwd, { recursive: true });
    return cwd;
  });
  const removeOpen = server.addHook("agent.open.before", async ({ request }) => {
    const values = await readAnswerSettings(settings);
    return appendInstructions(request, () => instructions(fenceLanguage(values), values?.templates));
  });
  const removeTurn = server.on("agent.turn_ended", async (event, { paseo }) => {
    // Playground validates and repairs its own responses before publishing them.
    if (event.agent.metadata[playgroundAgentMetadata] === true) return;
    await repair(paseo.agents.ref(event.agent.id), event.turnId, event.outcome.kind === "completed");
  });
  return () => {
    removeOpen();
    removeTurn();
  };
}
