import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { replyLayoutSchema } from "./answer.ts";

export const sendReply = defineRpc({
  name: "send-reply",
  input: z.strictObject({
    agentId: z.string().min(1),
    surfaceId: z.string().min(1),
    originKey: z.string().min(1),
    version: z.string().min(1),
    text: z.string().trim().min(1),
    display: replyLayoutSchema.optional(),
  }),
  output: z.enum(["sent", "failed", "unknown", "pending", "busy", "stale", "answered"]),
});
