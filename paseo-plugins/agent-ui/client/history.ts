import type { PaseoAgentTimelineHandle } from "@getpaseo/client";
import { readTimeline, replayTimeline, type SurfaceHistory } from "../shared/timeline.ts";

type Timeline = Pick<PaseoAgentTimelineHandle, "refetch" | "subscribe">;

export function createHistoryStore() {
  const feeds = new Map<string, ReturnType<typeof createHistoryFeed>>();
  return {
    subscribe(key: string, timeline: Timeline, notify: () => void) {
      let feed = feeds.get(key);
      if (!feed) {
        feed = createHistoryFeed(timeline);
        feeds.set(key, feed);
      }
      const release = feed.subscribe(notify);
      return () => {
        release();
        if (!feed.size()) {
          feed.close();
          feeds.delete(key);
        }
      };
    },
    snapshot(key: string) {
      return feeds.get(key)?.snapshot();
    },
    refresh(key: string) {
      return feeds.get(key)?.refresh();
    },
    close() {
      for (const feed of feeds.values()) feed.close();
      feeds.clear();
    },
  };
}

function createHistoryFeed(timeline: Timeline) {
  const listeners = new Set<() => void>();
  let snapshot: SurfaceHistory | Error | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: Promise<void> | undefined;
  let dirty = false;
  let closed = false;
  const refresh = () => {
    if (closed) return;
    dirty = true;
    pending ??= (async () => {
      while (dirty && !closed) {
        dirty = false;
        try {
          const next = replayTimeline(await readTimeline(timeline));
          if (!closed) snapshot = next;
        } catch (error) {
          if (!closed) snapshot = new Error(String(error));
        }
        if (!closed) for (const notify of listeners) notify();
      }
    })().finally(() => {
      pending = undefined;
      if (dirty && !closed) return refresh();
    });
    return pending;
  };
  const subscription = timeline.subscribe(event => {
    if (event.event.type === "subscription_restored" || event.event.type === "replacement") {
      clearTimeout(timer);
      timer = undefined;
      void refresh();
      return;
    }
    if (timer === undefined) {
      timer = setTimeout(() => {
        timer = undefined;
        void refresh();
      }, 75);
    }
  });
  void subscription.ready.then(() => refresh(), () => refresh());
  return {
    snapshot: () => snapshot,
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    size: () => listeners.size,
    refresh,
    close() {
      closed = true;
      clearTimeout(timer);
      subscription();
    },
  };
}
