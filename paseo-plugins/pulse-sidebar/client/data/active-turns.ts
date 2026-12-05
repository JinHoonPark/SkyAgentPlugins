import { getPaseoClient } from "@getpaseo/plugin/client";
import { createElement, useCallback, useEffect, useState } from "react";
import type { Agent, Host } from "../../shared/model/types.ts";

type AgentApi = ReturnType<typeof getPaseoClient>["agents"];
type AgentList = Awaited<ReturnType<AgentApi["list"]>>;
type OwnedAgentList = NonNullable<AgentList["subscription"]>;
type ActiveTurn = Exclude<Agent["activeTurn"], undefined>;
type HostTurns = ReadonlyMap<string, ActiveTurn>;
type TurnsByHost = ReadonlyMap<string, HostTurns>;
type PublishTurns = (hostId: string, turns: HostTurns | null) => void;

const PAGE_SIZE = 100;

interface SnapshotTurns {
  readonly turns: Map<string, ActiveTurn>;
  // Includes removals and missing turns so an in-flight page cannot restore them.
  pageSeen: Set<string> | null;
}

export function mergeActiveTurns(agents: readonly Agent[], turnsByHost: TurnsByHost): Agent[] {
  return agents.map((agent) => {
    const activeTurn = turnsByHost.get(agent.hostId)?.get(agent.id);
    return activeTurn === undefined ? agent : { ...agent, activeTurn };
  });
}

function applyTurn(turns: Map<string, ActiveTurn>, id: string, turn: Agent["activeTurn"]) {
  if (turn === undefined) turns.delete(id);
  else turns.set(id, turn);
}

function release(owned: OwnedAgentList) {
  void owned.release().catch(() => {});
}

function watchHostTurns(hostId: string, publish: PublishTurns): () => void {
  let stopped = false;
  let owned: OwnedAgentList | undefined;
  let unsubscribe: (() => void) | undefined;
  let current: SnapshotTurns | undefined;

  function stop() {
    if (stopped) return;
    stopped = true;
    unsubscribe?.();
    if (owned) release(owned);
  }

  function fail() {
    if (stopped) return;
    stop();
    publish(hostId, null);
  }

  async function readPages(api: AgentApi, snapshot: SnapshotTurns, cursor: string | null) {
    const cursors = new Set<string>();
    try {
      while (cursor !== null && !stopped && current === snapshot) {
        if (cursors.has(cursor)) {
          fail();
          return;
        }
        cursors.add(cursor);
        const page = await api.list({ page: { limit: PAGE_SIZE, cursor } });
        if (stopped || current !== snapshot) return;
        for (const { agent } of page.entries) {
          if (snapshot.pageSeen?.has(agent.id)) continue;
          snapshot.pageSeen?.add(agent.id);
          applyTurn(snapshot.turns, agent.id, agent.activeTurn);
        }
        publish(hostId, new Map(snapshot.turns));
        cursor = page.pageInfo.nextCursor;
      }
      snapshot.pageSeen = null;
    } catch {
      if (current === snapshot) fail();
    }
  }

  function seed(snapshot: AgentList): SnapshotTurns {
    const turns = new Map<string, ActiveTurn>();
    const pageSeen = snapshot.pageInfo.nextCursor === null ? null : new Set<string>();
    for (const { agent } of snapshot.entries) {
      pageSeen?.add(agent.id);
      applyTurn(turns, agent.id, agent.activeTurn);
    }
    return { turns, pageSeen };
  }

  async function start() {
    try {
      const api = getPaseoClient(hostId).agents;
      const initial = await api.list({ subscribe: {} });
      if (stopped) {
        release(initial.subscription);
        return;
      }

      owned = initial.subscription;
      const initialTurns = seed(initial);
      current = initialTurns;
      const detach = owned.subscribe({
        snapshot(snapshot) {
          if (stopped) return;
          const next = seed(snapshot);
          current = next;
          publish(hostId, new Map(next.turns));
          void readPages(api, next, snapshot.pageInfo.nextCursor);
        },
        update(message) {
          if (stopped || !current || message.type !== "agent_update") return;
          const update = message.payload;
          const id = update.kind === "upsert" ? update.agent.id : update.agentId;
          current.pageSeen?.add(id);
          applyTurn(current.turns, id, update.kind === "upsert" ? update.agent.activeTurn : undefined);
          publish(hostId, new Map(current.turns));
        },
        error: fail,
      });

      // The SDK can synchronously replay a snapshot, updates or an error on subscribe.
      if (stopped) {
        detach();
        return;
      }
      unsubscribe = detach;
      if (current === initialTurns) {
        publish(hostId, new Map(initialTurns.turns));
        void readPages(api, initialTurns, initial.pageInfo.nextCursor);
      }
    } catch {
      fail();
    }
  }

  void start();
  return stop;
}

function ActiveTurnSubscription({ hostId, publish }: { hostId: string; publish: PublishTurns }) {
  useEffect(() => {
    const stop = watchHostTurns(hostId, publish);
    return () => {
      stop();
      publish(hostId, null);
    };
  }, [hostId, publish]);
  return null;
}

export function useActiveTurnSubscriptions(hosts: readonly Host[]) {
  const [turnsByHost, setTurns] = useState<TurnsByHost>(() => new Map());
  const publish = useCallback<PublishTurns>((hostId, turns) => {
    setTurns((previous) => {
      if (turns === null && !previous.has(hostId)) return previous;
      const next = new Map(previous);
      if (turns === null) next.delete(hostId);
      else next.set(hostId, turns);
      return next;
    });
  }, []);

  const subscriptions = hosts
    .filter((host) => host.status === "online")
    .map((host) => createElement(ActiveTurnSubscription, { key: host.id, hostId: host.id, publish }));

  return { turnsByHost, subscriptions };
}
