import { useEffect, useState } from "react";

export const RECLASSIFICATION_INTERVAL_MS = 60_000;

export function useReclassificationClock(): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), RECLASSIFICATION_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);
  return nowMs;
}
