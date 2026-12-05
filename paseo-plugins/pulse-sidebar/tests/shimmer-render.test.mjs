import assert from "node:assert/strict";
import test from "node:test";
import { createElement, Fragment } from "react";
import { SHIMMER_PERIOD_MS, SHIMMER_SWEEP_MS } from "../client/motion/phase.ts";
import { colors, createRenderer, findAll, flattenStyle, textOf } from "./render-stubs.mjs";

function setup(platform) {
  const view = createRenderer(platform);
  const { Shimmer } = view.load("client/motion/shimmer.tsx");
  const { useMotionClock } = view.load("client/motion/clock.ts");
  function App({
    fontSize, name = "Main", baseColor = colors.foregroundMuted, lightColor = colors.foreground,
    rowBackgroundColor = "#181b1a",
  }) {
    return Shimmer({
      clock: useMotionClock(), baseColor, lightColor, rowBackgroundColor,
      textStyle: { fontSize, fontWeight: fontSize === 13 ? "500" : "600", lineHeight: 19 }, children: name,
    });
  }
  return { view, render: (fontSize = 13, name, palette) => view.render(App, { fontSize, name, ...palette }) };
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

const layout = (tree, width) => {
  const [container] = findAll(tree, ({ props }) => props.onLayout);
  container.props.onLayout({ nativeEvent: { layout: { width } } });
};

for (const platform of ["ios", "android"]) {
  test(`AC29/AC40: a clipped glyph copy stays aligned at every sweep position (${platform})`, () => {
    const { view, render } = setup(platform);
    const name = "A long name that needs an ellipsis in a narrow row";
    render();
    const [clock] = view.clocks;
    for (const [fontSize, width] of [[13.5, 80], [13, 16], [13, 0.5]]) {
      layout(render(fontSize, name), width);
      const tree = render(fontSize, name);
      const [container] = findAll(tree, ({ props }) => props.onLayout);
      const [base, window] = container.children;
      const [copy] = window.children;
      assert.equal(container.type, "View");
      assert.equal(base.type, "Animated.Text");
      assert.equal(window.type, "Animated.View");
      assert.equal(copy.type, "Animated.Text");
      assert.equal(findAll(container, ({ type }) => !["View", "Text", "Animated.View", "Animated.Text"].includes(type)).length, 0);
      assert.equal(window.props.pointerEvents, "none");
      assert.equal(window.props.accessibilityElementsHidden, true);
      assert.equal(window.props.importantForAccessibility, "no-hide-descendants");

      const windowStyle = flattenStyle(window.props.style);
      const baseStyle = flattenStyle(base.props.style);
      const copyStyle = flattenStyle(copy.props.style);
      assert.equal(flattenStyle(container.props.style).overflow, "hidden");
      assert.equal(windowStyle.overflow, "hidden");
      assert.ok(windowStyle.width > 0 && windowStyle.width < width);
      assert.equal(copyStyle.width, width);
      for (const style of [windowStyle, copyStyle]) {
        assert.equal(style.position, "absolute");
        assert.equal(style.start, 0);
        assert.equal(style.top, 0);
      }
      assert.equal(textOf(base), name);
      assert.equal(textOf(copy), name);
      assert.equal(baseStyle.color, colors.foregroundMuted);
      assert.equal(copyStyle.color, colors.foreground);
      for (const [node, style] of [[base, baseStyle], [copy, copyStyle]]) {
        assert.equal(node.props.numberOfLines, 1);
        assert.equal(node.props.ellipsizeMode, "tail");
        assert.equal(style.fontSize, fontSize);
        assert.equal(style.fontWeight, fontSize === 13 ? "500" : "600");
        assert.equal(style.lineHeight, 19);
        for (const property of ["backgroundClip", "WebkitBackgroundClip", "backgroundImage"]) {
          assert.equal(style[property], undefined);
        }
      }

      const [windowX, copyX] = [windowStyle, copyStyle].map((style) => style.transform[0].translateX);
      for (const offset of [windowX, copyX]) {
        assert.equal(offset.clock, clock);
        assert.equal(offset.modulus, SHIMMER_PERIOD_MS);
        assert.deepEqual(offset.inputRange, [0, SHIMMER_SWEEP_MS, SHIMMER_PERIOD_MS]);
      }
      for (const rtl of [false, true]) {
        // Absolute start anchors both nodes on the same side of their parent.
        const windowOrigin = rtl ? width - windowStyle.width : 0;
        const copyOrigin = rtl ? windowStyle.width - width : 0;
        clock.setValue(0);
        let previous = windowOrigin + windowX.read();
        assert.ok(previous + windowStyle.width <= 0);
        for (const progress of [0.125, 0.25, 0.5, 0.75, 0.875, 1]) {
          clock.setValue(progress * SHIMMER_SWEEP_MS);
          const x = windowOrigin + windowX.read();
          assert.ok(x > previous);
          assert.ok(Math.abs(x + copyOrigin + copyX.read()) < 1e-9, "copy stays at the base text origin");
          previous = x;
        }
        assert.ok(previous >= width);
        clock.setValue(SHIMMER_PERIOD_MS - 1);
        assert.equal(windowOrigin + windowX.read(), previous);
      }
    }
    layout(render(), 0);
    assert.equal(findAll(render(), ({ type }) => type === "Animated.View").length, 0);
  });

  test(`R7-4: a fixed foreground mixes toward the current row background (${platform})`, () => {
    const { render } = setup(platform);
    const foreground = "#7f7f7f";
    const palette = { baseColor: foreground, lightColor: foreground };
    layout(render(13, "Main", { ...palette, rowBackgroundColor: "#101010" }), 80);
    for (const [rowBackgroundColor, contrast] of [["#101010", "#696969ff"], ["#d0e0f0", "#8f9296ff"]]) {
      const tree = render(13, "Main", { ...palette, rowBackgroundColor });
      const [container] = findAll(tree, ({ props }) => props.onLayout);
      const [base, ...windows] = container.children;
      assert.equal(flattenStyle(base.props.style).color, foreground);
      const windowColors = windows.map(({ children: [copy] }) => flattenStyle(copy.props.style).color);
      assert.deepEqual(windowColors, [contrast, foreground, contrast]);
    }
  });

  test(`AC40: search keeps accent foreground contrast through every glyph window (${platform})`, () => {
    const { render } = setup(platform);
    const accent = "#fafafa";
    const accentForeground = "#181b1a";
    const name = createElement(Fragment, null, "A ",
      createElement("Text", {
        style: [{ fontSize: 13, fontWeight: "500" }, { backgroundColor: accent, color: accentForeground }],
      }, "match"), " in a long name",
    );
    for (const baseColor of [colors.foregroundMuted, accent]) {
      const palette = { baseColor, lightColor: accent };
      layout(render(13, name, palette), 64);
      const tree = render(13, name, palette);
      const [container] = findAll(tree, ({ props }) => props.onLayout);
      const [base, ...windows] = container.children;
      assert.deepEqual(base.children.map(textOf), ["A ", "match", " in a long name"]);
      const baseMatch = flattenStyle(base.children[1].props.style);
      assert.equal(baseMatch.backgroundColor, accent);
      assert.equal(baseMatch.color, accentForeground);
      assert.equal(windows.length, baseColor === accent ? 3 : 1);
      for (const { children: [copy] } of windows) {
        assert.deepEqual(copy.children.map(textOf), base.children.map(textOf));
        assert.deepEqual(flattenStyle(copy.children[1].props.style), { ...baseMatch, backgroundColor: "transparent" });
      }
    }
  });
}
