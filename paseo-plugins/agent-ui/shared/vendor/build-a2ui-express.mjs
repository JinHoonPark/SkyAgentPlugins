import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { moduleStubs, stateStubs, stubSource } from "./express-stubs.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const outfile = "shared/vendor/a2ui-express.js";
const stateDir = "node_modules/@a2ui/web_core/src/state/";
const empty = new Set(["fs", "path"]);
// Use the original string for token slices when code point and UTF-16 indices agree.
// Supplementary characters still use the upstream code point range conversion.
function optimizeCharStream(source) {
  const original = [
    "    const codePoints = [];",
    "    for (const char of input) {",
    "      codePoints.push(char.codePointAt(0));",
    "    }",
    "    this.data = new Uint32Array(codePoints);",
  ].join("\n");
  const constructor = [
    "    const codePoints = new Uint32Array(input.length);",
    "    let size = 0;",
    "    for (let index = 0; index < input.length; index++) {",
    "      const code = input.codePointAt(index);",
    "      codePoints[size++] = code;",
    "      if (code >= 0x10000) index++;",
    "    }",
    "    this.data = codePoints.subarray(0, size);",
    "    this.directText = size === input.length ? input : undefined;",
  ].join("\n");
  const range = "  stringFromRange(start, stop) {\n    const data = this.data.slice(start, stop);";
  assert.ok(source.includes(original) && source.includes(range), "antlr4ng CharStream changed");
  return source.replace(original, constructor).replace(range,
    "  stringFromRange(start, stop) {\n" +
    "    if (this.directText !== undefined) return this.directText.slice(start, stop);\n" +
    "    const data = this.data.slice(start, stop);");
}

const { metafile, outputFiles } = await build({
  absWorkingDir: root,
  entryPoints: ["shared/vendor/a2ui-express.entry.ts"],
  outfile,
  bundle: true,
  format: "esm",
  platform: "neutral",
  target: "es2020",
  mainFields: ["module", "main"],
  conditions: ["import", "default"],
  minify: true,
  metafile: true,
  write: false,
  plugins: [{
    name: "express-compiler-only",
    setup(plugin) {
      plugin.onLoad({ filter: /[\\/]antlr4ng[\\/]dist[\\/]index\.mjs$/ }, ({ path }) => ({
        contents: optimizeCharStream(readFileSync(path, "utf8").replaceAll("\r\n", "\n")),
      }));
      plugin.onResolve({ filter: /.*/ }, ({ path, resolveDir }) => {
        const key = path.startsWith(".")
          ? relative(root, resolve(resolveDir, path)).replaceAll("\\", "/")
          : path;
        if (empty.has(key) || Object.hasOwn(moduleStubs, key)) return { path: key, namespace: "stub" };
        const state = key.startsWith(stateDir) && key.slice(stateDir.length).replace(/\.js$/, "");
        if (state && Object.hasOwn(stateStubs, state)) return { path: state, namespace: "state-stub" };
      });
      plugin.onLoad({ filter: /.*/, namespace: "stub" }, ({ path }) => ({
        contents: empty.has(path) ? "" : stubSource(path, moduleStubs[path]),
      }));
      plugin.onLoad({ filter: /.*/, namespace: "state-stub" }, ({ path }) => ({
        contents: stubSource(path, stateStubs[path]),
      }));
    },
  }],
});

const emitted = metafile.outputs[outfile];
assert.deepEqual(emitted.imports, []);
assert.ok(Object.keys(metafile.inputs).every(file => !isAbsolute(file) && !file.startsWith("../")));
assert.ok(outputFiles[0].contents.length <= 614_400);
writeFileSync(resolve(root, outfile), outputFiles[0].contents);
console.log(JSON.stringify({ bytes: emitted.bytes, imports: emitted.imports, inputs: emitted.inputs }));
