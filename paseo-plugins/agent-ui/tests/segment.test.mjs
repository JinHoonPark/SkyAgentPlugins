import assert from "node:assert/strict";
import test from "node:test";
import { segmentAnswer } from "../shared/segment.ts";
import { validateBlock } from "../shared/validate.ts";

const fence = "```";
const opening = fence + "a2ui";
test("preserves prose, fence bytes, and ordinal across two blocks", () => {
  const block = opening + "\r\n[]\r\n" + fence + "\r\n";
  const source = "앞\r\n" + block + "가운데\n" + block + "뒤";
  const segments = segmentAnswer(source);
  assert.deepEqual(segments.map(part => part.kind), ["text", "block", "text", "block", "text"]);
  assert.deepEqual(segments.filter(part => part.kind === "block").map(part => part.ordinal), [1, 2]);
  assert.equal(segments[1].body, "[]\r\n");
  assert.equal(segments.map(part => part.raw ?? part.text).join(""), source);
});

test("retains an open streaming fence and ordinary code fences", () => {
  const other = "~~~~md\n" + opening + "\n[]\n" + fence + "\n~~~~\n";
  assert.deepEqual(segmentAnswer(other), [{ kind: "text", text: other }]);
  assert.deepEqual(segmentAnswer("일반 답변"), [{ kind: "text", text: "일반 답변" }]);
  const open = opening + "\n[\n";
  const [{ format, ...legacy }] = segmentAnswer(open);
  assert.deepEqual(legacy, { kind: "block", ordinal: 1, raw: open, body: "[\n", closed: false });
  assert.equal(format, "json");
  assert.equal(segmentAnswer(open + "]\n" + fence)[0].closed, true);
});

test("claims both formats with one ordinal sequence and preserves their source", () => {
  const json = '[{"createSurface":{}}]\n';
  const express = '\r\n  surface("mixed", update=true)\r\nroot = Text("안녕")\r\n';
  const sources = [
    ["a2ui", json, "json"], ["ui", json, "json"],
    ["ui", express, "express"], ["a2ui-express", express, "express"],
  ];
  const segments = segmentAnswer(sources.map(([tag, body]) => fence + tag + "\n" + body + fence + "\n").join(""));
  assert.deepEqual(segments, sources.map(([tag, body, format], index) => ({
    kind: "block", ordinal: index + 1, format, raw: fence + tag + "\n" + body + fence + "\n", body, closed: true,
  })));
  for (const [tag, body, format] of sources) {
    const raw = fence + tag + "\n" + body;
    assert.deepEqual(segmentAnswer(raw), [{ kind: "block", ordinal: 1, format, raw, body, closed: false }]);
  }
  for (const [tag, body] of [["a2ui-expressx", express], ["A2UI-EXPRESS", express], ["ui", "surface area\n"], ["ui", "# surface(\"x\")\nordinary text\n"]]) {
    const raw = fence + tag + "\n" + body + fence;
    assert.deepEqual(segmentAnswer(raw), [{ kind: "text", text: raw }]);
  }
});

test("recognizes a surface declaration followed by an Express comment inside a ui fence", () => {
  for (const comment of ["// comment", "/* comment */", "/* one */ /* two */ // comment", "# comment", "-- comment"]) {
    const body = 'surface("review") ' + comment + '\r\nroot = Text("ok")\r\n';
    const raw = fence + "ui\n" + body;
    const [closed] = segmentAnswer(raw + fence);
    assert.deepEqual(closed, { kind: "block", ordinal: 1, format: "express", raw: raw + fence, body, closed: true }, comment);
    assert.deepEqual(segmentAnswer(raw), [{ ...closed, raw, closed: false }], comment);
    assert.equal(validateBlock(closed, new Map()).kind, "create", comment);
  }
  for (const body of ['surface("review") /* comment */ ordinary code\n', 'surface area // comment\n']) {
    const raw = fence + "ui\n" + body + fence;
    assert.deepEqual(segmentAnswer(raw), [{ kind: "text", text: raw }]);
  }
});

