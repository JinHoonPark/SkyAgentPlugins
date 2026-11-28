import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import {
  MOTION_CYCLE_MS, PERMISSION_PERIOD_MS, SHIMMER_PERIOD_MS, SHIMMER_SWEEP_FRACTION,
  THROBBER_PERIOD_MS, shimmerProgress,
} from "../client/motion/phase.ts";
import { getRunningColor } from "../client/theme.ts";
import { colors, createRenderer, findAll } from "./render-stubs.mjs";

test("AC28: shimmer sweeps through 62% of each 2.4s period and resets", () => {
  assert.equal(SHIMMER_PERIOD_MS, 2400);
  assert.equal(SHIMMER_SWEEP_FRACTION, 0.62);
  assert.equal(THROBBER_PERIOD_MS, 800);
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

test("AC28: the spinner, shimmer and permission dot use the same owned, stoppable clock", () => {
  const view = createRenderer();
  const { useMotionClock } = view.load("client/motion/clock.ts");
  const { Throbber } = view.load("client/motion/throbber.tsx");
  const { BlinkDot } = view.load("client/motion/blink-dot.tsx");
  const { Shimmer } = view.load("client/motion/shimmer.tsx");

  function App() {
    const clock = useMotionClock();
    return createElement("View", null,
      createElement(Throbber, { clock, color: colors.foreground }),
      createElement(BlinkDot, { clock, color: colors.statusWarning }),
      createElement(Shimmer, { clock, baseColor: colors.foregroundMuted, lightColor: colors.foreground, textStyle: {} }, "Main"),
    );
  }
  const tree = view.render(App);
  view.render(App);
  assert.equal(view.clocks.length, 1);
  assert.equal(view.animations.length, 1);
  const [animation] = view.animations;
  const [clock] = view.clocks;
  assert.equal(animation.timing.clock, clock);
  assert.equal(animation.timing.config.duration, MOTION_CYCLE_MS);
  assert.equal(animation.started, true);
  const [spinner, dot] = findAll(tree, ({ type }) => type === "Animated.View");
  const [shimmer] = findAll(tree, ({ type }) => type === "Animated.Text");
  const spin = spinner.props.style.transform[0].rotate;
  const blink = dot.props.style.opacity;
  const sweep = shimmer.props.style[1].backgroundPosition;
  assert.equal(spin.clock, clock);
  assert.equal(blink.clock, clock);
  assert.equal(sweep.clock, clock);
  assert.equal(spin.modulus, THROBBER_PERIOD_MS);
  assert.equal(blink.modulus, PERMISSION_PERIOD_MS);
  assert.equal(sweep.modulus, SHIMMER_PERIOD_MS);
  assert.deepEqual(spin.outputRange, ["0deg", "360deg"]);
  assert.deepEqual(blink.inputRange, [0, 800, 1600]);
  assert.deepEqual(sweep.inputRange, [0, 1488, 2400]);
  view.unmount();
  assert.equal(animation.stopped, true);
});

test("running color uses the host string token when present and the default otherwise", () => {
  assert.equal(getRunningColor({ ...colors, statusDotRunning: "running" }), "running");
  assert.equal(getRunningColor(colors), "#5caaf6");
  assert.equal(getRunningColor({ ...colors, statusDotRunning: 12 }), "#5caaf6");
});
