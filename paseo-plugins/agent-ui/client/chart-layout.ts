type Point = { x: number; y: number };

export const barLabelPercent = 32;
export const barRowGap = 8;
export const barValueGutter = 62;

export function shouldStackBars(width: number) {
  const trackWidth = width * (100 - barLabelPercent) / 100 - barRowGap - barValueGutter;
  return trackWidth < 48;
}

function labelBoxes(points: readonly Point[], plotWidth: number, width: number) {
  let previousRight = 0;
  return points.map(({ x }) => {
    const left = Math.min(plotWidth - width, Math.max(0, x - width / 2));
    if (left < previousRight) return;
    previousRight = left + width;
    return { left, width };
  });
}

export function lineChartLabels(points: readonly Point[], width: number) {
  if (width <= 0) return { values: [], categories: [] };
  const categoryWidth = points.length > 1
    ? Math.min(width, 90, Math.max(48, points[1].x - points[0].x))
    : width;
  return {
    values: labelBoxes(points, width, Math.min(width, 64)),
    categories: labelBoxes(points, width, categoryWidth),
  };
}

export function barChartScale(values: readonly number[]) {
  const maximum = values.reduce((max, value) => Math.max(max, value), 0);
  return { ticks: [0, maximum / 2, maximum], ratios: values.map(value => maximum > 0 ? value / maximum : 0) };
}

export function lineChartLayout(series: readonly { points: readonly { y: number }[] }[], width: number, height: number) {
  let minimum = Infinity;
  let maximum = -Infinity;
  for (const { points } of series) {
    for (const { y } of points) {
      minimum = Math.min(minimum, y);
      maximum = Math.max(maximum, y);
    }
  }
  // Normalize first so even finite values at opposite extremes can share the axis.
  const scale = Math.max(Math.abs(minimum), Math.abs(maximum)) || 1;
  const low = minimum / scale;
  const high = maximum / scale;
  const padding = (high - low) * 0.1 || 0.1;
  const limit = Number.MAX_VALUE / scale;
  const bottom = Math.max(-limit, low - padding);
  const top = Math.min(limit, high + padding);
  const ticks = [top, (top + bottom) / 2, bottom].map(value =>
    Math.max(-Number.MAX_VALUE, Math.min(Number.MAX_VALUE, value * scale)));
  const inset = Math.min(20, width / 2);
  const points = series.map(series => series.points.map(({ y }, index) => ({
    x: series.points.length === 1 ? width / 2 : inset + (width - 2 * inset) * index / (series.points.length - 1),
    y: height * (top - y / scale) / (top - bottom),
  })));
  return { ticks, points };
}

export function chartSegment(from: Point, to: Point) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return { left: from.x, top: from.y - 1, width: Math.hypot(dx, dy), rotation: Math.atan2(dy, dx) + "rad" };
}

export function chartValueText(value: number) {
  const exact = String(value);
  if (exact.length <= 9) return exact;
  const rounded = value.toPrecision(5);
  const compact = Number(rounded);
  return Number.isFinite(compact) ? String(compact) : rounded;
}
