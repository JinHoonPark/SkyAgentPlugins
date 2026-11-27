import assert from "node:assert/strict";
import test from "node:test";
import { verdictHeader } from "../client/verdict-header.ts";

test("adds the question number only when multiple questions are numbered", () => {
  assert.equal(verdictHeader(1, 1, 0, 2, false).heading, "판정 요청");
  assert.equal(verdictHeader(undefined, 3, 0, 2, false).heading, "판정 요청");
  assert.equal(verdictHeader(2, 3, 0, 2, false).heading, "판정 요청 · 질문 2/3");
});

test("shows verdict progress until all items are judged", () => {
  assert.deepEqual(verdictHeader(1, 1, 0, 2, false), {
    heading: "판정 요청", status: "0/2 판정됨", complete: false,
  });
  assert.deepEqual(verdictHeader(1, 1, 1, 2, false), {
    heading: "판정 요청", status: "1/2 판정됨", complete: false,
  });
  assert.deepEqual(verdictHeader(1, 1, 2, 2, false), {
    heading: "판정 요청", status: "✓ 판정 완료", complete: true,
  });
});

test("shows the answered status for past questions regardless of verdict progress", () => {
  for (const count of [0, 2]) {
    assert.deepEqual(verdictHeader(2, 3, count, 2, true), {
      heading: "판정 요청 · 질문 2/3", status: "응답됨", complete: false,
    });
  }
});
