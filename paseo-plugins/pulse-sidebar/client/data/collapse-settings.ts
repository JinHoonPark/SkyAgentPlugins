import { defineSettings } from "@getpaseo/plugin";
import { useSettings } from "@getpaseo/plugin/client";
import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { getCollapseSaveArgs } from "../../shared/model/collapse.ts";
import type { SettingsState } from "../../shared/model/types.ts";

const collapseSettings = defineSettings({
  id: "collapse",
  version: 1,
  scope: "device",
  schema: z.record(z.string(), z.boolean()),
});

export function useDeviceCollapse() {
  const sdk = useSettings(collapseSettings);
  const settings = useMemo<SettingsState>(() => sdk.status === "ready"
    ? { status: "ready", values: sdk.values, revision: sdk.revision }
    : { status: sdk.status }, [sdk]);
  const [requests, setRequests] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const [lastWrite, setLastWrite] = useState<{ saved: boolean; revision: string } | null>(null);
  const writing = useRef(false);

  function onCollapse(key: string, collapsed: boolean) {
    if (settings.status !== "ready") return;
    setRequests((previous) => previous.get(key) === collapsed
      ? previous
      : new Map(previous).set(key, collapsed));
  }

  useEffect(() => {
    if (sdk.saving || writing.current || settings.status !== "ready") return;
    // The mutation promise can settle before the updated SDK revision renders.
    if (lastWrite?.saved && lastWrite.revision === settings.revision) return;
    const request = requests.entries().next();
    if (request.done) return;
    const [key, collapsed] = request.value;
    const args = getCollapseSaveArgs(settings, key, collapsed);
    if (!args) return;

    setRequests((previous) => {
      if (previous.get(key) !== collapsed) return previous;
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
  }, [lastWrite, requests, sdk, settings]);

  return { settings, onCollapse };
}
