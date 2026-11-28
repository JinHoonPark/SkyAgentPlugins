import { defineSettings } from "@getpaseo/plugin";
import { useSettings } from "@getpaseo/plugin/client";
import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { getCollapseSaveArgs } from "../../shared/model/collapse.ts";
import type { Host, SettingsState } from "../../shared/model/types.ts";

const collapseSettings = defineSettings({
  id: "collapse",
  version: 1,
  scope: "device",
  schema: z.record(z.string(), z.boolean()),
});

interface CollapseRequest {
  readonly hostId: string;
  readonly collapsed: boolean;
}

export function useDeviceCollapse(hosts: readonly Host[]) {
  const sdk = useSettings(collapseSettings);
  const onlineHosts = useMemo(() => new Set(hosts.filter(({ status }) => status === "online").map(({ id }) => id)), [hosts]);
  const settings = useMemo<SettingsState>(() => sdk.status === "ready"
    ? { status: "ready", values: sdk.values, revision: sdk.revision }
    : { status: sdk.status }, [sdk]);
  const [requests, setRequests] = useState<ReadonlyMap<string, CollapseRequest>>(() => new Map());
  const [lastWrite, setLastWrite] = useState<{ saved: boolean; revision: string } | null>(null);
  const writing = useRef(false);

  function onCollapse(key: string, collapsed: boolean, hostId: string) {
    if (settings.status !== "ready" || !onlineHosts.has(hostId)) return;
    setRequests((previous) => previous.get(key)?.collapsed === collapsed
      ? previous
      : new Map(previous).set(key, { hostId, collapsed }));
  }

  useEffect(() => {
    const isOnlineRequest = ([, request]: [string, CollapseRequest]) => onlineHosts.has(request.hostId);
    const eligible = Array.from(requests).filter(isOnlineRequest);
    if (eligible.length !== requests.size) {
      setRequests((previous) => new Map(Array.from(previous).filter(isOnlineRequest)));
    }
    if (sdk.saving || writing.current || settings.status !== "ready") return;
    // The mutation promise can settle before the updated SDK revision renders.
    if (lastWrite?.saved && lastWrite.revision === settings.revision) return;
    const first = eligible[0];
    if (!first) return;
    const [key, request] = first;
    const { collapsed } = request;
    const args = getCollapseSaveArgs(settings, key, collapsed);
    if (!args) return;

    setRequests((previous) => {
      if (previous.get(key) !== request) return previous;
      const remaining = new Map(previous);
      remaining.delete(key);
      return remaining;
    });
    if (settings.values[key] === collapsed) return;

    writing.current = true;
    void sdk.save(...args).then((saved) => {
      writing.current = false;
      setLastWrite({ saved, revision: args[1] });
    });
  }, [lastWrite, onlineHosts, requests, sdk, settings]);

  return { settings, onCollapse };
}
