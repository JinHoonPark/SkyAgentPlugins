import { segmentAnswer } from "../../shared/segment.ts";
import { instructions } from "../../server/instructions.ts";
import { agentUiCatalogId } from "../../shared/a2ui.ts";

export const expressFence = (body, tag = "a2ui-express") => "```" + tag + "\n" + body + "\n```\n";
export const expressBlock = (body, tag) => segmentAnswer(expressFence(body, tag))[0];
export const expressQuestion = id => `surface("${id}")\nroot = ChoicePicker("고를까요?", [{label: "안", value: "one"}], [])`;

export const expressSamples = {
  create: 'surface("main")\nroot = Text("안녕")',
  dataModel: 'surface("main")\n$/label = "안녕"\nroot = Text($/label)',
  update: 'surface("main", update=true)\nroot = Text("변경")\n$/label = "변경"',
  remove: 'surface("main", update=true)\ndeleteSurface("main")',
  template: 'surface("main")\n$/rows = [{label: "행"}]\nroot = Column(_template($/rows, row))\nrow = Text($label)',
  check: 'surface("main")\n$/scope = []\nroot = ChoicePicker("항목", [{label: "시험", value: "trial"}], $/scope, ?required("선택하세요"))',
  syntax: 'surface("main")\nroot = Text(',
  unknownProperty: 'surface("main")\nroot = Text("안녕", extra=true)',
  missingProperty: 'surface("main")\nroot = Text()',
  unknownComponent: 'surface("main")\nroot = Unknown()',
  explicitId: 'surface("main")\nnode = Text(unknown=true, id="actual")',
  ambiguousComponent: 'surface("main")\nroot = Column([a, b])\na = Text("정상")\nb = Text()',
  enumError: 'surface("main")\nroot = Chart("pie", "시간", [])',
  invalidData: 'surface("main", update=true)\n$/items/4 = 2',
  undeclared: 'root = Text("안녕")',
  multiple: 'surface("main")\nroot = Text("안녕")\nsurface("second")\nroot = Text("둘")',
};

export const displayParts = [
  'Chart("bar", "시간", [{label: "초", points: [{x: "전", y: 1}]}])',
  'StatTiles([{label: "건수", value: "2"}])',
  'Steps([{label: "작업", status: "done"}])',
  'ResultStatusList([{label: "작업", status: "완료", kind: "success"}])',
];
export const interactiveParts = [
  'Button(caption, Event("apply"))',
  'ChoicePicker("질문", [{label: "선택", value: "yes"}], [])',
  'CheckBox("입력", false)',
];
export const comparisonError = 'surface("main")\nroot = ComparisonTable(["A"], [{criterion: "항목", cells: []}])';
export const dataWithEmptyItems = 'surface("main")\n$/items = []\nroot = Text("안내")';

export function boundaryText(bytes) {
  const empty = "한";
  const message = [{ version: "1.0", createSurface: {
    surfaceId: "main", catalogId: agentUiCatalogId,
    components: [{ id: "root", component: "Text", text: empty }], dataModel: {},
  } }];
  const overhead = Buffer.byteLength(JSON.stringify(message));
  return 'surface("main")\nroot = Text("' + empty + "x".repeat(bytes - overhead) + '")';
}

export function* displayMixSamples() {
  const previous = 'surface("main")\nroot = Column([display, control])\ndisplay = Text("표시")\ncontrol = Text("입력")\ncaption = Text("확인")';
  for (const display of displayParts) for (const control of interactiveParts) {
    const assignments = `display = ${display}\ncontrol = ${control}`;
    yield {
      name: display.split("(")[0] + "-" + control.split("(")[0], previous,
      create: 'surface("main")\nroot = Column([display, control])\ncaption = Text("확인")\n' + assignments,
      update: 'surface("main", update=true)\n' + assignments + '\ncaption = Text("확인")',
    };
  }
}

export function expressCases() {
  const previousByName = { update: expressSamples.create, remove: expressSamples.create, invalidData: dataWithEmptyItems };
  const cases = Object.entries(expressSamples).map(([name, body]) => ({
    name, source: expressFence(body), previous: previousByName[name] && expressFence(previousByName[name]),
  }));
  for (const { name, previous, create, update } of displayMixSamples()) {
    cases.push({ name: name + "-create", source: expressFence(create) });
    cases.push({ name: name + "-update", source: expressFence(update), previous: expressFence(previous) });
  }
  cases.push({ name: "comparison-error", source: expressFence(comparisonError) });
  cases.push({ name: "restored-question", source: expressFence(expressQuestion("restore"), "ui") });
  cases.push({ name: "utf8-limit", source: expressFence(boundaryText(65_536)) });
  cases.push({ name: "utf8-over-limit", source: expressFence(boundaryText(65_537)) });
  for (const mode of ["a2ui", "ui"]) {
    for (const block of segmentAnswer(instructions(mode)).filter(item => item.kind === "block")) {
      cases.push({ name: mode + "-example-" + block.ordinal, source: block.raw });
    }
  }
  return cases;
}
