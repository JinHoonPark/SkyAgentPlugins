import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import {
  MOTION_CYCLE_MS, PERMISSION_PERIOD_MS, SHIMMER_PERIOD_MS, SHIMMER_SWEEP_FRACTION,
  RUNNING_RING_PERIOD_MS, shimmerProgress,
} from "../client/motion/phase.ts";
import { getRunningColor } from "../client/theme.ts";
import { colors, createRenderer, findAll, flattenStyle } from "./render-stubs.mjs";

test("AC28: shimmer sweeps through 62% of each 2.4s period and resets", () => {
  assert.equal(SHIMMER_PERIOD_MS, 2400);
  assert.equal(SHIMMER_SWEEP_FRACTION, 0.62);
  assert.equal(RUNNING_RING_PERIOD_MS, 800);
  assert.equal(PERMISSION_PERIOD_MS, 1600);
  const sweepEnd = SHIMMER_PERIOD_MS * SHIMMER_SWEEP_FRACTION;
  for (const cycle of [0, SHIMMER_PERIOD_MS]) {
    assert.equal(shimmerProgress(cycle), 0);
    assert.equal(shimmerProgress(cycle + sweepEnd / 2), 0.5);
    assert.equal(shimmerProgress(cycle + sweepEnd), 1);
    assert.equal(shimmerProgress(cycle + SHIMMER_PERIOD_MS - 1), 1);
  }
  assert.equal(shimmerProgress(MOTION_CYCLE_MS), 0);
});

test("AC28: the running ring, shimmer and permission dot use the same owned, stoppable clock", () => {
  const view = createRenderer();
  const { useMotionClock } = view.load("client/motion/clock.ts");
  const { RunningRing } = view.load("client/motion/throbber.tsx");
  const { BlinkDot } = view.load("client/motion/blink-dot.tsx");
  const { Shimmer } = view.load("client/motion/shimmer.tsx");

  function App() {
    const clock = useMotionClock();
    return createElement("View", null,
      createElement(RunningRing, { clock, color: colors.foreground, size: 20 }),
      createElement(BlinkDot, { clock, color: colors.statusWarning }),
      createElement(Shimmer, {
        clock, baseColor: colors.foregroundMuted, lightColor: colors.foreground,
        rowBackgroundColor: colors.surface0, textStyle: {},
      }, "Main"),
    );
  }
  const tree = view.render(App);
  view.render(App);
  assert.equal(view.clocks.length, 1);
  assert.equal(view.frames.pending(), 1);
  const [clock] = view.clocks;
  view.frames.advance(100);
  assert.equal(clock.value, 0);
  view.frames.advance(MOTION_CYCLE_MS + 200);
  assert.equal(clock.value, 200);
  const [ring, dot] = findAll(tree, ({ type }) => type === "Animated.View");
  const [shimmer] = findAll(tree, ({ type }) => type === "Animated.Text");
  const spin = flattenStyle(ring.props.style).transform[0].rotate;
  const blink = dot.props.style.opacity;
  const sweep = shimmer.props.style[1].backgroundPosition;
  assert.equal(spin.clock, clock);
  assert.equal(blink.clock, clock);
  assert.equal(sweep.clock, clock);
  assert.equal(spin.modulus, RUNNING_RING_PERIOD_MS);
  assert.equal(blink.modulus, PERMISSION_PERIOD_MS);
  assert.equal(sweep.modulus, SHIMMER_PERIOD_MS);
  assert.deepEqual(spin.outputRange, ["0deg", "360deg"]);
  assert.deepEqual(blink.inputRange, [0, 800, 1600]);
  assert.deepEqual(sweep.inputRange, [0, 1488, 2400]);
  view.unmount();
  assert.equal(view.frames.pending(), 0);
});

for (const platform of ["web", "ios"]) {
  test(`clock survives the final animated view detaching and new views attaching (${platform})`, () => {
    const view = createRenderer(platform);
    const { useMotionClock } = view.load("client/motion/clock.ts");
    const { RunningRing } = view.load("client/motion/throbber.tsx");
    const { Shimmer } = view.load("client/motion/shimmer.tsx");

    function App({ running }) {
      const clock = useMotionClock();
      return createElement("View", null, running && [
        createElement(RunningRing, { key: "ring", clock, color: colors.foreground, size: 20 }),
        createElement(Shimmer, {
          key: "shimmer", clock, baseColor: colors.foregroundMuted, lightColor: colors.foreground,
          rowBackgroundColor: colors.surface0, textStyle: {},
        }, "Main"),
      ]);
    }

    function mountConsumers() {
      let tree = view.render(App, { running: true });
      if (platform === "ios") {
        const [name] = findAll(tree, ({ props }) => props.onLayout);
        name.props.onLayout({ nativeEvent: { layout: { width: 80 } } });
        tree = view.render(App, { running: true });
      }
      const [ring] = findAll(tree, ({ type }) => type === "RunningRing");
      const [shimmer] = findAll(tree, ({ type }) => type === "Shimmer");
      const [arc] = findAll(ring, ({ type }) => type === "Animated.View");
      const spin = flattenStyle(arc.props.style).transform[0].rotate;
      const [sweeping] = findAll(shimmer, ({ type }) =>
        type === (platform === "web" ? "Animated.Text" : "Animated.View"),
      );
      const style = flattenStyle(sweeping.props.style);
      const sweep = platform === "web" ? style.backgroundPosition : style.transform[0].translateX;
      assert.equal(spin.clock, view.clocks[0]);
      assert.equal(sweep.clock, view.clocks[0]);
      return () => [spin.read(), sweep.read()];
    }

    function advances(read) {
      view.frames.advance(16);
      const first = read();
      view.frames.advance(16);
      return read().map((value, index) => value !== first[index]);
    }

    assert.deepEqual(advances(mountConsumers()), [true, true], "both effects move before detach");
    const empty = view.render(App, { running: false });
    assert.equal(findAll(empty, ({ type }) => type.startsWith("Animated.")).length, 0);
    view.frames.advance(100);
    const afterReattach = advances(mountConsumers());
    assert.equal(view.clocks.length, 1, "sidebar retained the original clock");
    assert.deepEqual(afterReattach, [true, true], "ring and shimmer keep changing after the last view was detached");
    view.unmount();
  });
}

test("sidebar cleanup cancels its reserved frame even when no consumers are mounted", () => {
  const view = createRenderer();
  const { useMotionClock } = view.load("client/motion/clock.ts");
  function App() {
    useMotionClock();
    return null;
  }
  view.render(App);
  view.frames.advance(16);
  view.frames.advance(16);
  assert.equal(view.frames.pending(), 1);
  const [clock] = view.clocks;
  const last = clock.value;
  view.unmount();
  assert.equal(view.frames.pending(), 0);
  view.frames.advance(16);
  assert.equal(clock.value, last);
});

test("running color uses the host string token when present and the default otherwise", () => {
  assert.equal(getRunningColor({ ...colors, statusDotRunning: "running" }), "running");
  assert.equal(getRunningColor(colors), "#5caaf6");
  assert.equal(getRunningColor({ ...colors, statusDotRunning: 12 }), "#5caaf6");
});
