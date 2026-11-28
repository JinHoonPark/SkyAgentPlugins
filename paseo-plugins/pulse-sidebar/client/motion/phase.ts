export const RUNNING_RING_PERIOD_MS = 800;
export const PERMISSION_PERIOD_MS = 1600;
export const SHIMMER_PERIOD_MS = 2400;
export const SHIMMER_SWEEP_FRACTION = 0.62;
export const SHIMMER_SWEEP_MS = SHIMMER_PERIOD_MS * SHIMMER_SWEEP_FRACTION;

// The loop ends on a cycle boundary for all three animations.
export const MOTION_CYCLE_MS = 2 * SHIMMER_PERIOD_MS;

export function shimmerProgress(elapsedMs: number): number {
  return Math.min((elapsedMs % SHIMMER_PERIOD_MS) / SHIMMER_SWEEP_MS, 1);
}
