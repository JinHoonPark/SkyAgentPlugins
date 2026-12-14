import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import React from "react";

const root = fileURLToPath(new URL("../../", import.meta.url));
const require = createRequire(import.meta.url);
const bundles = new Map();
const native = { Platform: { OS: "web" }, View: "View", Text: "Text", TextInput: "TextInput", Pressable: "Pressable", Switch: "Switch",
  ScrollView: "ScrollView" };

export const screenProps = { host: { id: "local" }, params: {}, theme: { colors: {} } };
export function clientRenderer(file, overrides = {}) {
  if (!bundles.has(file)) {
    const { outputFiles: [output] } = buildSync({
      absWorkingDir: root, entryPoints: [file], bundle: true, write: false, platform: "node",
      jsx: "transform", format: "cjs", packages: "external",
    });
    bundles.set(file, new Function("require", "module", "exports", output.text));
  }
  const hooks = new Map();
  const layoutEffects = new Map();
  let slots;
  let cursor;
  let activePaths;
  let currentPath;
  const calls = { agent: 0, composer: 0, rpc: 0, paseo: 0, external: 0 };
  const module = { exports: {} };
  bundles.get(file)(name => {
    if (name === "react") return {
      ...React,
      useState(initial) {
        const index = cursor++;
        const values = slots;
        if (!(index in values)) values[index] = typeof initial === "function" ? initial() : initial;
        return [values[index], next => { values[index] = typeof next === "function" ? next(values[index]) : next; }];
      },
      useRef(value) { const index = cursor++; return slots[index] ??= { current: value }; },
      useMemo(calc) { return calc(); },
      useEffect(effect) { effect(); },
      useLayoutEffect(effect, deps) {
        const key = currentPath + ":" + cursor++;
        const previous = layoutEffects.get(key);
        if (previous && deps && previous.deps && deps.length === previous.deps.length &&
          deps.every((value, index) => Object.is(value, previous.deps[index]))) return;
        previous?.cleanup?.();
        layoutEffects.set(key, { path: currentPath, deps, cleanup: effect() });
      },
      useSyncExternalStore(_subscribe, snapshot) { return snapshot(); },
    };
    if (name === "react-native") return native;
    if (name === "@getpaseo/plugin/client/ui") return {
      Icon: "Icon", SettingsSection: "SettingsSection", SettingsSwitch: "SettingsSwitch", SettingsAction: "SettingsAction",
      SidebarRow: "SidebarRow",
    };
    if (name === "@getpaseo/plugin/client") return {
      useAgent() { calls.agent++; }, useComposers() { calls.composer++; }, useRpc() { calls.rpc++; },
      usePaseo() { calls.paseo++; }, openExternalUrl() { calls.external++; }, ...overrides,
    };
    return require(name);
  }, module, module.exports);

  function walk(node, path) {
    if (!React.isValidElement(node)) return [node];
    const key = path + "/" + (node.key ?? "") + "/" + (node.type.name ?? String(node.type));
    if (typeof node.type === "function") {
      activePaths.add(key);
      if (!hooks.has(key)) hooks.set(key, []);
      currentPath = key;
      slots = hooks.get(key);
      cursor = 0;
      return walk(node.type(node.props), key);
    }
    if (node.type === "Text" && plainText(node.props.children)) return [node, plainText(node.props.children)];
    const children = React.Children.toArray(node.props.children).flatMap((child, index) => walk(child, key + "/" + index));
    // display: "none"인 부분은 마운트 상태(훅)를 유지하되 화면에 없는 것으로 본다.
    return node.props.style?.display === "none" ? [] : [node, ...children];
  }

  function render(Component, props = screenProps) {
    activePaths = new Set();
    const nodes = walk(React.createElement(Component, props), "");
    for (const path of hooks.keys()) if (!activePaths.has(path)) hooks.delete(path);
    for (const [key, effect] of layoutEffects) if (!activePaths.has(effect.path)) {
      effect.cleanup?.();
      layoutEffects.delete(key);
    }
    return nodes;
  }
  return { render, calls, ...module.exports };
}

export const label = (nodes, text) => nodes.find(node => node?.props?.accessibilityLabel === text);
const plainText = node => Array.isArray(node) ? node.map(plainText).join("") :
  typeof node === "string" || typeof node === "number" ? String(node) :
    React.isValidElement(node) ? plainText(node.props.children) : "";

function hasText(node, text) {
  return plainText(node) === text || (React.isValidElement(node) &&
    React.Children.toArray(node.props.children).some(child => hasText(child, text)));
}

export const actions = (nodes, text) => nodes.filter(node => typeof node?.props?.onPress === "function" &&
  (node.props.actionLabel === text || node.props.accessibilityLabel === text || React.Children.toArray(node.props.children).some(child => hasText(child, text))));
export const action = (nodes, text) => actions(nodes, text)[0];
