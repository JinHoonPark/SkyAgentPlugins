import type { Json } from "../shared/a2ui.ts";
import { evaluateExpression, TemplateEvaluationError, type Scope } from "../shared/evaluate.ts";

export { asBoolean, readValue, resolvePath, type Scope } from "../shared/evaluate.ts";

export function evaluate(value: Json | undefined, data: Json, scope: Scope = [], depth = 0): Json | undefined {
  try {
    return evaluateExpression(value, data, scope, depth);
  } catch (error) {
    if (!(error instanceof TemplateEvaluationError)) throw error;
  }
}

export function display(value: Json | undefined, data: Json, scope: Scope) {
  const resolved = evaluate(value, data, scope);
  return typeof resolved === "string" ? resolved : "";
}
