import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, sep } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expressFence, expressSamples } from "./fixtures/express.mjs";

test("loads the server and Express validator from a copy without dependencies", t => {
  const source = fileURLToPath(new URL("../", import.meta.url));
  const copy = mkdtempSync(join(tmpdir(), "agent-ui-express-load-"));
  t.diagnostic(copy);
  cpSync(source, copy, { recursive: true, filter: path => basename(path) !== "node_modules" });
  assert.ok(!readdirSync(copy, { recursive: true }).some(path => path.split(sep).includes("node_modules")));
  assert.equal(existsSync(join(copy, "shared/vendor/a2ui-express.js")), true);
  const readJson = name => JSON.parse(readFileSync(join(copy, name), "utf8"));
  assert.equal(Object.hasOwn(readJson("package.json"), "dependencies"), false);
  assert.equal(Object.hasOwn(readJson("paseo-plugin.json"), "build"), false);
  const loader = fileURLToPath(new URL("./fixtures/paseo-host-loader.mjs", import.meta.url));
  const run = spawnSync(process.execPath, [loader, copy, "validate", expressFence(expressSamples.create)], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  const result = JSON.parse(run.stdout);
  assert.equal(result.entry, pathToFileURL(join(copy, "index.server.ts")).href);
  assert.equal(result.validation, pathToFileURL(join(copy, "shared/validate.ts")).href);
  assert.deepEqual(result.hostImports, ["@getpaseo/plugin", "zod"]);
  assert.equal(result.checked.id, "main");
  assert.equal(result.checked.surface.components[0].text, "안녕");
});
