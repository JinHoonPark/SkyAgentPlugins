import type { Component } from "../shared/a2ui.ts";

type Step = Extract<Component, { component: "Steps" }>["items"][number];

export function stepsSummary(items: readonly Pick<Step, "status">[]) {
  return items.filter(({ status }) => status === "done").length + "/" + items.length;
}
