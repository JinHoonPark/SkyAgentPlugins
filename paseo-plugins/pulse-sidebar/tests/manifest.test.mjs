import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("AC1: manifest identity, Paseo requirement and SDK pins", () => {
  const manifest = JSON.parse(readFileSync(new URL("../paseo-plugin.json", import.meta.url), "utf8"));
  const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

  assert.equal(manifest.id, "pulse-sidebar");
  assert.equal(manifest.name, "펄스 사이드바");
  assert.equal(manifest.requirements.paseo, ">=0.18.0");
  assert.equal(packageJson.devDependencies["@getpaseo/plugin"], "0.18.0");
  assert.equal(packageJson.devDependencies["@getpaseo/client"], "0.18.0");
});
