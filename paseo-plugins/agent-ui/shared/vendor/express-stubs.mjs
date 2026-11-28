export const moduleStubs = {
  lit: ["css", "html", "LitElement", "nothing", "noChange"],
  "lit-html": [],
  "@lit/reactive-element": [],
  "@lit/context": ["consume", "createContext"],
  "zod-to-json-schema": ["ignoreOverride", "parseDef", "zodToJsonSchema"],
  "validate-color": [],
  "@preact/signals-core": ["signal", "computed", "effect", "batch", "Computed"],
};

export const stateStubs = {
  "data-model": ["DataModel", "MAX_ARRAY_INDEX"],
  "resolve-surface-catalog": ["resolveSurfaceCatalog"],
  "surface-components-model": ["SurfaceComponentsModel"],
  "surface-model": ["SurfaceModel"],
  "surface-group-model": ["SurfaceGroupModel"],
  "component-model": ["ComponentModel"],
  "component-graph-bound": ["ComponentGraphBound", "ComponentsWatcher"],
  "validation-helpers": ["recordComponentGraphBound", "validateComponentGraph"],
  index: ["SurfaceModel", "SurfaceGroupModel", "SurfaceComponentsModel", "ComponentModel", "MAX_ARRAY_INDEX", "DataModel"],
};

export function stubSource(path, names) {
  return ["default", ...names].map((name, index) =>
    `function stub${index}() { throw new Error(${JSON.stringify(`Express compiler reached unavailable module: ${path}#${name}`)}); } export { stub${index} as ${name} };`
  ).join("\n");
}
