import { readFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, Fragment, isValidElement } from "react";
import * as jsxRuntime from "react/jsx-runtime";
import ts from "typescript";

const pluginDir = fileURLToPath(new URL("../", import.meta.url));

export const colors = Object.fromEntries([
  "surface0", "surface1", "surface2", "border", "foreground", "foregroundMuted",
  "accent", "accentForeground", "statusSuccess", "statusWarning", "statusDanger",
].map((name) => [name, name]));

export function createRenderer(platform = "web", additionalModules = {}) {
  const modules = new Map();
  const components = new Map();
  const hostNodes = new Map();
  const focus = [];
  const animations = [];
  const clocks = [];
  const pendingEffects = [];
  let current;
  let hookIndex;

  function slot() {
    return current[hookIndex++] ??= {};
  }

  function sameDependencies(left, right) {
    return left && right?.length === left.length &&
      right.every((value, index) => Object.is(value, left[index]));
  }

  function useEffect(effect, deps) {
    const state = slot();
    if (sameDependencies(state.deps, deps)) return;
    pendingEffects.push(() => {
      state.cleanup?.();
      state.cleanup = effect();
      state.deps = deps;
    });
  }

  function useMemo(factory, deps) {
    const state = slot();
    if (!sameDependencies(state.deps, deps)) {
      state.value = factory();
      state.deps = deps;
    }
    return state.value;
  }

  const react = {
    createElement,
    useState(initial) {
      const state = slot();
      if (!("value" in state)) state.value = typeof initial === "function" ? initial() : initial;
      return [state.value, (next) => { state.value = typeof next === "function" ? next(state.value) : next; }];
    },
    useRef(initial) {
      return slot().ref ??= { current: initial };
    },
    useEffect,
    useLayoutEffect: useEffect,
    useMemo,
    useCallback: (callback, deps) => useMemo(() => callback, deps),
  };

  class Value {
    constructor(value) {
      this.value = value;
      clocks.push(this);
    }
  }

  const substitutes = {
    react,
    "react/jsx-runtime": jsxRuntime,
    "react-native": {
      View: "View", Text: "Text", TextInput: "TextInput", Pressable: "Pressable", ScrollView: "ScrollView",
      Platform: { OS: platform },
      StyleSheet: { absoluteFillObject: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } },
      Easing: { linear: (value) => value },
      Animated: {
        Value, View: "Animated.View", Text: "Animated.Text",
        modulo: (clock, modulus) => ({ interpolate: (config) => ({ clock, modulus, ...config }) }),
        timing: (clock, config) => ({ clock, config }),
        loop(timing) {
          const animation = {
            timing,
            start() { this.started = true; },
            stop() { this.stopped = true; },
          };
          animations.push(animation);
          return animation;
        },
      },
    },
    "@getpaseo/plugin/client/ui": { Icon: "Icon" },
    ...additionalModules,
  };

  function loadFile(file) {
    if (modules.has(file)) return modules.get(file).exports;
    const module = { exports: {} };
    modules.set(file, module);
    const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
      fileName: file,
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
    });
    const require = (specifier) => {
      if (Object.hasOwn(substitutes, specifier)) return substitutes[specifier];
      if (specifier.startsWith(".")) return loadFile(resolve(dirname(file), specifier));
      throw new Error(`Unsupported render dependency: ${specifier}`);
    };
    new Function("require", "module", "exports", outputText)(require, module, module.exports);
    return module.exports;
  }

  function renderNode(value, path, visited) {
    if (Array.isArray(value)) return value.flatMap((item, index) =>
      renderNode(item, `${path}.${isValidElement(item) && item.key !== null ? item.key : index}`, visited),
    );
    if (typeof value === "string" || typeof value === "number") return [value];
    if (!isValidElement(value)) return [];
    const { type, props } = value;
    if (type === Fragment) return renderNode(props.children, path, visited);
    if (typeof type === "function") {
      const position = `${path}:${type.name}:${value.key ?? ""}`;
      if (!components.has(position)) components.set(position, []);
      visited.add(position);
      current = components.get(position);
      hookIndex = 0;
      const rendered = type(props);
      return [{ type: type.name, props, children: renderNode(rendered, position, visited) }];
    }
    if (props.ref) {
      if (!hostNodes.has(path)) hostNodes.set(path, { focus: () => focus.push(type) });
      if (typeof props.ref === "function") props.ref(hostNodes.get(path));
      else props.ref.current = hostNodes.get(path);
    }
    return [{ type, props, children: renderNode(props.children, `${path}.children`, visited) }];
  }

  function cleanup(visited = new Set()) {
    for (const [path, slots] of components) {
      if (visited.has(path)) continue;
      for (const state of slots) state.cleanup?.();
      components.delete(path);
    }
  }

  return {
    focus,
    animations,
    clocks,
    load: (path) => loadFile(join(pluginDir, path)),
    render(Component, props) {
      const visited = new Set();
      const [tree] = renderNode(createElement(Component, props), "root", visited);
      cleanup(visited);
      for (const run of pendingEffects.splice(0)) run();
      return tree;
    },
    unmount: () => cleanup(),
  };
}

export function entityRef(kind, hostId, id) {
  return { kind, hostId, id, key: JSON.stringify([hostId, id]) };
}

export function fakeSnapshotSdk() {
  const state = {
    hosts: [], projects: [], workspaces: [], agents: [],
    snapshots: { project: new Map(), workspace: new Map(), agent: new Map() },
  };
  const reads = [];
  const read = (kind, ref) => {
    reads.push(ref);
    return state.snapshots[kind].get(ref.key) ?? null;
  };
  return {
    state,
    reads,
    hooks: {
      useHosts: () => state.hosts,
      useProjects: () => state.projects,
      useWorkspaces: () => state.workspaces,
      useAgents: () => state.agents,
      useProject: (ref) => read("project", ref),
      useWorkspace: (ref) => read("workspace", ref),
      useAgent: (ref) => read("agent", ref),
    },
  };
}

export function flattenStyle(style) {
  return Array.isArray(style) ? Object.assign({}, ...style.map(flattenStyle)) : style ?? {};
}

export function findAll(tree, predicate) {
  if (typeof tree !== "object" || tree === null) return [];
  return [...(predicate(tree) ? [tree] : []), ...tree.children.flatMap((child) => findAll(child, predicate))];
}

export function textOf(node) {
  return typeof node === "object" ? node.children.map(textOf).join("") : String(node);
}

export function keyEvent(key) {
  return {
    key,
    nativeEvent: { key },
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.propagationStopped = true; },
  };
}