test("leaves ui fences with leading comments or semicolons in the original text", () => {
  const cases = [
    "/* opening\r\ncomment */\r\nsurface(\"review\")\r\nroot = Text(\"ok\")",
    "// first\n# second\n-- third\n  surface(\"review\")\nroot = Text(\"ok\")",
    "  /* prefix */ surface(\"review\") /* suffix */\nroot = Text(\"ok\")",
    "; /* prefix */ surface(\"review\"); root = Text(\"ok\")",
    "\n \t\r\n# comment\nsurface(\"review\")\nroot = Text(\"ok\")",
    ";\nsurface(\"review\")\nroot = Text(\"ok\")",
  ];
  for (const source of cases) {
    const raw = fence + "ui\n" + source + "\n";
    for (const text of [raw, raw + fence]) {
      assert.deepEqual(segmentAnswer(text), [{ kind: "text", text }], source);
    }
  }
});

test("ui surface recognition follows the compiler across comments, spacing and quoted strings", () => {
  const cases = [
    'surface("review") /* comment\ncontinues here */\nroot = Text("ok")',
    'surface /* before arguments */ ("review" /* after ID */)\nroot = Text("ok")',
    'surface /* across\nlines */ ( /* inside\ncall */ "review" /* after\nID */ )\nroot = Text("ok")',
    'surface\n(\n  // next argument\n  "review",\n  update=false\n)\nroot = Text("ok")',
    'surface(update /* name */ = false, /* ID */ "review")\nroot = Text("ok")',
    'surface("""review""")\nroot = Text("ok")',
    'surface(R"""review""")\nroot = Text("ok")',
    'surface(R"review")\nroot = Text("ok")',
    'surface(r"review")\nroot = Text("ok")',
    'surface("""review\nmore""")\nroot = Text("ok")',
    'surface("review /* text */ // )")\nroot = Text("ok")',
    'surface("review") /* after */ root = Text("ok")',
    'surface("review"); root = Text("ok")',
    'surface("review") /* comment\rnext */ root = Text("ok")',
    'surface("re\\\nview")\nroot = Text("ok")',
  ];
  for (const source of cases) {
    const body = source + "\n";
    const [reference] = segmentAnswer(fence + "a2ui-express\n" + body + fence);
    const expected = validateBlock(reference, new Map());
    assert.equal(expected.kind, "create", source);
    const raw = fence + "ui\n" + body;
    const [closed] = segmentAnswer(raw + fence);
    assert.deepEqual(closed, { kind: "block", ordinal: 1, format: "express", raw: raw + fence, body, closed: true }, source);
    assert.deepEqual(segmentAnswer(raw), [{ ...closed, raw, closed: false }], source);
    assert.deepEqual(validateBlock(closed, new Map()), expected, source);
  }
});

test("ui surface recognition preserves JSON and ordinary prose and keeps malformed Express repairable", () => {
  const bodies = [
    ['  [{"version":"1.0","createSurface":{}}]\n', "json"],
    ['[{"version":"1.0","createSurface":{,}}]\n', "json"],
    ['[{"type":"card","title":"surface(\\"review\\")"}]\n', "text"],
    ['/* surface("review") */\nordinary text\n', "text"],
    ['// surface("review")\nroot = Text("ok")\n', "text"],
    ['surfaceRow("review")\n', "text"],
    ['surface("review") /* comment */ ordinary code\n', "text"],
    ['surface(123)\n', "text"],
    ['surface("review", extensions={note: "/* text ) */", raw: R"// text ("})\nroot = Text("ok")' + "\n", "express"],
    ['surface("review") /* comment\ncontinues */\nroot = Text(\n', "express"],
  ];
  for (const [body, format] of bodies) {
    const raw = fence + "ui\n" + body + fence;
    const [part] = segmentAnswer(raw);
    assert.equal(part.format ?? part.kind, format, body);
    assert.equal(part.raw ?? part.text, raw, body);
    if (format === "express") assert.equal(validateBlock(part, new Map()).kind, "error", body);
  }
});
