import type { Json } from "../shared/a2ui.ts";
import { readValue, resolvePath, type InputPart } from "./input-state.ts";

export function required(value: Json | undefined) {
  return { valid: value != null && value !== "" && (!Array.isArray(value) || value.length > 0) };
}

export function toBoolean(value: Json | undefined): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value.toLowerCase() === "true";
  if (typeof value === "number") return value !== 0;
  return !!value && typeof value === "object" && !Array.isArray(value) && value.valid === true;
}

function resolve(value: Json, data: Json, scope: string[]) {
  if (value && typeof value === "object" && !Array.isArray(value) && typeof value["@path"] === "string") {
    return readValue(data, resolvePath(value["@path"], scope));
  }
  return value;
}

export function checkInput(part: InputPart, data: Json, scope: string[]): string | undefined {
  for (const { condition, message } of part["@checks"] ?? []) {
    const result = "@call" in condition ? required(resolve(condition.args.value, data, scope)) :
      resolve(condition, data, scope);
    if (toBoolean(result)) continue;
    if (result && typeof result === "object" && !Array.isArray(result) &&
        "message" in result && typeof result.message === "string") return result.message;
    return message || "값을 확인해 주세요.";
  }
}
