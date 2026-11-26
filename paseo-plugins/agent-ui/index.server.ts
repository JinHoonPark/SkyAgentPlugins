import type { PluginServerContext } from "@getpaseo/plugin/server";
import { appendInstructions } from "./server/instructions.ts";
import { makeRepairHandler } from "./server/repair.ts";
import { makeReplyHandler } from "./server/reply.ts";
import { sendReply } from "./shared/rpc.ts";

export default function contribute(server: PluginServerContext) {
  const repair = makeRepairHandler();
  const reply = makeReplyHandler();
  server.handle(sendReply, (input, { paseo }) => reply(paseo.agents.ref(input.agentId), input));
  const removeOpen = server.addHook("agent.open.before", async ({ request }) => appendInstructions(request));
  const removeTurn = server.on("agent.turn_ended", async (event, { paseo }) => {
    await repair(paseo.agents.ref(event.agent.id), event.turnId, event.outcome.kind === "completed");
  });
  return () => {
    removeOpen();
    removeTurn();
  };
}
