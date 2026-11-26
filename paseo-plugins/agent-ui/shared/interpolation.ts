import type { Call, Json } from "./a2ui.ts";

type Piece = string | { path: string } | { call: Call };
const marker = /\\?\$\{/g;

function closing(text: string, start: number): number {
  let depth = 1;
  let quote = "";
  for (let index = start; index < text.length; index++) {
    const char = text[index];
    if (quote) {
      if (char === "\\") index++;
      else if (char === quote) quote = "";
    } else if (char === "'" || char === '"') quote = char;
    else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) return index;
  }
  return -1;
}

function expression(source: string, depth: number): Exclude<Piece, string> {
  if (depth > 32) throw new Error("문자열 보간이 너무 깊다.");
  const match = /^(\w+)\(([\s\S]*)\)$/.exec(source.trim());
  if (!match) return { path: source.trim() };
  const args: Record<string, Json> = Object.create(null);
  let rest = match[2].trim();
  while (rest) {
    const key = /^(\w+)\s*:\s*/.exec(rest);
    if (!key || Object.hasOwn(args, key[1])) throw new Error("이름 있는 함수 인자가 필요하다.");
    rest = rest.slice(key[0].length);
    let end: number;
    let value: Json;
    if (rest.startsWith("${")) {
      end = closing(rest, 2) + 1;
      if (!end) throw new Error("함수 인자의 보간 표현식이 닫히지 않았다.");
      const nested = expression(rest.slice(2, end - 1), depth + 1);
      value = "path" in nested ? { "@path": nested.path } : nested.call;
    } else {
      const literal = /^(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"|(-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null))/.exec(rest);
      if (!literal) throw new Error("함수 인자에 값 또는 보간 표현식이 필요하다.");
      end = literal[0].length;
      value = literal[1] !== undefined ? literal[1].replace(/\\(['\\])/g, "$1") : JSON.parse(literal[0]);
    }
    args[key[1]] = value;
    rest = rest.slice(end).trim();
    if (!rest) break;
    if (!rest.startsWith(",") || !rest.slice(1).trim()) throw new Error("함수 인자는 쉼표로 구분한다.");
    rest = rest.slice(1).trim();
  }
  return { call: { "@call": match[1], args } };
}

export function interpolatePieces(value: string): Piece[] {
  const pieces: Piece[] = [];
  const tokens = new RegExp(marker);
  let from = 0;
  for (let token = tokens.exec(value); token; token = tokens.exec(value)) {
    pieces.push(value.slice(from, token.index));
    if (token[0][0] === "\\") {
      pieces.push("${");
      from = tokens.lastIndex;
      continue;
    }
    const end = closing(value, tokens.lastIndex);
    if (end < 0) throw new Error("문자열 보간 표현식이 닫히지 않았다.");
    pieces.push(expression(value.slice(tokens.lastIndex, end), 0));
    from = tokens.lastIndex = end + 1;
  }
  pieces.push(value.slice(from));
  return pieces;
}
