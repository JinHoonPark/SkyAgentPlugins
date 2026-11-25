import type { Json } from "./a2ui.ts";

type Option = { label: string; value: string };
type AnswerField = { label: string; value: Json | undefined } & (
  | { kind: "choice"; options: Option[]; multiple: boolean }
  | { kind: "checkbox"; edited: boolean }
  | { kind: "text" }
);

export function chosenOptions(value: Json | undefined, options: Option[], multiple: boolean) {
  const selected = Array.isArray(value) ? [...new Set(value)].flatMap(key => {
    const option = options.find(option => option.value === key);
    return option ? [option] : [];
  }) : [];
  return multiple ? selected : selected.slice(0, 1);
}

export function summarizeAnswer(fields: AnswerField[]) {
  let answered = 0;
  let questions = 0;
  let hasAnswer = false;
  const lines = fields.map(field => {
    let response: string | undefined;
    if (field.kind === "choice") {
      questions++;
      const selected = chosenOptions(field.value, field.options, field.multiple);
      if (selected.length) {
        answered++;
        response = selected.map(option => option.label).join(", ");
      }
    } else if (field.kind === "checkbox" && typeof field.value === "boolean" && (field.value || field.edited)) {
      response = String(field.value);
    } else if (field.kind === "text" && typeof field.value === "string" && field.value.trim()) {
      response = field.value;
    }
    hasAnswer ||= response !== undefined;
    return field.label + " → " + (response ?? "(미선택)");
  });
  return {
    answered, questions, hasAnswer,
    text(button?: string) {
      return button === undefined ? lines.join("\n") : [...lines, "버튼 → " + button].join("\n");
    },
  };
}

type Composer = {
  readonly prompt: string;
  setPrompt(text: string): void;
  focus(options: { selection: { start: number; end: number } }): Promise<void>;
};

export function appendToComposer(agentId: string, composers: (selector: { agentId: string }) => readonly Composer[], text: string) {
  const [composer] = composers({ agentId });
  if (!composer) return;
  const separator = !composer.prompt || composer.prompt.endsWith("\n\n") ? "" : composer.prompt.endsWith("\n") ? "\n" : "\n\n";
  const prompt = composer.prompt + separator + text;
  composer.setPrompt(prompt);
  return composer.focus({ selection: { start: prompt.length, end: prompt.length } });
}

export type { AnswerField };
