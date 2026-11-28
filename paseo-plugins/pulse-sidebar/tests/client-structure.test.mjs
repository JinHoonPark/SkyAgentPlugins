import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));

function sourceFiles(directory) {
  return readdirSync(join(root, directory), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(?:[cm]?[jt]s|[jt]sx)$/.test(entry.name))
    .map((entry) => {
      const path = join(entry.parentPath, entry.name);
      return ts.createSourceFile(relative(root, path), readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
    });
}

const client = sourceFiles("client");
const shared = sourceFiles("shared");

function nodes(node) {
  const all = [node];
  function visit(child) {
    all.push(child);
    ts.forEachChild(child, visit);
  }
  ts.forEachChild(node, visit);
  return all;
}

function moduleSpecifiers(source) {
  const modules = [];
  for (const node of nodes(source)) {
    let specifier;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) specifier = node.moduleSpecifier;
    if (ts.isExternalModuleReference(node)) specifier = node.expression;
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) specifier = node.argument.literal;
    if (ts.isCallExpression(node) && (
      node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText(source) === "require"
    )) specifier = node.arguments[0];
    if (specifier && ts.isStringLiteralLike(specifier)) modules.push(specifier.text);
  }
  return modules;
}

function importers(fileName) {
  return client.filter((source) => moduleSpecifiers(source).some((name) => (
    name.startsWith(".") && resolve(root, dirname(source.fileName), name) === resolve(root, fileName)
  ))).map((source) => source.fileName);
}

test("AC26: client and shared sources have no type bypass or context-menu handler", () => {
  for (const file of [...client, ...shared]) {
    assert.doesNotMatch(file.text, /@ts-(?:ignore|expect-error)|\bonContextMenu\b/, file.fileName);
    for (const node of nodes(file)) {
      if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) {
        assert.notEqual(node.type.kind, ts.SyntaxKind.AnyKeyword, file.fileName);
      }
    }
  }
});

test("AC27: one public shimmer module chooses web or native; web styles stay in the web implementation", () => {
  const entryName = "client/motion/shimmer.tsx";
  const webName = "client/motion/shimmer-web.tsx";
  const nativeName = "client/motion/shimmer-native.tsx";
  const motion = client.filter((file) => file.fileName.startsWith("client/motion/"));
  const platformUsers = motion.flatMap((file) =>
    [...file.text.matchAll(/\bPlatform\s*\.\s*OS\b/g)].map(() => file.fileName),
  );
  assert.deepEqual(platformUsers, [entryName]);

  const entry = client.find((source) => source.fileName === entryName);
  assert.match(entry.text, /export function Shimmer\b/);
  assert.match(entry.text, /Platform\.OS === "web"\s*\?\s*<WebShimmer\b[^>]*>\s*:\s*<NativeShimmer\b/);
  assert.deepEqual(importers(webName), [entryName]);
  assert.deepEqual(importers(nativeName), [entryName]);
  assert.ok(importers(entryName).includes("client/components/highlighted-name.tsx"));

  const web = client.find((source) => source.fileName === webName);
  for (const property of ["backgroundClip", "WebkitBackgroundClip", "backgroundImage"]) {
    assert.ok(web.text.includes(property), property);
    for (const source of [...client, ...shared]) {
      if (source !== web) assert.ok(!source.text.includes(property), source.fileName);
    }
  }
});

function numericProduct(node) {
  if (ts.isNumericLiteral(node)) return Number(node.text.replaceAll("_", ""));
  if (ts.isParenthesizedExpression(node)) return numericProduct(node.expression);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AsteriskToken) {
    return numericProduct(node.left) * numericProduct(node.right);
  }
  return NaN;
}

test("AC34: the 72-hour constant is unique and the four rows are separate components", () => {
  const windows = [...client, ...shared].flatMap((file) => nodes(file)
    .filter((node) => ts.isVariableDeclaration(node) && node.initializer &&
      numericProduct(node.initializer) === 259_200_000)
    .map((node) => [file.fileName, node.name.getText(file)]));
  assert.deepEqual(windows, [["shared/model/activity.ts", "ACTIVE_WINDOW_MS"]]);

  for (const [fileName, component] of [
    ["host-row.tsx", "HostRow"], ["group-row.tsx", "GroupRow"],
    ["project-row.tsx", "ProjectRow"], ["workspace-row.tsx", "WorkspaceRow"],
  ]) {
    const file = client.find((source) => basename(source.fileName) === fileName);
    assert.ok(file);
    const declared = file.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === component);
    assert.ok(declared?.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword), component);
    assert.ok(importers(file.fileName).includes("client/components/sidebar-content.tsx"), component);
  }
});

test("client uses only the allowed external modules and presentation reaches Paseo UI only", () => {
  const allowed = new Set([
    "react", "react/jsx-runtime", "react-native", "@getpaseo/plugin", "@getpaseo/plugin/client",
    "@getpaseo/plugin/client/ui", "@getpaseo/plugin/client/react-native", "@tanstack/react-query", "zod",
  ]);
  for (const file of client) {
    for (const specifier of moduleSpecifiers(file)) {
      if (specifier.startsWith(".")) continue;
      assert.ok(allowed.has(specifier), `${file.fileName} imports ${specifier}`);
      if (/^client\/(?:components|motion)\//.test(file.fileName) && specifier.startsWith("@getpaseo/")) {
        assert.equal(specifier, "@getpaseo/plugin/client/ui", file.fileName);
      }
    }
  }
});
