import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { isAbsolute, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const hostModules = new Map(["@getpaseo/plugin", "zod"].map(name => [name, import.meta.resolve(name)]));

export function providePaseoHost(root) {
  const hostImports = new Set();
  const inside = url => {
    if (!url?.startsWith("file:")) return false;
    const local = relative(root, fileURLToPath(url));
    return !isAbsolute(local) && local !== ".." && !local.startsWith(".." + sep);
  };
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (!inside(context.parentURL)) return nextResolve(specifier, context);
      const provided = hostModules.get(specifier);
      if (provided) {
        hostImports.add(specifier);
        return { url: provided, shortCircuit: true };
      }
      if (["node:child_process", "node:crypto", "node:fs/promises", "node:os", "node:path"].includes(specifier)) return nextResolve(specifier, context);
      assert.ok(specifier.startsWith("./") || specifier.startsWith("../"), "Unexpected module: " + specifier);
      const resolved = nextResolve(specifier, context);
      assert.ok(inside(resolved.url), "Module escaped package: " + resolved.url);
      return resolved;
    },
  });
  return { hostImports, close: () => hook.deregister() };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [root, mode, source] = process.argv.slice(2);
  const { hostImports, close } = providePaseoHost(root);
  try {
    const importFromCopy = file => new URL(file, pathToFileURL(root + sep)).href;
    const entry = importFromCopy("index.server.ts");
    const start = performance.now();
    const { default: contribute } = await import(entry);
    const milliseconds = performance.now() - start;
    assert.equal(typeof contribute, "function");
    const result = { entry, milliseconds, hostImports: [...hostImports].sort() };
    if (mode === "validate") {
      const validation = importFromCopy("shared/validate.ts");
      const { validateBlock } = await import(validation);
      const { segmentAnswer } = await import(importFromCopy("shared/segment.ts"));
      const [block] = segmentAnswer(source);
      result.validation = validation;
      result.checked = validateBlock(block, new Map());
      assert.equal(result.checked.kind, "create", JSON.stringify(result.checked));
    } else if (mode === "instructions") {
      const { instructions } = await import(importFromCopy("server/instructions.ts"));
      result.instructions = [instructions("a2ui"), instructions("ui")];
    }
    console.log(JSON.stringify(result));
  } finally {
    close();
  }
}
