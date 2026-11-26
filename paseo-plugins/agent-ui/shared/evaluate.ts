import { format, ko } from "./vendor/date-fns.js";
import { catalogId, functionCatalog, pathParts, templateCallError, type Json } from "./a2ui.ts";
import { interpolatePieces } from "./interpolation.ts";

export type Scope = string[];

export function resolvePath(path: string, scope: Scope) {
  return path.startsWith("/") ? pathParts(path) : [...scope, ...pathParts(path)];
}

export function readValue(data: Json, keys: readonly string[]) {
  let value: Json | undefined = data;
  for (const key of keys) {
    if (!value || typeof value !== "object" || !Object.hasOwn(value, key)) return;
    value = (value as Record<string, Json>)[key];
  }
  return value;
}

export function asBoolean(value: Json | undefined): boolean {
  return value === true || (!!value && typeof value === "object" && !Array.isArray(value) && value.valid === true);
}

export class TemplateEvaluationError extends Error {
  readonly path: (string | number)[];

  constructor(path: (string | number)[], reason: string) {
    super(reason);
    this.path = path;
  }
}

export function evaluateExpression(value: Json | undefined, data: Json, scope: Scope = [], depth = 0,
  onRead?: (path: readonly string[]) => void): Json | undefined {
  if (depth > 32) return;
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const read = (path: string) => {
    const keys = resolvePath(path, scope);
    onRead?.(keys);
    return readValue(data, keys);
  };
  if (typeof value["@path"] === "string") return read(value["@path"]);
  const name = value["@call"];
  if (typeof name !== "string") return value;
  const definition = functionCatalog.get(name);
  const args = value.args;
  if (!definition || (value.catalogId !== undefined && value.catalogId !== catalogId) ||
      !args || typeof args !== "object" || Array.isArray(args)) return;
  const nested = (input: Json | undefined, ...path: (string | number)[]) => {
    try {
      return evaluateExpression(input, data, scope, depth + 1, onRead);
    } catch (error) {
      if (error instanceof TemplateEvaluationError) throw new TemplateEvaluationError([...path, ...error.path], error.message);
      throw error;
    }
  };
  const arg = (key: string) => nested(args[key], "args", key);
  const input = arg("value");
  const result = (valid: boolean) => ({ valid });
  const bounded = (number: number) =>
    (typeof args.min !== "number" || number >= args.min) && (typeof args.max !== "number" || number <= args.max);

  try {
    switch (name) {
      case "required":
        return result(input != null && input !== "" && (!Array.isArray(input) || input.length > 0));
      case "length": return result(typeof input === "string" && bounded([...input].length));
      case "numeric": return result(typeof input === "number" && bounded(input));
      case "email": return result(typeof input === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input));
      case "and": return Array.isArray(args.values) && args.values.every((item, index) => asBoolean(nested(item, "args", "values", index)));
      case "or": return Array.isArray(args.values) && args.values.some((item, index) => asBoolean(nested(item, "args", "values", index)));
      case "not": return !asBoolean(input);
      case "formatString":
        if (typeof input !== "string") return;
        try {
          return interpolatePieces(input).map(piece => {
            if (typeof piece === "string") return piece;
            if ("call" in piece) {
              const reason = templateCallError(piece.call);
              if (reason) throw new Error(reason);
              if (depth >= 32) throw new Error("문자열 보간이 너무 깊다.");
            }
            const expression = "path" in piece ? read(piece.path) :
              evaluateExpression(piece.call, data, scope, depth + 1, onRead);
            return expression == null ? "" : typeof expression === "object" ? JSON.stringify(expression) : String(expression);
          }).join("");
        } catch (error) {
          throw new TemplateEvaluationError(["args", "value"], error instanceof Error ? error.message : String(error));
        }
      case "formatNumber":
      case "formatCurrency": {
        if (typeof input !== "number") return;
        const decimals = arg("decimals");
        const grouping = arg("grouping");
        const currency = name === "formatCurrency" ? arg("currency") : undefined;
        const digits = typeof decimals === "number" ? Math.trunc(decimals) : undefined;
        return new Intl.NumberFormat(undefined, {
          ...(typeof currency === "string" ? { style: "currency", currency } : {}),
          useGrouping: grouping === undefined || asBoolean(grouping),
          minimumFractionDigits: digits,
          maximumFractionDigits: digits,
        }).format(input);
      }
      case "formatDate": {
        const pattern = arg("format");
        if ((typeof input !== "number" && typeof input !== "string") || typeof pattern !== "string") return;
        return format(new Date(input), pattern, { locale: ko });
      }
      case "pluralize":
        if (typeof input === "number") return arg(new Intl.PluralRules("ko-KR").select(input)) ?? arg("other");
    }
  } catch (error) {
    if (error instanceof TemplateEvaluationError) throw error;
    return undefined;
  }
}
