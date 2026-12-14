import { expressCatalog } from "./express-catalog.ts";

type Schema = {
  type?: string; enum?: string[]; anyOf?: Schema[]; items?: Schema; minimum?: number; $ref?: string;
  properties?: Record<string, Schema>; required?: string[];
};

/** name은 목록 항목 안 필드를 `items[].label`, 객체 안 필드를 `action.event`처럼 적는다. required는 바로 위 객체 기준이다. */
export type PartProperty = { name: string; required: boolean; value: string };

/** 모든 부품에 붙는 공통 속성. 갤러리는 표 대신 안내 한 줄로 보여 준다. */
const common = new Set(["id", "weight"]);

const isPath = (schema: Schema) => schema.properties?.["@path"] !== undefined;
const isCall = (schema: Schema) => schema.properties?.["@call"] !== undefined;
const isObject = (schema: Schema) => schema.type === "object" && Object.keys(schema.properties ?? {}).length > 0;

function describe(schema: Schema): string {
  if (schema.enum) return schema.enum.join(" · ");
  if (schema.anyOf) {
    const plain = schema.anyOf.filter(option => !isPath(option) && !isCall(option)).map(describe);
    if (schema.anyOf.some(isCall)) plain.push("함수");
    if (schema.anyOf.some(isPath)) plain.push("$/경로");
    return plain.join(" 또는 ");
  }
  switch (schema.type) {
    case "string": return "문자열";
    case "boolean": return "참·거짓";
    case "number": return "숫자";
    case "integer": return schema.minimum === 0 ? "0 이상의 정수" : "정수";
    case "array": return schema.items && isObject(schema.items) ? "목록" : "목록(각 항목: " + describe(schema.items ?? {}) + ")";
    case "object": return isObject(schema) ? "객체" : "자유 형식 객체";
    default: return "값";
  }
}

/** 속성 하나와, 목록 항목·객체 안의 필드를 각각 한 행으로 펼친다. */
function rows(name: string, schema: Schema, required: boolean): PartProperty[] {
  const nested = schema.type === "array" && schema.items && isObject(schema.items) ? { prefix: name + "[].", object: schema.items }
    : isObject(schema) ? { prefix: name + ".", object: schema } : undefined;
  const own = { name, required, value: describe(schema) };
  if (!nested) return [own];
  const inner = new Set(nested.object.required ?? []);
  return [own, ...Object.entries(nested.object.properties ?? {})
    .flatMap(([key, value]) => rows(nested.prefix + key, value, inner.has(key)))];
}

/** 카탈로그만으로는 Express에서 쓰는 형태가 드러나지 않는 속성. */
function override(key: string, component: Schema): string | undefined {
  if (key === "children") return "부품 ID 목록 또는 _template($/목록, 항목 부품 ID)";
  if (key === "child") return "부품 ID";
  if (key !== "checks") return undefined;
  const explicit = "검사 함수. ?required($/경로, \"실패 문구\")처럼 검사할 값의 경로를 적는다.";
  return component.properties?.value === undefined ? explicit
    : explicit + " value를 $/경로로 바인딩했으면 ?required(\"실패 문구\")로 줄여 그 값을 검사한다.";
}

/** 부품 이름이 카탈로그에 있으면 Express 속성 목록을, 없으면 undefined를 돌려준다. */
export function partProperties(name: string): PartProperty[] | undefined {
  const schema = (expressCatalog.components as Record<string, Schema>)[name];
  if (!schema) return undefined;
  const required = new Set(schema.required ?? []);
  return Object.entries(schema.properties ?? {}).filter(([key]) => !common.has(key)).flatMap(([key, value]) => {
    const text = override(key, schema);
    return text === undefined ? rows(key, value, required.has(key)) : [{ name: key, required: required.has(key), value: text }];
  });
}
