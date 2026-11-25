import type { PaseoAgentTimelineHandle } from "@getpaseo/client";
import { a2uiStrictSchema, isA2uiRenderTool, pathParts, surfaceIdOf, type Component, type Json, type Message } from "./a2ui.ts";

export type TimelineReader = Pick<PaseoAgentTimelineHandle, "refetch">;
export type TimelineEntry = Awaited<ReturnType<TimelineReader["refetch"]>>["entries"][number];

export type Surface = { components: Component[]; data: Json };
export function applyMessage(surface: Surface | null | undefined, message: Message): Surface | null | undefined {
  if ("createSurface" in message) return { components: message.createSurface.components, data: message.createSurface.dataModel };
  if ("deleteSurface" in message || !surface) return null;
  if ("updateComponents" in message) {
    const parts = new Map(surface.components.map(part => [part.id, part]));
    for (const part of message.updateComponents.components) parts.set(part.id, part);
    return { ...surface, components: [...parts.values()] };
  }
  const { path, value } = message.updateDataModel;
  const data = updateData(surface.data, path, value);
  return data === undefined ? undefined : { ...surface, data };
}

export function updateData(data: Json, path: string | undefined, value: Json): Json | undefined {
  const keys = pathParts(path ?? "");
  const set = (node: Json, index: number): Json | undefined => {
    if (index >= keys.length) return value;
    const key = keys[index];
    if (Array.isArray(node)) {
      if (!/^(0|[1-9]\d*)$/.test(key)) return undefined;
      if (Number(key) > node.length) return value === null ? node : undefined;
    }
    const copy = Array.isArray(node) ? node.slice() : node !== null && typeof node === "object" ? { ...node } : {};
    const fields = copy as Record<string, Json>;
    const existing = Object.hasOwn(fields, key);
    if (value === null && !existing) return node;
    if (value === null && index === keys.length - 1) {
      if (Array.isArray(copy)) copy[Number(key)] = null;
      else delete fields[key];
    } else {
      const child = set(existing ? fields[key] : null, index + 1);
      if (child === undefined) return undefined;
      if (value === null && child === fields[key]) return node;
      Object.defineProperty(copy, key, { value: child, enumerable: true, writable: true, configurable: true });
    }
    return copy;
  };
  return set(data, 0);
}

function resultText(output: unknown): unknown {
  if (!output || typeof output !== "object") return output;
  if ("isError" in output && output.isError) return;
  if ("output" in output) return output.output;
  if ("content" in output && Array.isArray(output.content) && output.content.length === 1 && output.content[0]?.type === "text") {
    return output.content[0].text;
  }
}

export function successfulTool(item: TimelineEntry["item"]) {
  if (item.type === "tool_call" && item.status === "completed" && !item.error &&
      isA2uiRenderTool(item.name) && item.detail.type === "unknown" &&
      resultText(item.detail.output) === "UI를 표시했다.") return { callId: item.callId, input: item.detail.input };
}

export function* successfulCalls(entries: readonly TimelineEntry[]) {
  const seen = new Set<string>();
  for (const entry of entries) {
    const call = successfulTool(entry.item);
    if (!call || seen.has(call.callId)) continue;
    seen.add(call.callId);
    yield { call, seqEnd: entry.seqEnd };
  }
}

export async function readTimeline(timeline: TimelineReader): Promise<TimelineEntry[]> {
  let page = await timeline.refetch({ direction: "tail", limit: 500 });
  if (page.error) throw new Error(page.error);
  const entries = [...page.entries];
  const cursors = new Set<string>();
  while (page.hasOlder) {
    if (!page.startCursor) throw new Error("이전 페이지 커서가 없다");
    const key = JSON.stringify(page.startCursor);
    if (cursors.has(key)) throw new Error("반복된 기록 커서");
    cursors.add(key);
    page = await timeline.refetch({ direction: "before", cursor: page.startCursor, limit: 500 });
    if (page.error) throw new Error(page.error);
    entries.push(...page.entries);
  }
  return entries;
}

export function replayTimeline(entries: readonly TimelineEntry[]) {
  const surfaces = new Map<string, { surface: Surface | null; seqEnd: number }>();
  let lastUserSeq = -1;
  for (const entry of entries) {
    if (entry.item.type === "user_message") lastUserSeq = Math.max(lastUserSeq, entry.seqStart);
  }
  const ordered = [...entries].sort((a, b) => a.seqEnd - b.seqEnd);
  for (const { call, seqEnd } of successfulCalls(ordered)) {
    const input = a2uiStrictSchema.parse(call.input);
    const id = surfaceIdOf(input.messages[0]);
    let surface: Surface | null | undefined = surfaces.get(id)?.surface;
    for (const message of input.messages) {
      surface = applyMessage(surface, message);
      if (surface === undefined) throw new Error("성공 기록의 데이터 경로를 적용할 수 없다");
    }
    surfaces.set(id, { surface: surface ?? null, seqEnd });
  }
  return { surfaces, lastUserSeq };
}

export type SurfaceHistory = ReturnType<typeof replayTimeline>;

export function transformTool({ item, phase }: { item: TimelineEntry["item"]; phase: "streaming" | "complete" }) {
  if (phase === "streaming") return;
  const call = successfulTool(item);
  if (!call) return;
  const parsed = a2uiStrictSchema.safeParse(call.input);
  if (!parsed.success) return;
  const created = parsed.data.messages.find(message => "createSurface" in message);
  if (!created || !("createSurface" in created)) return { items: [] };
  const create = created.createSurface;
  return { items: [{ type: "plugin" as const, kind: "agent-ui", version: 1,
    data: { callId: call.callId, surfaceId: create.surfaceId, create } }] };
}
