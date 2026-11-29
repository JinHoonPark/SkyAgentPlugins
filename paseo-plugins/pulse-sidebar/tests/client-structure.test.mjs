import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));

function sourceFiles(directory) {
  const sources = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory() && !["node_modules", "tests"].includes(entry.name)) {
      sources.push(...sourceFiles(path));
    }
    if (entry.isFile() && /\.(?:[cm]?[jt]s|[jt]sx)$/.test(entry.name)) {
      const fileName = relative(root, path).split(sep).join("/");
      sources.push(ts.createSourceFile(fileName, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true));
    }
  }
  return sources;
}

const sources = sourceFiles(root);
const client = sources.filter(({ fileName }) => fileName.startsWith("client/"));
const shared = sources.filter(({ fileName }) => fileName.startsWith("shared/"));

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
  return sources.filter((source) => moduleSpecifiers(source).some((name) => (
    name.startsWith(".") && resolve(root, dirname(source.fileName), name) === resolve(root, fileName)
  ))).map((source) => source.fileName);
}

test("AC26: implementation sources have no type bypass or context-menu handler", () => {
  for (const file of sources) {
    assert.doesNotMatch(file.text, /@ts-(?:ignore|expect-error)|\bas\s+any\b|\bonContextMenu\b/, file.fileName);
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
    for (const source of sources) {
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

test("AC6: all implementation modules use only the supported external imports", () => {
  const allowed = new Set([
    "react", "react/jsx-runtime", "react-native", "@getpaseo/plugin", "@getpaseo/plugin/client",
    "@getpaseo/plugin/client/ui", "@getpaseo/plugin/client/react-native", "@tanstack/react-query", "zod",
  ]);
  for (const file of sources) {
    for (const specifier of moduleSpecifiers(file)) {
      if (specifier.startsWith(".")) continue;
      assert.ok(allowed.has(specifier), `${file.fileName} imports ${specifier}`);
    }
  }
});

test("AC31: Paseo data APIs stay in the entry, data or actions layers", () => {
  const apiLayer = /^(?:index\.client\.tsx$|client\/(?:data|actions)\/)/;
  for (const file of sources) {
    for (const specifier of moduleSpecifiers(file)) {
      if (specifier === "@getpaseo/plugin/client") assert.match(file.fileName, apiLayer);
      if (/^client\/(?:components|motion)\//.test(file.fileName) && specifier.startsWith("@getpaseo/")) {
        assert.equal(specifier, "@getpaseo/plugin/client/ui", file.fileName);
      }
    }
  }
});

function propertyName(node) {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
    return node.argumentExpression.text;
  }
}

function propertyValue(object, name) {
  return object.properties.find((item) =>
    ts.isPropertyAssignment(item) &&
    (ts.isIdentifier(item.name) || ts.isStringLiteralLike(item.name)) &&
    item.name.text === name,
  )?.initializer;
}

test("AC2: checks all source entry points in strict no-emit mode against the pinned SDK", () => {
  const configPath = join(root, "tsconfig.json");
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  assert.equal(config.error, undefined);
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root, undefined, configPath);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.options.strict, true);
  assert.equal(parsed.options.noEmit, true);

  const program = ts.createProgram(parsed.fileNames, parsed.options);
  assert.ok(program.getRootFileNames().some((fileName) =>
    resolve(fileName) === join(root, "index.client.tsx"),
  ));
  const sdkRoot = join(root, "node_modules", "@getpaseo", "plugin");
  const sdk = JSON.parse(readFileSync(join(sdkRoot, "package.json"), "utf8"));
  assert.equal(sdk.version, "0.18.0");
  assert.ok(program.getSourceFile(join(sdkRoot, "dist", "client", "index.d.ts")));
  for (const source of sources) {
    assert.ok(program.getSourceFile(join(root, source.fileName)), source.fileName);
  }
  const diagnostics = ts.getPreEmitDiagnostics(program);
  assert.equal(diagnostics.length, 0, ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCanonicalFileName: (name) => name,
    getCurrentDirectory: () => root,
    getNewLine: () => "\n",
  }));
});

