import { applyQuestionChanges } from "./question-versions.ts";
import { isSingleExpressCreation, validateBlock, type BlockError, type SurfaceChange } from "./validate.ts";
import type { Surface } from "./a2ui.ts";

export const newSurfaceOnly = "새 화면을 만드는 블록만 미리보기할 수 있습니다";

export type PreviewResult =
  | { kind: "empty" }
  | { kind: "error"; errors: BlockError[] }
  | { kind: "surface"; id: string; surface: Surface; questionVersions: ReadonlyMap<string, string> };

export function validatePreview(body: string): PreviewResult {
  if (!body.trim()) return { kind: "empty" };
  let changes: readonly SurfaceChange[] = [];
  const block = { kind: "block", format: "express", ordinal: 1, raw: body, body, closed: true } as const;
  const result = validateBlock(block, new Map(), applied => { changes = applied; });
  const singleCreation = isSingleExpressCreation(body);
  if (singleCreation !== false && result.kind === "error") return result;
  if (singleCreation && result.kind === "create" && result.surface) {
    return { kind: "surface", id: result.id, surface: result.surface,
      questionVersions: applyQuestionChanges(undefined, changes, result.id) };
  }
  const errors = result.kind === "error" ? result.errors : [];
  return { kind: "error", errors: [...errors, { ordinal: block.ordinal, path: "$", reason: newSurfaceOnly }] };
}
