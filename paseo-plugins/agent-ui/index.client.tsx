import type { PluginClientContext } from "@getpaseo/plugin/client";
import { makeRenderer, Prose } from "./client/render.tsx";
import { SettingsScreen } from "./client/settings.tsx";
import { blockKind, blockRow, proseKind, proseRow, transformAnswer } from "./client/transform.ts";

export default function contribute(client: PluginClientContext) {
  const renderer = makeRenderer();
  const removeTransform = client.addTimelineTransformer({
    id: "agent-ui", query: { itemType: "assistant_message" }, transform: transformAnswer,
  });
  const removeBlock = client.addTimelineRenderer({ kind: blockKind, version: 1, schema: blockRow, Component: renderer.Block });
  const removeProse = client.addTimelineRenderer({ kind: proseKind, version: 1, schema: proseRow, Component: Prose });
  const removeSettings = client.addSettingsScreen({
    id: "agent-ui", title: "Agent UI", icon: "LayoutTemplate", Component: SettingsScreen,
  });
  return () => {
    removeSettings();
    removeTransform();
    removeBlock();
    removeProse();
    renderer.close();
  };
}
