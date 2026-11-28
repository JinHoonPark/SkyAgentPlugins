import assert from "node:assert/strict";
import test from "node:test";
import { ExpressCompiler } from "../shared/vendor/a2ui-express.js";
import { expressBlock, expressSamples } from "./fixtures/express.mjs";

async function observeCompiler(t, transform = body => body) {
  const compile = ExpressCompiler.prototype.compile;
  const calls = new Map();
  ExpressCompiler.prototype.compile = function (body, ...args) {
    calls.set(body, (calls.get(body) ?? 0) + 1);
    return compile.call(this, transform(body), ...args);
  };
  t.after(() => { ExpressCompiler.prototype.compile = compile; });
  const { validateBlock, compileExpressBlock } = await import("../shared/validate.ts?" + encodeURIComponent(t.name));
  return { calls, validateBlock, compileExpressBlock };
}

test("cache hits preserve successful and failed validation without sharing mutable results", async t => {
  const { calls, validateBlock, compileExpressBlock } = await observeCompiler(t);
  const valid = expressBlock(expressSamples.check);
  const first = validateBlock(valid, new Map());
  const expected = structuredClone(first);
  assert.equal(first.kind, "create");
  first.surface.data.scope.push("changed");
  first.surface.components[0].options[0].label = "changed";
  const messages = compileExpressBlock(valid.body);
  assert.throws(() => { messages[0].createSurface.components[0].options[0].label = "changed"; }, TypeError);
  assert.deepEqual(validateBlock(valid, new Map()), expected);
  assert.equal(calls.get(valid.body), 1);

  const invalid = expressBlock(expressSamples.unknownProperty);
  const rejected = validateBlock(invalid, new Map());
  assert.equal(rejected.kind, "error");
  const originalError = { ...rejected.errors[0] };
  rejected.errors[0].path = "changed";
  assert.deepEqual(validateBlock(invalid, new Map()), { kind: "error", errors: [originalError] });
  assert.deepEqual(validateBlock({ ...invalid, ordinal: 2 }, new Map()),
    { kind: "error", errors: [{ ...originalError, ordinal: 2 }] });
  assert.equal(calls.get(invalid.body), 1);

  const update = expressBlock(expressSamples.update);
  assert.equal(validateBlock(update, new Map()).kind, "error");
  assert.equal(validateBlock(update, new Map([[expected.id, expected.surface]])).kind, "update");
  assert.equal(calls.get(update.body), 1);
});

test("1,000-entry limit evicts the least recently used source and recompiles it", async t => {
  const { calls, validateBlock } = await observeCompiler(t);
  const source = index => expressBlock(expressSamples.create + "\n// cache-entry " + index);
  const first = source(0);
  const second = source(1);
  const original = validateBlock(second, new Map());
  validateBlock(first, new Map());
  for (let index = 2; index < 1_000; index++) validateBlock(source(index), new Map());
  // Touch the second entry before adding a new one, so the first is evicted instead.
  assert.deepEqual(validateBlock(second, new Map()), original);
  assert.equal(calls.get(second.body), 1);
  validateBlock(source(1_000), new Map());
  assert.deepEqual(validateBlock(second, new Map()), original);
  assert.equal(calls.get(second.body), 1);
  assert.deepEqual(validateBlock(first, new Map()), original);
  assert.equal(calls.get(first.body), 2);
});

test("8 MiB counts UTF-8 source bytes and evicts the least recently used source", async t => {
  // The compiler spy uses a fixed valid program so this test exercises the key budget
  // without making the vendor parser process mebibytes of filler.
  const { calls, validateBlock } = await observeCompiler(t, () => expressSamples.create);
  const limit = 8 * 1024 * 1024;
  const base = expressBlock(expressSamples.create);
  const padding = "한".repeat(Math.floor((limit / 2 - 1) / 3));
  const sized = suffix => ({ ...base, body: padding + suffix });
  const first = sized("a");
  const second = sized("b");
  assert.equal(Buffer.byteLength(first.body), limit / 2);
  assert.equal(Buffer.byteLength(second.body), limit / 2);
  const original = validateBlock(first, new Map());
  validateBlock(second, new Map());
  assert.deepEqual(validateBlock(first, new Map()), original);
  assert.equal(calls.get(first.body), 1);
  assert.equal(calls.get(second.body), 1);

  assert.deepEqual(validateBlock(base, new Map()), original);
  assert.deepEqual(validateBlock(first, new Map()), original);
  assert.equal(calls.get(first.body), 1);
  assert.deepEqual(validateBlock(second, new Map()), original);
  assert.equal(calls.get(second.body), 2);

  const oversized = { ...base, body: first.body + second.body + "!" };
  assert.equal(Buffer.byteLength(oversized.body), limit + 1);
  assert.deepEqual(validateBlock(oversized, new Map()), original);
  assert.deepEqual(validateBlock(oversized, new Map()), original);
  assert.equal(calls.get(oversized.body), 2);
  assert.deepEqual(validateBlock(first, new Map()), original);
  assert.equal(calls.get(first.body), 1);
});
