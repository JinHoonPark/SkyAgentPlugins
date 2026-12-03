import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { segmentAnswer } from "../shared/segment.ts";
import { replayTimeline } from "../shared/timeline.ts";
import { validateBlock } from "../shared/validate.ts";
import { agentUiCatalogId } from "../shared/a2ui.ts";
import { entry, fenced } from "./fixtures/a2ui.mjs";
import { expressCases, expressFence } from "./fixtures/express.mjs";
import { exampleCardTitles, legacyExamples } from "./fixtures/instructions-1.1.0.mjs";

const pkg = fileURLToPath(new URL("../", import.meta.url));
const script = fileURLToPath(import.meta.url);
const loader = fileURLToPath(new URL("./fixtures/paseo-host-loader.mjs", import.meta.url));
const bundle = new URL("../shared/vendor/a2ui-express.js", import.meta.url);
const results = { node: process.version, commands: [], thresholds: {
  blockMedianMs: 5, blockP95Ms: 20, replayRatio: 3, replayMs: 1000, bundleBytes: 614_400, importIncreaseMs: 300,
} };

function run(cwd, command, program, args) {
  const run = spawnSync(program, args, { cwd, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  results.commands.push({ cwd, command, exitCode: run.status, ...(run.error ? { error: String(run.error) } : {}) });
  if (run.status !== 0) console.error(command + "\n" + (run.stderr || run.stdout || run.error));
  else console.log(command + " — 0");
  return run;
}
const node = (cwd, ...args) => run(cwd, ["node", ...args.map(arg => /\s/.test(arg) ? JSON.stringify(arg) : arg)].join(" "), process.execPath, args);
const npm = (...args) => process.platform === "win32"
  ? run(pkg, "npm " + args.join(" "), process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", "npm " + args.join(" ")])
  : run(pkg, "npm " + args.join(" "), "npm", args);
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const median = values => {
  const ordered = values.slice().sort((a, b) => a - b);
  const index = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[index] : (ordered[index - 1] + ordered[index]) / 2;
};
const p95 = values => values.slice().sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];
const measure = callback => {
  const start = performance.now();
  const value = callback();
  return { elapsed: performance.now() - start, value };
};
const estimate = value => {
  const all = Array.from(value);
  const hangul = all.filter(char => /\p{Script=Hangul}/u.test(char)).length;
  return Math.round(hangul / 1.5 + (all.length - hangul) / 4);
};

function measureBlock({ name, source, previous }, sampleIndex) {
  const [block] = segmentAnswer(source);
  const known = new Map();
  if (previous) {
    const [before] = segmentAnswer(previous);
    const initial = validateBlock(before, known);
    assert.equal(initial.kind, "create");
    known.set(initial.id, initial.surface);
  }
  const times = [];
  let outcome;
  for (let index = 0; index < 1000; index++) {
    // Use a unique comment so every timed invocation includes compilation.
    const uncached = { ...block, body: block.body + "// benchmark " + sampleIndex + "-" + index + "\n" };
    const { elapsed, value } = measure(() => validateBlock(uncached, known));
    outcome ??= value.kind;
    assert.equal(value.kind, outcome);
    times.push(elapsed);
  }
  const medianMs = median(times);
  const p95Ms = p95(times);
  return { name, outcome, count: times.length, cache: "miss", medianMs, p95Ms,
    passed: medianMs <= results.thresholds.blockMedianMs && p95Ms <= results.thresholds.blockP95Ms };
}

function replayFixtures(cases) {
  const template = [{ version: "1.0", createSurface: {
    surfaceId: "member-list", catalogId: agentUiCatalogId, dataModel: { members: [{ name: "가람" }, { name: "다온" }] },
    components: [
      { id: "root", component: "Column", children: { path: "/members", componentId: "member" } },
      { id: "member", component: "Text", text: { "@path": "name" } },
    ],
  } }];
  const jsonExamples = [...legacyExamples, template];
  // Replay only the examples with a matching JSON fixture.
  const examples = cases.filter(({ name }) => /^a2ui-example-/.test(name)).slice(0, jsonExamples.length);
  assert.equal(examples.length, jsonExamples.length);
  const express = [];
  const json = [];
  for (let index = 0; index < 200; index++) {
    const exampleIndex = index % examples.length;
    const surfaceId = "bench-" + index;
    const [block] = segmentAnswer(examples[exampleIndex].source);
    const body = block.body.replace(/^surface\("[^"]+"\)/, `surface("${surfaceId}")`);
    express.push(entry(index + 1, "assistant_message", expressFence(body)));
    const messages = jsonExamples[exampleIndex].map(message =>
      ({ ...message, createSurface: { ...message.createSurface, surfaceId, catalogId: agentUiCatalogId,
        components: message.createSurface.components.map(part =>
          Object.hasOwn(exampleCardTitles, part.component) ? { ...part, title: exampleCardTitles[part.component] } : part),
      } }));
    json.push(entry(index + 1, "assistant_message", fenced(messages)));
  }
  return { express, json };
}

function measureReplayWorker(format) {
  assert.ok(format === "express" || format === "json");
  const entries = replayFixtures(expressCases())[format];
  const elapsed = [];
  for (let index = 0; index < 11; index++) {
    const sample = measure(() => replayTimeline(entries));
    assert.equal(sample.value.surfaces.size, 200);
    elapsed.push(sample.elapsed);
  }
  const [firstMs, ...repeatMs] = elapsed;
  console.log(JSON.stringify({ firstMs, repeatMs, repeatMedianMs: median(repeatMs) }));
}

function measureReplay(cases) {
  const { json, express } = replayFixtures(cases);
  const expected = replayTimeline(json);
  const actual = replayTimeline(express);
  assert.equal(actual.surfaces.size, 200);
  for (const key of ["surfaces", "versions", "creationKeys", "questionVersions", "deletedIds"]) {
    assert.deepEqual(actual[key], expected[key], key);
  }
  const blockResults = timeline => timeline.answers.map(answer => answer.blocks.map(block => block.result));
  assert.deepEqual(blockResults(actual), blockResults(expected));

  const samples = { express: [], json: [] };
  for (let index = 0; index < 10; index++) {
    const formats = index % 2 === 0 ? ["express", "json"] : ["json", "express"];
    for (const format of formats) {
      const worker = node(pkg, script, "--replay-worker", format);
      assert.equal(worker.status, 0, worker.stderr);
      samples[format].push(JSON.parse(worker.stdout));
    }
  }
  const expressFirstMs = median(samples.express.map(sample => sample.firstMs));
  const jsonFirstMs = median(samples.json.map(sample => sample.firstMs));
  const expressHitMs = median(samples.express.map(sample => sample.repeatMedianMs));
  const jsonRepeatMs = median(samples.json.map(sample => sample.repeatMedianMs));
  const ratio = expressHitMs / jsonRepeatMs;
  return { count: express.length, processesPerFormat: 10, repeatsPerProcess: 10, equivalent: true,
    expressFirstMs, jsonFirstMs, expressHitMs, jsonRepeatMs, ratio, samples,
    passed: ratio <= results.thresholds.replayRatio && expressFirstMs <= results.thresholds.replayMs };
}

function readProbe(path, mode) {
  const probe = node(pkg, loader, path, mode);
  assert.equal(probe.status, 0, probe.stderr);
  const state = JSON.parse(probe.stdout);
  assert.deepEqual(state.hostImports, ["@getpaseo/plugin", "zod"]);
  return state;
}

function main(baseline, output) {
  assert.equal(JSON.parse(readFileSync(resolve(baseline, "package.json"), "utf8")).version, "1.1.0");
  const tests = npm("test");
  results.testSummary = tests.stdout?.split(/\r?\n/).filter(line => /^# (tests|pass|fail|duration_ms) /.test(line));
  results.loadCopies = tests.stdout?.split(/\r?\n/).filter(line => /^# .*agent-ui-express-load-/.test(line))
    .map(line => line.slice(2));
  npm("run", "typecheck");
  const before = readFileSync(bundle);
  npm("run", "vendor:a2ui-express");
  const after = readFileSync(bundle);
  results.bundle = { sha256Before: hash(before), sha256After: hash(after), bytes: after.length,
    passed: before.equals(after) && after.length <= results.thresholds.bundleBytes };
  const parity = node(pkg, "tests/express-client-parity.mjs");
  if (parity.status === 0) results.parity = JSON.parse(parity.stdout);

  const cases = expressCases();
  results.blocks = cases.map(measureBlock);
  results.replay = measureReplay(cases);
  const currentCopy = mkdtempSync(join(dirname(output), "current-"));
  cpSync(pkg, currentCopy, { recursive: true, filter: path => basename(path) !== "node_modules" });
  results.currentCopy = currentCopy;
  const legacy = [];
  const current = [];
  for (let index = 0; index < 10; index++) {
    legacy.push(readProbe(baseline, "import").milliseconds);
    current.push(readProbe(currentCopy, "import").milliseconds);
  }
  const legacyMedian = median(legacy);
  const currentMedian = median(current);
  const increaseMs = currentMedian - legacyMedian;
  results.serverImport = { legacy, current, legacyMedian, currentMedian, increaseMs,
    passed: increaseMs <= results.thresholds.importIncreaseMs };
  const oldPrompt = readProbe(baseline, "instructions").instructions.map(estimate);
  const newPrompt = readProbe(currentCopy, "instructions").instructions.map(estimate);
  results.tokens = ["off", "on"].map((mode, index) => ({ mode, legacy: oldPrompt[index], current: newPrompt[index],
    passed: newPrompt[index] <= oldPrompt[index] }));
}

const [baselineArg, outputArg] = process.argv.slice(2);
if (baselineArg === "--replay-worker") {
  measureReplayWorker(outputArg);
} else {
  assert.ok(baselineArg && outputArg, "Usage: node tests/measure-express.mjs <1.1.0 package> <results.json>");
  const baseline = resolve(baselineArg);
  const output = resolve(outputArg);
  results.baseline = baseline;
  try {
    main(baseline, output);
    results.passed = results.commands.every(command => command.exitCode === 0) &&
      results.bundle.passed && results.replay.passed && results.serverImport.passed &&
      results.blocks.every(sample => sample.passed) && results.tokens.every(mode => mode.passed);
  } catch (error) {
    results.error = String(error.stack ?? error);
    console.error(results.error);
    results.passed = false;
  }
  const replay = results.replay && { ...results.replay, samples: undefined };
  const measured = { ...results, commands: undefined, blocks: undefined, replay };
  console.log(JSON.stringify(measured, null, 2));
  console.log("결과 파일 " + output);
  results.commands.push({ cwd: pkg, command: `node tests/measure-express.mjs "${baseline}" "${output}"`, exitCode: results.passed ? 0 : 1 });
  writeFileSync(output, JSON.stringify(results, null, 2) + "\n");
  process.exitCode = results.passed ? 0 : 1;
}
