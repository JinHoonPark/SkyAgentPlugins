import type { PluginComposer } from "@getpaseo/plugin/client";

type Composer = Pick<PluginComposer, "context" | "prompt" | "setPrompt" | "focus">;

export async function appendToComposer(composers: readonly Composer[], answer: string) {
  if (composers.length !== 1 || composers[0].context !== "agent") return "unavailable";
  const composer = composers[0];
  const previous = composer.prompt;
  const text = previous + (previous ? "\n\n" : "") + answer;
  composer.setPrompt(text);
  try {
    await composer.focus({ selection: { start: text.length, end: text.length } });
    return "focused";
  } catch {
    return "unfocused";
  }
}