test("AC3: the single sidebar registration has the requested ID and title and no server entry", () => {
  const registrations = sources.flatMap((file) => nodes(file)
    .filter((node) => ts.isCallExpression(node) && propertyName(node.expression) === "addSidebarView")
    .map((call) => ({ file, call })));
  assert.equal(registrations.length, 1);
  const [{ file, call }] = registrations;
  assert.equal(file.fileName, "index.client.tsx");
  const [definition] = call.arguments;
  assert.ok(ts.isObjectLiteralExpression(definition));
  assert.equal(propertyValue(definition, "id")?.text, "pulse-sidebar");
  assert.equal(propertyValue(definition, "title")?.text, "펄스 사이드바");
  assert.ok(sources.every(({ fileName }) => !/^index\.server\./.test(fileName)));
});

test("AC4: the client and shared layers use RN surfaces and contain no DOM or CSS constructs", () => {
  for (const source of [...client, ...shared]) {
    assert.doesNotMatch(source.text, /\bclassName\b|\b(?:document|window)\s*(?:\?\.|\.|\[)|@keyframes\b/, source.fileName);
    for (const node of nodes(source)) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        assert.doesNotMatch(node.tagName.getText(source), /^[a-z]/, source.fileName);
      }
    }
  }
});

test("AC5: fixed colors live in one file and only getRunningColor reads the optional running token", () => {
  const theme = sources.find(({ fileName }) => fileName === "client/theme.ts");
  const colors = sources.find(({ fileName }) => fileName === "shared/colors.ts");
  const resolver = theme.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === "getRunningColor");
  const colorLiteral = /#[0-9a-f]{3,8}\b|\brgba?\(/gi;
  const fixedColors = [
    "#5caaf6", "#4F46E5", "#7C3AED", "#A21CAF", "#BE185D",
    "#0F766E", "#0E7490", "#475569", "#9A3412", "#FFFFFF",
  ];
  assert.match(resolver.getText(theme), /typeof colors\.statusDotRunning === "string"\s*\?\s*colors\.statusDotRunning\s*:\s*RUNNING_FALLBACK_COLOR/);
  for (const source of sources) {
    assert.doesNotMatch(source.text, /\baccentBright\b/, source.fileName);
    const literalMatches = source.text.match(colorLiteral) ?? [];
    assert.deepEqual(literalMatches, source === colors ? fixedColors : [], source.fileName);
    for (const node of nodes(source)) {
      if (propertyName(node) === "statusDotRunning") {
        assert.equal(source, theme, source.fileName);
        assert.ok(node.pos >= resolver.pos && node.end <= resolver.end, source.fileName);
      }
    }
  }
});

test("AC10: the reclassification timer uses the single 60-second period", () => {
  const source = sources.find(({ fileName }) => fileName === "client/data/reclassification-clock.ts");
  const expressions = nodes(source);
  const interval = expressions.find((node) => ts.isVariableDeclaration(node) &&
    node.name.getText(source) === "RECLASSIFICATION_INTERVAL_MS");
  assert.equal(numericProduct(interval.initializer), 60_000);
  const timers = expressions.filter((node) =>
    ts.isCallExpression(node) && node.expression.getText(source) === "setInterval");
  assert.equal(timers.length, 1);
  assert.equal(timers[0].arguments[1]?.getText(source), "RECLASSIFICATION_INTERVAL_MS");
});

test("AC13: collapse state is the sole device setting; there is no server or usage storage", () => {
  const definitions = [];
  let settingsReads = 0;
  for (const source of sources) {
    assert.doesNotMatch(source.text, /\b(?:registerSettings|localStorage|sessionStorage|indexedDB|AsyncStorage)\b/, source.fileName);
    for (const node of nodes(source)) {
      if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) continue;
      if (node.expression.text === "defineSettings") definitions.push({ source, definition: node.arguments[0] });
      if (node.expression.text === "useSettings") settingsReads++;
    }
  }
  assert.equal(settingsReads, 1);
  assert.equal(definitions.length, 1);
  const [{ source, definition }] = definitions;
  assert.equal(source.fileName, "client/data/collapse-settings.ts");
  assert.ok(ts.isObjectLiteralExpression(definition));
  assert.equal(propertyValue(definition, "scope")?.text, "device");
  assert.equal(propertyValue(definition, "id")?.text, "collapse");
});
