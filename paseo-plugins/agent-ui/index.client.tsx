import type { PluginClientContext } from "@getpaseo/plugin/client";
import { makeRenderer } from "./client/render.tsx";
import { rendererRow } from "./shared/a2ui.ts";
import { transformTool } from "./shared/timeline.ts";

export default function contribute(client: PluginClientContext) {
  const { Component, close } = makeRenderer(client);
  const transform = client.addTimelineTransformer({
    id: "agent-ui",
    query: { itemType: "tool_call" },
    transform: transformTool,
  });
  const render = client.addTimelineRenderer({ kind: "agent-ui", version: 1, schema: rendererRow, Component });
  return () => {
    transform();
    render();
    close();
  };
}
