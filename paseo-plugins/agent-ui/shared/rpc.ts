import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const replyRpc = defineRpc({
  name: "agent-ui.reply",
  input: z.strictObject({ agentId: z.string().min(1), surfaceId: z.string().min(1), text: z.string().refine(text => text.trim().length > 0) }),
  output: z.strictObject({
    status: z.enum(["sent", "answered", "pending", "rejected", "uncertain"]),
    message: z.string().optional(),
  }),
});
