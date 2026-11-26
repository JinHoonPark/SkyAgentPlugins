// Copy to the trial clone's index.server.ts. The production handler stays unchanged.
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { setTimeout } from "node:timers/promises";
import { appendInstructions } from "./server/instructions.ts";
import { makeRepairHandler } from "./server/repair.ts";

export default function contribute(server: PluginServerContext) {
  const repair = makeRepairHandler();
  const removeOpen = server.addHook("agent.open.before", async ({ request }) => appendInstructions(request));
  const removeTurn = server.on("agent.turn_ended", async (event, { paseo }) => {
    const agent = paseo.agents.ref(event.agent.id);
    let race = false;
    await repair({
      id: agent.id, metadata: agent.metadata, send: agent.send, setMetadata: agent.setMetadata,
      timeline: {
        ...agent.timeline,
        async refetch(options) {
          if (race && options?.wholeTurns) {
            race = false;
            const stale = await agent.timeline.refetch(options);
            await agent.send("newer user message");
            for (let attempt = 0; attempt < 30; attempt++) {
              const page = await agent.timeline.refetch(options);
              if (page.entries.some(entry => entry.item.type === "user_message" &&
                entry.item.text === "newer user message")) return stale;
              await setTimeout(30);
            }
            throw new Error("the race fixture did not record the newer user message");
          }
          const page = await agent.timeline.refetch(options);
          race = page.entries.some(entry => entry.turnId === event.turnId &&
            entry.item.type === "user_message" && entry.item.text === "race");
          return page;
        },
      },
    }, event.turnId, event.outcome.kind === "completed");
  });
  return () => { removeOpen(); removeTurn(); };
}
