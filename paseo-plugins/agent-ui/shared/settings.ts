import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export type FenceLanguage = "a2ui" | "ui";

export const answerSettings = defineSettings({
  id: "agent-ui",
  scope: "host",
  version: 1,
  schema: z.object({ betterPaseoCompat: z.boolean().default(false) }),
});

/** Settings description shown under the compatibility switch. */
export const settingsHint =
  "답변에 버튼과 선택지를 표시하려면 Better Paseo의 Messages > Let genui render interactive replies도 켜세요. 에이전트를 새로 열면 적용됩니다.";

export function fenceLanguage(values: { betterPaseoCompat?: boolean } | undefined): FenceLanguage {
  return values?.betterPaseoCompat === true ? "ui" : "a2ui";
}

/** Reads the fence for new answers; any failure falls back to the original a2ui fence. */
export async function readFenceLanguage(settings: { read(): Promise<{ status: string; values?: unknown }> } | undefined) {
  try {
    const state = await settings?.read();
    return state?.status === "ready" ? fenceLanguage(state.values as { betterPaseoCompat?: boolean }) : "a2ui";
  } catch {
    return "a2ui";
  }
}
