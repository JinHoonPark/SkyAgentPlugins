import { z } from "zod";
import { validatePreview } from "./preview.ts";
import { formatBlockError } from "./validate.ts";

export const maxTemplates = 5;
export const templateLimits = { name: 40, description: 200, body: 2000 } as const;
const templateFields = z.object({
  name: z.string().trim(),
  description: z.string().trim(),
  body: z.string(),
});
export type UserTemplate = z.output<typeof templateFields>;

const templateSchema = templateFields.superRefine(({ name, description, body }, ctx) => {
  if (!name) ctx.addIssue({ code: "custom", path: ["name"], message: "템플릿 이름을 입력하세요." });
  if (!description) ctx.addIssue({ code: "custom", path: ["description"], message: "언제 쓰는지 입력하세요." });
  for (const [field, label, value, limit] of [
    ["name", "템플릿 이름", name, templateLimits.name],
    ["description", "언제 쓰는지", description, templateLimits.description],
    ["body", "본문", body, templateLimits.body],
  ] as const) {
    if ([...value].length > limit) {
      ctx.addIssue({ code: "custom", path: [field], message: label + "은(는) " + limit + "자 이하여야 합니다." });
    }
  }
  if ([...body].length > templateLimits.body) return;
  const preview = validatePreview(body);
  if (preview.kind === "empty") ctx.addIssue({ code: "custom", path: ["body"], message: "Express 본문을 입력하세요." });
  if (preview.kind === "error") {
    for (const error of preview.errors) ctx.addIssue({ code: "custom", path: ["body"], message: formatBlockError(error) });
  }
});

const duplicateName = "같은 이름의 템플릿이 있습니다.";
export const templatesSchema = z.array(templateSchema).max(maxTemplates).superRefine((templates, ctx) => {
  const names = new Set<string>();
  templates.forEach(({ name }, index) => {
    if (names.has(name)) ctx.addIssue({ code: "custom", path: [index, "name"], message: duplicateName });
    names.add(name);
  });
});

export type TemplateChange =
  | { kind: "add"; draft: UserTemplate }
  | { kind: "overwrite"; target: string; draft: UserTemplate }
  | { kind: "delete"; target: string };

export function changeTemplates(templates: readonly UserTemplate[], change: TemplateChange):
  { templates: UserTemplate[] } | { error: string } {
  let index = -1;
  if (change.kind !== "add") {
    const { target } = change;
    index = templates.findIndex(template => template.name === target);
    if (index < 0) return { error: "대상 템플릿이 목록에 없습니다." };
  }
  if (change.kind === "delete") return { templates: templates.filter((_, position) => position !== index) };
  if (change.kind === "add" && templates.length >= maxTemplates) {
    return { error: "템플릿은 최대 " + maxTemplates + "개까지 저장할 수 있습니다." };
  }
  const parsed = templateSchema.safeParse(change.draft);
  if (!parsed.success) return { error: parsed.error.issues.map(issue => issue.message).join("\n") };
  if (templates.some((template, position) => position !== index && template.name === parsed.data.name)) {
    return { error: duplicateName };
  }
  return { templates: index < 0 ? [...templates, parsed.data] :
    templates.map((template, position) => position === index ? parsed.data : template) };
}
