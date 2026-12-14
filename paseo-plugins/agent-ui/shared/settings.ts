import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";
import { templatesSchema } from "./templates.ts";

export type FenceLanguage = "a2ui" | "ui";

export const answerSettings = defineSettings({
  id: "agent-ui",
  scope: "host",
  version: 1,
  schema: z.object({
    betterPaseoCompat: z.boolean().default(false),
    templates: templatesSchema.default([]),
  }),
});

/** Settings description shown under the compatibility switch. */
export const settingsHint =
  "답변에 버튼과 선택지를 표시하려면 Better Paseo의 Messages > Let genui render interactive replies도 켜세요. 에이전트를 새로 열면 적용됩니다.";

export function fenceLanguage(values: { betterPaseoCompat?: boolean } | undefined): FenceLanguage {
  return values?.betterPaseoCompat === true ? "ui" : "a2ui";
}

type ReadableSettings = { read(): Promise<{ status: string; values?: unknown }> };

/** A missing or unreadable document leaves the default instructions available. */
export async function readAnswerSettings(settings: ReadableSettings | undefined) {
  try {
    const state = await settings?.read();
    if (state?.status === "ready") {
      const parsed = answerSettings.schema.safeParse(state.values);
      if (parsed.success) return parsed.data;
    }
  } catch {
    return undefined;
  }
}

export async function readFenceLanguage(settings: ReadableSettings | undefined) {
  return fenceLanguage(await readAnswerSettings(settings));
}
