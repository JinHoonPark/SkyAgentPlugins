import assert from "node:assert/strict";
import test from "node:test";
import { segmentAnswer } from "../shared/segment.ts";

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
  assert.deepEqual(segmentAnswer(open), [{ kind: "block", ordinal: 1, raw: open, body: "[\n", closed: false }]);
  assert.equal(segmentAnswer(open + "]\n" + fence)[0].closed, true);
});
