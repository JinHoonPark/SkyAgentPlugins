import { PROJECT_TILE_PALETTE } from "../colors.ts";

export interface ProjectAvatar {
  readonly color: string;
  readonly initial: string;
}

export function getProjectTileColor(name: string): string {
  let hash = 0x811c9dc5;
  for (const character of name) {
    hash = Math.imul(hash ^ character.codePointAt(0)!, 0x01000193) >>> 0;
  }
  return PROJECT_TILE_PALETTE[hash % PROJECT_TILE_PALETTE.length];
}

export function getProjectTileInitial(name: string): string {
  const trimmed = name.trim();
  const initial = trimmed.match(/[\p{L}\p{N}]/u)?.[0];
  if (initial === undefined) return Array.from(trimmed)[0] ?? "?";
  return /^[a-z]$/.test(initial) ? initial.toUpperCase() : initial;
}
