import assert from "node:assert/strict";
import test from "node:test";
import { colors, createRenderer, findAll, flattenStyle, textOf } from "./render-stubs.mjs";

function setup(platform) {
  const view = createRenderer(platform);
  const { Shimmer } = view.load("client/motion/shimmer.tsx");
  const { useMotionClock } = view.load("client/motion/clock.ts");
  function App({ fontSize }) {
    return Shimmer({
      clock: useMotionClock(), baseColor: colors.foregroundMuted, lightColor: colors.foreground,
      textStyle: { fontSize }, children: "Main",
    });
  }
  return { render: (fontSize = 13) => view.render(App, { fontSize }) };
}

test("AC29: web shimmer animates a gradient clipped to RN text", () => {
  const { render } = setup("web");
  for (const fontSize of [13.5, 13]) {
    const [name] = findAll(render(fontSize), ({ type }) => type === "Animated.Text");
    const style = flattenStyle(name.props.style);
    assert.equal(textOf(name), "Main");
    assert.equal(style.fontSize, fontSize);
    assert.equal(style.backgroundClip, "text");
    assert.equal(style.WebkitBackgroundClip, "text");
    assert.match(style.backgroundImage, /^linear-gradient\(90deg,/);
    assert.deepEqual(style.backgroundPosition.outputRange.slice(0, 3), ["100% 0%", "0% 0%", "0% 0%"]);
  }
});

test("AC29: iOS moves and fades the clipped light band at short and long name widths", () => {
  const { render } = setup("ios");
  const clipped = (tree) => findAll(tree, ({ props }) => flattenStyle(props.style).overflow === "hidden")[0];
  for (const fontSize of [13.5, 13]) {
    const [name] = findAll(clipped(render(fontSize)), ({ type }) => type === "Text");
    assert.equal(flattenStyle(name.props.style).fontSize, fontSize);
  }
  for (const width of [16, 32, 80, 0.5, 48, 64]) {
    clipped(render()).props.onLayout({ nativeEvent: { layout: { width } } });
    const container = clipped(render());
    const [name] = findAll(container, ({ type }) => type === "Text");
    const [band] = findAll(container, ({ type }) => type === "Animated.View");
    assert.equal(textOf(name), "Main");
    assert.equal(flattenStyle(name.props.style).backgroundClip, undefined);
    assert.equal(flattenStyle(name.props.style).color, colors.foregroundMuted);
    assert.equal(band.props.pointerEvents, "none");

    const style = flattenStyle(band.props.style);
    const [start, end, rest] = style.transform[0].translateX.outputRange;
    assert.equal(style.left, 0);
    assert.equal(start, 0);
    assert.ok(end > start, `band must move at width ${width}`);
    assert.ok(style.width > 0);
    assert.ok(end + style.width <= width, `band must stay within width ${width}`);
    assert.equal(rest, end);
    if (width === 80) assert.equal(end, 48);
    assert.deepEqual(style.opacity.outputRange, [0, 1, 1, 0, 0]);
    assert.ok(findAll(band, ({ props }) => flattenStyle(props.style).transform?.[0].skewX === "-18deg").length);
  }
});
