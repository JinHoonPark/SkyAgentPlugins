import assert from "node:assert/strict";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build, transform } from "esbuild";
import { segmentAnswer } from "../shared/segment.ts";
import { replyLayout, replyMessageId } from "../shared/answer.ts";
import { compileExpressBlock, validateBlock } from "../shared/validate.ts";
import { expressCases } from "./fixtures/express.mjs";

const target = "es2020";
const supported = { "async-await": false };
// Keep this host-provided module list in step with the Paseo client bundler.
const external = [
  "@getpaseo/plugin", "@getpaseo/plugin/client", "@getpaseo/plugin/client/ui",
  "@getpaseo/plugin/client/react-native", "@getpaseo/plugin/server", "@getpaseo/plugin/server/provider",
  "@getpaseo/plugin/server/usage", "@getpaseo/plugin/server/acp", "@tanstack/react-query",
  "react", "react/jsx-runtime", "react-native", "zod",
];
const entry = fileURLToPath(new URL("./fixtures/express-client-entry.ts", import.meta.url));
const { outputFiles } = await build({
  entryPoints: [entry], bundle: true, write: false, format: "cjs",
  jsx: "automatic", loader: { ".svg": "text" }, platform: "neutral", target,
  mainFields: ["module", "main"], supported, treeShaking: true, external,
});
const { code } = await transform(outputFiles[0].text.replaceAll("get: () => from[key]", "value: from[key]"), {
  minifyWhitespace: true, minifySyntax: true, minifyIdentifiers: false, target, supported, charset: "ascii", legalComments: "inline",
});

const wrapper = "(function(require) {\nconst module = { exports: {} };\nconst exports = module.exports;\n" +
  code + "\nreturn module.exports;\n})";
const require = createRequire(import.meta.url);
const pass = value => value;
const hostSubstitute = new Proxy({}, {
  get: (_target, key) => key === "__esModule" ? true : key === "default" ? hostSubstitute : pass,
});
const context = vm.createContext({ console, URL, TextEncoder, TextDecoder, queueMicrotask, setTimeout, clearTimeout });
const client = vm.runInContext(wrapper, context)(name => {
  if (name === "zod") return require("zod");
  assert.ok(external.includes(name), "Unexpected external module: " + name);
  return hostSubstitute;
});
assert.equal(typeof client.default, "function");
const transformers = new Map();
const renderers = new Map();
const removeContribution = client.default({
  addTimelineTransformer(options) { transformers.set(options.query.itemType, options.transform); return () => {}; },
  addTimelineRenderer(options) { renderers.set(options.kind, options); return () => {}; },
  addSettingsScreen() { return () => {}; },
});

const node = { segmentAnswer, compileExpressBlock, validateBlock };
function run(runtime, text, previous) {
  const [block] = runtime.segmentAnswer(text).filter(item => item.kind === "block");
  assert.ok(block);
  const known = new Map();
  if (previous) {
    const [before] = runtime.segmentAnswer(previous);
    const initial = runtime.validateBlock(before, known);
    assert.equal(initial.kind, "create", JSON.stringify(initial.errors));
    known.set(initial.id, initial.surface);
  }
  const validation = runtime.validateBlock(block, known);
  const messages = validation.kind === "error" ? undefined : runtime.compileExpressBlock(block.body);
  return JSON.parse(JSON.stringify({ validation, messages }));
}

const cases = expressCases();
try {
  for (const { name, source, previous } of cases) {
    const row = transformers.get("assistant_message")({ item: { type: "assistant_message", messageId: "parity", text: source }, phase: "complete" });
    assert.ok(row?.items.length, name);
    assert.deepEqual(run(client, source, previous), run(node, source, previous), name);
  }
  const rows = [{ label: "검토", answers: ["반영"] }];
  const text = "검토 → 반영";
  const item = { type: "user_message", clientMessageId: replyMessageId("parity", "id", replyLayout(rows, undefined, text)), text };
  const [replacement] = transformers.get("user_message")({ item, phase: "complete" }).items;
  const renderer = renderers.get(replacement.kind);
  assert.equal(renderer.version, replacement.version);
  assert.equal(JSON.stringify(renderer.schema.parse(replacement.data).rows), JSON.stringify(rows));
} finally {
  removeContribution();
}
console.log(JSON.stringify({ samples: cases.length, differences: 0 }));
