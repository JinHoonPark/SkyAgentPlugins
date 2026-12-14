import React from "react";
import type { PluginClientContext } from "@getpaseo/plugin/client";
import { GalleryScreen, galleryScreenId } from "./client/gallery.tsx";
import { makeRenderer, Prose } from "./client/render.tsx";
import { SentReplyMessage } from "./client/sent-reply.tsx";
import { SettingsScreen } from "./client/settings.tsx";
import { blockKind, blockRow, proseKind, proseRow, sentReplyKind, sentReplyRow, transformAnswer, transformSentReply } from "./client/transform.ts";

const galleryTitle = "Agent UI Gallery";

export default function contribute(client: PluginClientContext) {
  const renderer = makeRenderer();
  const removeTransform = client.addTimelineTransformer({
    id: "agent-ui", query: { itemType: "assistant_message" }, transform: transformAnswer,
  });
  const removeBlock = client.addTimelineRenderer({ kind: blockKind, version: 1, schema: blockRow, Component: renderer.Block });
  const removeProse = client.addTimelineRenderer({ kind: proseKind, version: 1, schema: proseRow, Component: Prose });
  const removeReplyTransform = client.addTimelineTransformer({
    id: "agent-ui-sent-reply", query: { itemType: "user_message" }, transform: transformSentReply,
  });
  const removeSentReply = client.addTimelineRenderer({ kind: sentReplyKind, version: 1, schema: sentReplyRow, Component: SentReplyMessage });
  const removeGallery = client.addScreen({ id: galleryScreenId, title: galleryTitle, Component: GalleryScreen });
  const removeSlashCommand = client.addSlashCommand({
    name: "agent-ui-gallery", description: "Agent UI Gallery를 엽니다.", argumentHint: "", context: "workspace",
    onSubmit: ({ openScreen }) => openScreen({ screenId: galleryScreenId }),
  });
  const removeSettings = client.addSettingsScreen({
    id: "agent-ui", title: "Agent UI", icon: "LayoutTemplate", Component: () => <SettingsScreen openGallery={() => client.openScreen({ screenId: galleryScreenId })} />,
  });
  return () => {
    removeSettings();
    removeSlashCommand();
    removeGallery();
    removeTransform();
    removeBlock();
    removeProse();
    removeReplyTransform();
    removeSentReply();
    renderer.close();
  };
}
