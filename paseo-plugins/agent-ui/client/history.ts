import type { PluginPaseoApi } from "@getpaseo/plugin/client";
import { readTimelineSnapshot, replayTimeline, type SurfaceHistory } from "../shared/timeline.ts";

type Timeline = Pick<ReturnType<PluginPaseoApi["agents"]["ref"]>["timeline"], "refetch" | "subscribe">;
type Snapshot = (SurfaceHistory & { epoch: string }) | Error | undefined;

export function observeHistory(timeline: Timeline) {
  let snapshot: Snapshot;
  let pending: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let subscription: ReturnType<Timeline["subscribe"]> | undefined;
  let retryDelay = 50;
  let observation = 0;
  let closed = false;
  let dirty = false;
  let generation = 0;
  const listeners = new Set<() => void>();
  const publish = (next: Snapshot) => {
    snapshot = next;
    for (const notify of listeners) notify();
  };
  const refresh = () => {
    if (closed) return;
    dirty = true;
    pending ??= (async () => {
      while (dirty && !closed) {
        dirty = false;
        const reading = generation;
        try {
          const { entries, epoch } = await readTimelineSnapshot(timeline);
          const next = { ...replayTimeline(entries, true), epoch };
          if (!closed && generation === reading) publish(next);
        } catch (error) {
          if (!closed && generation === reading) publish(new Error(String(error)));
        }
      }
    })().finally(() => {
      pending = undefined;
      if (dirty && !closed) return refresh();
    });
    return pending;
  };

  const invalidate = () => {
    generation++;
    clearTimeout(timer);
    timer = undefined;
    publish(undefined);
  };

  function connect() {
    if (closed) return;
    const current = ++observation;
    const retryObservation = () => {
      if (closed || current !== observation) return;
      observation++;
      const previous = subscription;
      subscription = undefined;
      previous?.();
      invalidate();
      retry = setTimeout(connect, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 2000);
      void refresh();
    };
    try {
      const next = timeline.subscribe(({ event }) => {
        if (closed || current !== observation) return;
        if (event.type === "error") {
          retryObservation();
        } else if (event.type === "subscription_restored" || event.type === "replacement") {
          invalidate();
          void refresh();
        } else if (event.type === "turn_completed" || event.type === "turn_failed" ||
          event.type === "turn_canceled" || (event.type === "timeline" &&
            (event.item.type === "assistant_message" || event.item.type === "user_message"))) {
          if (timer === undefined) timer = setTimeout(() => {
            timer = undefined;
            void refresh();
          }, 25);
        }
      });
      if (closed || current !== observation) {
        next();
        return;
      }
      subscription = next;
      void next.ready.then(() => {
        if (closed || current !== observation) return;
        retryDelay = 50;
        return refresh();
      }, retryObservation);
    } catch {
      retryObservation();
    }
  }

  connect();
  return {
    snapshot: () => snapshot,
    refresh,
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    size: () => listeners.size,
    close() {
      closed = true;
      clearTimeout(timer);
      clearTimeout(retry);
      subscription?.();
      listeners.clear();
    },
  };
}
