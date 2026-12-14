import assert from "node:assert/strict";
import test from "node:test";
import contribute from "../index.server.ts";
import { answerSettings } from "../shared/settings.ts";
import { changeTemplates } from "../shared/templates.ts";
import { instructions } from "../server/instructions.ts";
import { segmentAnswer } from "../shared/segment.ts";
import { instructionsBeforeGallery } from "./fixtures/instructions-before-gallery.mjs";

const source = text => 'surface("sample")\nroot = Text("' + text + '")';
const sample = (name, body = source("첫 번째 본문")) => ({ name, description: "검토 결과를 알릴 때", body });
const add = (templates, draft) => changeTemplates(templates, { kind: "add", draft });

test("validates, trims and counts Unicode code points with the exact boundaries", () => {
  const maxBody = source("😀".repeat(2000 - [...source("")].length));
  const max = { name: "😀".repeat(40), description: "😀".repeat(200), body: maxBody };
  assert.deepEqual(add([], { ...max, name: " " + max.name + " ", description: "\t" + max.description + " " }).templates, [max]);
  for (const [field, value, error] of [
    ["name", max.name + "😀", /40자/],
    ["description", max.description + "😀", /200자/],
    ["body", max.body + " ", /2000자/],
    ["name", " ", /이름.*입력/],
    ["description", " ", /언제 쓰는지.*입력/],
    ["body", " ", /본문.*입력/],
    ["body", 'surface("sample")\nroot = Text(', /줄 \d+:\d+/],
    ["body", 'surface("sample", update=true)', /새 화면/],
    ["body", source("first") + '\nsurface("sample", update=true)\nroot = Text("updated")', /새 화면/],
    ["body", 'surface("p1")\nroot = Column(children=["child"])\nchild = Text("first")' +
      '\nsurface("p1")\nchild = Text("updated")', /새 화면/],
    ["body", 'surface("p1")\n$/value = "first"\nroot = Text($/value)\nsurface("p1")\n$/value = "updated"', /새 화면/],
    ["body", source("first") + '\nsurface("sample")', /새 화면/],
  ]) assert.match(add([], { ...max, [field]: value }).error, error);
  assert.match(add([sample("가")], sample(" 가 ")).error, /같은 이름/);
  const initialData = sample("초기 데이터", 'surface("p1")\n$/value = "first"\nroot = Text($/value)');
  assert.deepEqual(add([], initialData).templates, [initialData]);
});

test("at five entries only overwrite and delete succeed, preserving order and the original on failure", () => {
  const originals = ["가", "나", "다", "라", "마"].map(name => sample(name));
  assert.match(add(originals, sample("바")).error, /5개/);
  const overwrite = draft => changeTemplates(originals, { kind: "overwrite", target: "나", draft });
  assert.match(overwrite(sample(" 가 ")).error, /같은 이름/);
  assert.match(overwrite(sample("나", "(")).error, /Express/);
  const draft = sample(" 나 ", source("수정본"));
  assert.deepEqual(overwrite(draft).templates, [originals[0], { ...draft, name: "나" }, ...originals.slice(2)]);
  assert.deepEqual(originals, ["가", "나", "다", "라", "마"].map(name => sample(name)));
  assert.deepEqual(changeTemplates(originals, { kind: "delete", target: "나" }).templates,
    [originals[0], ...originals.slice(2)]);
});

test("the open hook uses the current host document, preserves earlier prompts and tolerates errors", async () => {
  for (const [mode, tag, betterPaseoCompat] of [["a2ui", "a2ui-express", false], ["ui", "ui", true]]) {
    const first = sample("첫 번째");
    const second = sample("두 번째", source("두 번째 본문"));
    let values = { betterPaseoCompat };
    let status = "ready";
    let open;
    const cleanup = contribute({
      registerSettings(definition) {
        assert.equal(definition, answerSettings);
        return { async read() {
          if (status === "error") throw new Error("read failed");
          return { status, values, revision: "fixture" };
        } };
      },
      handle() {}, on: () => () => {},
      addHook(name, hook) { assert.equal(name, "agent.open.before"); open = hook; return () => {}; },
    });
    const request = { appendSystemPrompt: ["기존"] };
    const launch = () => open({ request });
    assert.equal((await launch()).appendSystemPrompt.at(-1), instructionsBeforeGallery[mode]);
    values = { betterPaseoCompat, templates: [first, second] };
    const opened = await launch();
    const prompt = opened.appendSystemPrompt.at(-1);
    const section = prompt.slice(instructionsBeforeGallery[mode].length);
    assert.match(section, /사용자 템플릿[\s\S]*새 고유 값/);
    assert.ok(section.indexOf(first.name) < section.indexOf(second.name));
    for (const template of [first, second]) assert.ok(section.includes("언제 쓰는지: " + template.description));
    const blocks = segmentAnswer(section).filter(part => part.kind === "block");
    assert.deepEqual(blocks.map(block => block.body.slice(0, -1)), [first.body, second.body]);
    assert.ok(blocks.every(block => block.raw.startsWith(String.fromCharCode(96).repeat(3) + tag + "\n")));
    values = { ...values, templates: [{ ...second, body: source("두 번째 수정본") }] };
    const current = (await launch()).appendSystemPrompt.at(-1);
    assert.ok(!current.includes(first.body));
    assert.ok(!current.includes(second.body));
    assert.ok(current.includes(values.templates[0].body));
    assert.equal(opened.appendSystemPrompt.at(-1), prompt);
    assert.deepEqual(request.appendSystemPrompt, ["기존"]);
    values = { betterPaseoCompat, templates: [{ name: "형식 오류" }] };
    assert.equal((await launch()).appendSystemPrompt.at(-1), instructions());
    status = "invalid";
    assert.equal((await launch()).appendSystemPrompt.at(-1), instructions());
    status = "error";
    assert.equal((await launch()).appendSystemPrompt.at(-1), instructions());
    cleanup();
  }
});
