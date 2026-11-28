import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const modelDir = fileURLToPath(new URL("../shared/model/", import.meta.url));
const modelSources = readdirSync(modelDir, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.(?:[cm]?[jt]s|[jt]sx)$/.test(entry.name))
  .map((entry) => {
    const path = join(entry.parentPath, entry.name);
    return ts.createSourceFile(relative(modelDir, path), readFileSync(path, "utf8"), ts.ScriptTarget.Latest);
  });

function visitSources(check) {
  assert.ok(modelSources.length > 0, "expected to find model source files");
  for (const source of modelSources) {
    function visit(node) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
      check(node, `${source.fileName}:${line + 1}`);
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
}

function referencedModule(node) {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier;
  if (ts.isExternalModuleReference(node)) return node.expression;
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) return node.argument.literal;
  if (ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword || isIdentifier(node.expression, "require"))) {
    return node.arguments[0];
  }
}

function isIdentifier(node, name) {
  return ts.isIdentifier(node) && node.text === name;
}

function propertyName(node) {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
    return node.argumentExpression.text;
  }
}

function isDateReference(node) {
  return isIdentifier(node, "Date") || (propertyName(node) === "Date" && isIdentifier(node.expression, "globalThis"));
}

test("AC30: every model source is free of React, React Native and Paseo module references", () => {
  const forbidden = /^(?:react(?:-native)?(?:\/|$)|@getpaseo\/)/;
  visitSources((node, location) => {
    const specifier = referencedModule(node);
    if (specifier && ts.isStringLiteralLike(specifier)) {
      assert.doesNotMatch(specifier.text, forbidden, location);
    }
  });
});

test("AC32: every model source uses injected time and does not read the system clock", () => {
  visitSources((node, location) => {
    if (ts.isCallExpression(node) && propertyName(node.expression) === "now") {
      assert.equal(isDateReference(node.expression.expression), false, `${location} reads Date.now()`);
    }
    if (ts.isNewExpression(node) && isDateReference(node.expression)) {
      assert.ok(node.arguments?.length, `${location} constructs a Date with no arguments`);
    }
  });
});
