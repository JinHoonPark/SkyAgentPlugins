export interface NameMatch {
  readonly start: number;
  readonly length: number;
}

export type NameMatcher = (name: string) => NameMatch | null;

export function compileNameSearch(query: string): NameMatcher | null {
  if (query === "") return null;
  const literal = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(literal, "iu");
  return (name) => {
    const match = pattern.exec(name);
    return match ? { start: match.index, length: match[0].length } : null;
  };
}
