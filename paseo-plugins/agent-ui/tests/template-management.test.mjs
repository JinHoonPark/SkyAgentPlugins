import assert from "node:assert/strict";
import test from "node:test";
import { answerSettings } from "../shared/settings.ts";
import { action, actions, clientRenderer, label, screenProps } from "./fixtures/client-renderer.mjs";

const source = text => 'surface("sample")\nroot = Text("' + text + '")';

function host(initial = { betterPaseoCompat: true, templates: [] }) {
  let values = initial;
  let revision = 1;
  let failure;
  let failureMessage = null;
  let status = "ready";
  let writes = 0;
  let reloads = 0;
  let pending;
  let saving = false;
  return {
    get values() { return values; },
    get writes() { return writes; },
    get reloads() { return reloads; },
    fail(reason) { failure = reason; },
    setStatus(next) { status = next; },
    conflict() { revision++; },
    deferSave() {
      let release;
      pending = new Promise(resolve => { release = resolve; });
      return release;
    },
    useSettings(definition) {
      assert.equal(definition.id, answerSettings.id);
      assert.equal(definition.scope, "host");
      return {
        status, values: status === "ready" ? answerSettings.schema.parse(values) : undefined,
        error: status === "invalid" ? "템플릿 형식 오류" : "호스트 읽기 실패",
        revision: String(revision), saving, saveError: failureMessage,
        async save(next, expected) {
          writes++;
          if (pending) {
            saving = true;
            await pending;
            saving = false;
            pending = undefined;
          }
          failureMessage = expected !== String(revision) ? "설정 리비전이 충돌했습니다." : failure ?? null;
          if (failureMessage) return false;
          values = answerSettings.schema.parse(next);
          revision++;
          return true;
        },
        async reset() {
          failureMessage = failure ?? null;
          if (failureMessage) return false;
          values = answerSettings.schema.parse({});
          revision++;
          status = "ready";
          return true;
        },
        async reload() { reloads++; },
      };
    },
  };
}

const colors = { foreground: "#eee", foregroundMuted: "#aaa", accent: "#4567ba", accentForeground: "#fff",
  surface0: "#111", surface1: "#222", surface2: "#333", border: "#555", statusSuccess: "#3a3", statusWarning: "#ca3",
  statusDanger: "#d44" };

function gallery(store, overrides = {}) {
  const app = clientRenderer("client/gallery.tsx", { useSettings: store.useSettings, ...overrides });
  const show = () => app.render(app.GalleryScreen, { ...screenProps, theme: { colors } });
  const go = tab => action(show(), tab).props.onPress();
  /** 저장 양식은 미리보기 섹션 머리의 「템플릿으로 저장」을 눌러야 열린다. */
  const open = () => {
    go("Playground");
    if (!label(show(), "템플릿 이름")) action(show(), "템플릿으로 저장").props.onPress();
  };
  const edit = (field, value) => {
    if (["템플릿 이름", "언제 쓰는지"].includes(field)) open();
    else go("Playground");
    label(show(), field).props.onChangeText(value);
  };
  const press = async text => {
    go(["Playground로 불러오기", "삭제"].includes(text) ? "내 템플릿" : "Playground");
    return action(show(), text).props.onPress();
  };
  /** 덮어쓰기·삭제는 확인 단계를 거쳐야 저장된다. 확인 전에는 쓰지 않는다. */
  const confirmed = async (text, confirm) => {
    const writes = store.writes;
    await press(text);
    assert.ok(show().some(node => node?.props?.testID === "agent-ui-confirm"), text + " 확인 단계");
    assert.equal(store.writes, writes, text + " 확인 전에는 저장하지 않음");
    return action(show(), confirm).props.onPress();
  };
  return { show, go, open, edit, press, confirmed };
}

test("saves to the host, reloads on a new screen, loads all fields, and separates create, overwrite, and delete", async () => {
  const store = host();
  let screen = gallery(store);
  screen.edit("Express 문장", source("첫 번째"));
  screen.edit("템플릿 이름", "가");
  screen.edit("언제 쓰는지", "첫 용도");
  await screen.press("저장");
  assert.deepEqual(store.values, { betterPaseoCompat: true,
    templates: [{ name: "가", description: "첫 용도", body: source("첫 번째") }] });

  screen = gallery(store);
  screen.go("내 템플릿");
  assert.ok(screen.show().includes("첫 용도"));
  assert.ok(screen.show().includes("1/5"));
  await screen.press("Playground로 불러오기");
  let nodes = screen.show();
  assert.equal(label(nodes, "Express 문장").props.value, source("첫 번째"));
  assert.equal(label(nodes, "템플릿 이름").props.value, "가");
  assert.equal(label(nodes, "언제 쓰는지").props.value, "첫 용도");
  assert.ok(action(nodes, "「가」에 덮어쓰기"));
  screen.edit("템플릿 이름", "나");
  screen.edit("언제 쓰는지", "두 번째 용도");
  await screen.press("저장");
  assert.deepEqual(store.values.templates.map(item => item.name), ["가", "나"]);

  screen.edit("템플릿 이름", "가");
  screen.edit("Express 문장", source("수정본"));
  await screen.confirmed("「가」에 덮어쓰기", "덮어쓰기 확인");
  assert.deepEqual(store.values.templates.map(item => item.name), ["가", "나"]);
  assert.equal(store.values.templates[0].body, source("수정본"));
  assert.equal(store.values.templates[1].body, source("첫 번째"));
  assert.ok(screen.show().includes("「가」 템플릿을 덮어썼습니다. 새 세션부터 반영됩니다."));
  await screen.confirmed("삭제", "삭제 확인");
  assert.deepEqual(store.values.templates.map(item => item.name), ["나"]);
  assert.equal(store.values.betterPaseoCompat, true);
  screen.go("Playground");
  nodes = screen.show();
  assert.ok(!action(nodes, "「가」에 덮어쓰기"));
  assert.ok(!nodes.some(node => node?.type === "Switch" || node?.type === "SettingsSwitch"));
});

test("the preview header opens the save form under the preview card, closes it, and a load opens it at the overwrite", async () => {
  const store = host({ betterPaseoCompat: true, templates: [{ name: "가", description: "용도", body: source("가") }] });
  const screen = gallery(store);
  screen.go("Playground");
  const sections = nodes => nodes.filter(node => node?.type === "Text" && node.props.accessibilityRole === "header")
    .map(node => node.props.children);
  let nodes = screen.show();
  assert.deepEqual(sections(nodes).filter(title => title !== "에이전트에게 지시"), ["Express 원문", "미리보기"],
    "맨 아래 별도 저장 섹션이 없다");
  assert.ok(!label(nodes, "템플릿 이름") && !nodes.includes("1/5"));
  const toggle = action(nodes, "템플릿으로 저장");
  assert.equal(toggle.props.accessibilityState.expanded, false);
  // 머리 버튼은 미리보기 제목과 같은 줄, 미리보기 카드보다 위에 있다.
  assert.ok(nodes.indexOf("미리보기") < nodes.indexOf(toggle) && nodes.indexOf(toggle) < nodes.indexOf("Express 문장을 입력하세요."));
  toggle.props.onPress();
  nodes = screen.show();
  const formAt = nodes.findIndex(node => node?.props?.testID === "agent-ui-template-save");
  assert.ok(nodes.indexOf("Express 문장을 입력하세요.") < formAt, "양식은 미리보기 카드 아래에 열린다");
  assert.ok(nodes.slice(formAt).includes(label(nodes, "템플릿 이름")) && nodes.slice(formAt).includes("1/5"), "개수 배지는 양식 안");
  assert.equal(action(nodes, "저장 접기").props.accessibilityState.expanded, true);
  assert.ok(!action(nodes, "템플릿으로 저장"));
  label(nodes, "템플릿 이름").props.onChangeText("입력 유지");
  action(nodes, "저장 접기").props.onPress();
  nodes = screen.show();
  assert.ok(!label(nodes, "템플릿 이름") && nodes.every(node => node?.props?.testID !== "agent-ui-template-save"));
  action(nodes, "템플릿으로 저장").props.onPress();
  assert.equal(label(screen.show(), "템플릿 이름").props.value, "입력 유지", "접어도 입력은 남는다");

  // 덮어쓰기 확인을 연 채 접으면 다시 열 때 확인이 남지 않는다.
  action(screen.show(), "저장 접기").props.onPress();
  await screen.press("Playground로 불러오기");
  nodes = screen.show();
  assert.ok(nodes.some(node => node?.props?.testID === "agent-ui-template-save"), "불러오면 양식이 열려 있다");
  assert.ok(action(nodes, "「가」에 덮어쓰기"));
  action(nodes, "「가」에 덮어쓰기").props.onPress();
  assert.ok(action(screen.show(), "덮어쓰기 확인"));
  action(screen.show(), "저장 접기").props.onPress();
  action(screen.show(), "템플릿으로 저장").props.onPress();
  assert.equal(action(screen.show(), "덮어쓰기 확인"), undefined);
  assert.equal(store.writes, 0);
});

test("validation, save failure and a stale revision preserve the original and display the reason", async () => {
  const original = { betterPaseoCompat: false,
    templates: [{ name: "가", description: "첫 용도", body: source("원본") }] };
  const store = host(original);
  const screen = gallery(store);
  await screen.press("Playground로 불러오기");
  screen.edit("Express 문장", 'surface("sample")\nroot = Text(');
  const nodes = screen.show();
  assert.equal(action(nodes, "「가」에 덮어쓰기").props.disabled, true);
  assert.ok(!nodes.some(node => typeof node === "string" && node.includes("잠긴 이유")));
  // 잠금을 지나쳐도 저장 전 검증이 막고 사유를 보여 준다.
  await screen.confirmed("「가」에 덮어쓰기", "덮어쓰기 확인");
  assert.ok(screen.show().some(node => node?.type === "Text" && node.props.accessibilityRole === "alert" &&
    /^줄 \d+:\d+ — /.test(node.props.children)));
  assert.equal(store.writes, 0);
  assert.deepEqual(store.values, original);

  screen.edit("Express 문장", source("수정본"));
  store.fail("호스트 쓰기가 실패했습니다.");
  await screen.confirmed("「가」에 덮어쓰기", "덮어쓰기 확인");
  assert.ok(screen.show().includes("호스트 쓰기가 실패했습니다."));
  assert.deepEqual(store.values, original);

  store.fail(undefined);
  await screen.press("「가」에 덮어쓰기");
  const stale = action(screen.show(), "덮어쓰기 확인");
  store.conflict();
  await stale.props.onPress();
  assert.ok(screen.show().includes("설정 리비전이 충돌했습니다."));
  assert.deepEqual(store.values, original);
});

test("My Templates overwrites one entry in place with the current Playground body and keeps the original on failure", async () => {
  const templates = [{ name: "가", description: "첫 용도", body: source("가 원본") },
    { name: "나", description: "둘째 용도", body: source("나 원본") },
    { name: "다", description: "셋째 용도", body: source("다 원본") }];
  const original = { betterPaseoCompat: true, templates };
  const store = host(original);
  const screen = gallery(store);
  const overwrite = index => {
    screen.go("내 템플릿");
    const found = actions(screen.show(), "현재 Playground 내용으로 「" + templates[index].name + "」 덮어쓰기");
    assert.equal(found.length, 1);
    return found[0];
  };
  const overwriteConfirmed = async index => {
    const writes = store.writes;
    await overwrite(index).props.onPress();
    assert.ok(screen.show().some(node => node?.props?.testID === "agent-ui-confirm"));
    assert.equal(store.writes, writes);
    return action(screen.show(), "덮어쓰기 확인").props.onPress();
  };
  assert.equal(overwrite(1).props.disabled, true);
  screen.edit("Express 문장", 'surface("sample")\nroot = Text(');
  assert.equal(overwrite(1).props.disabled, true);
  assert.ok(!screen.show().some(node => typeof node === "string" && node.includes("덮어쓸 수 없습니다")));

  // 글자 수 초과는 화면에 보이지 않는 이유라 누른 뒤 한 줄로 알린다.
  screen.edit("Express 문장", source("가".repeat(2100)));
  assert.equal(overwrite(1).props.disabled, false);
  await overwriteConfirmed(1);
  assert.ok(screen.show().some(node => node?.type === "Text" && node.props.accessibilityRole === "alert" &&
    node.props.children.includes("2000자")));
  assert.equal(store.writes, 0);
  assert.deepEqual(store.values, original);

  screen.edit("Express 문장", source("새 본문"));
  store.fail("호스트 쓰기가 실패했습니다.");
  await overwriteConfirmed(1);
  assert.ok(screen.show().includes("호스트 쓰기가 실패했습니다."));
  assert.deepEqual(store.values, original);

  store.fail(undefined);
  screen.edit("템플릿 이름", "가");
  screen.edit("언제 쓰는지", "양식 용도");
  await overwriteConfirmed(1);
  assert.deepEqual(store.values.templates, [templates[0], { ...templates[1], body: source("새 본문") }, templates[2]]);
  assert.ok(!screen.show().some(node => node?.props?.accessibilityRole === "alert"));
  assert.ok(screen.show().includes("「나」 템플릿을 덮어썼습니다. 새 세션부터 반영됩니다."));
  screen.go("Playground");
  assert.ok(!action(screen.show(), "「나」에 덮어쓰기"));
});

test("My Templates ranks load above overwrite and delete, and both changes wait for confirmation", async () => {
  const templates = [{ name: "가", description: "첫 용도", body: source("가 원본") },
    { name: "나", description: "둘째 용도", body: source("나 원본") }];
  const original = { betterPaseoCompat: true, templates };
  const store = host(original);
  const screen = gallery(store);
  screen.edit("Express 문장", source("새 본문"));
  screen.go("내 템플릿");
  const style = text => action(screen.show(), text).props.style({ pressed: false });
  assert.equal(style("「가」 Playground로 불러오기").backgroundColor, colors.accent);
  assert.equal(style("현재 Playground 내용으로 「가」 덮어쓰기").backgroundColor, colors.surface2);
  assert.equal(style("「가」 삭제").borderColor, colors.statusDanger);
  assert.equal(style("「가」 삭제").backgroundColor, "transparent");
  const confirmPanels = () => screen.show().filter(node => node?.props?.testID === "agent-ui-confirm");

  for (const [button, confirm, message] of [
    ["「가」 삭제", "삭제 확인", "「가」 템플릿을 삭제할까요?"],
    ["현재 Playground 내용으로 「가」 덮어쓰기", "덮어쓰기 확인", "「가」 원문을 현재 Playground 원문으로 덮어쓸까요?"],
  ]) {
    await action(screen.show(), button).props.onPress();
    assert.equal(confirmPanels().length, 1, button);
    assert.ok(screen.show().includes(message), button);
    assert.ok(action(screen.show(), confirm), button);
    action(screen.show(), "취소").props.onPress();
    assert.equal(confirmPanels().length, 0, button);
    assert.equal(store.writes, 0, button);
    assert.deepEqual(store.values, original, button);
  }

  await action(screen.show(), "「가」 삭제").props.onPress();
  await action(screen.show(), "삭제 확인").props.onPress();
  assert.deepEqual(store.values.templates, [templates[1]]);
  assert.ok(screen.show().includes("「가」 템플릿을 삭제했습니다."));
  assert.equal(confirmPanels().length, 0);
});

test("loading any template discards the save form's previous overwrite confirmation", async () => {
  const store = host({ betterPaseoCompat: true, templates: ["가", "나"].map(name =>
    ({ name, description: "용도", body: source(name) })) });
  const screen = gallery(store);
  const load = name => {
    screen.go("내 템플릿");
    action(screen.show(), "「" + name + "」 Playground로 불러오기").props.onPress();
  };
  load("가");
  action(screen.show(), "「가」에 덮어쓰기").props.onPress();
  assert.ok(action(screen.show(), "덮어쓰기 확인"));
  load("나");
  assert.ok(action(screen.show(), "「나」에 덮어쓰기"));
  assert.equal(action(screen.show(), "덮어쓰기 확인"), undefined);
  load("가");
  assert.equal(action(screen.show(), "덮어쓰기 확인"), undefined, "예전 대상으로 돌아와도 확인하지 않는다");
  action(screen.show(), "「가」에 덮어쓰기").props.onPress();
  load("가");
  assert.equal(action(screen.show(), "덮어쓰기 확인"), undefined, "같은 대상의 새 불러오기 역시 확인을 폐기한다");
  assert.equal(store.writes, 0);
  await screen.confirmed("「가」에 덮어쓰기", "덮어쓰기 확인");
  assert.equal(store.writes, 1);
});

test("valid template names form and list cannot collide with feedback destinations", async () => {
  const store = host({ betterPaseoCompat: true, templates: ["form", "list"].map(name =>
    ({ name, description: "용도", body: source(name) })) });
  const screen = gallery(store);
  screen.edit("Express 문장", source("수정본"));
  for (const name of ["form", "list"]) {
    screen.go("내 템플릿");
    action(screen.show(), "현재 Playground 내용으로 「" + name + "」 덮어쓰기").props.onPress();
    action(screen.show(), "덮어쓰기 확인").props.onPress();
    await new Promise(resolve => setImmediate(resolve));
    const message = "「" + name + "」 템플릿을 덮어썼습니다. 새 세션부터 반영됩니다.";
    assert.equal(screen.show().filter(node => node === message).length, 1, "목록 행에만 성공 결과 표시");
    screen.go("Playground");
    assert.ok(!screen.show().includes(message), "저장 양식에 목록 행 결과가 표시되지 않음");
  }
});

test("template feedback and pending writes belong only to the originating form or named row", async () => {
  const store = host({ betterPaseoCompat: true, templates: ["form", "list", "가"].map(name =>
    ({ name, description: "용도", body: source(name) })) });
  const screen = gallery(store);
  screen.edit("Express 문장", source("새 본문"));
  const rows = nodes => nodes.map((node, index) => node?.props?.testID === "agent-ui-template-row" ? index : -1).filter(i => i >= 0);
  const row = (nodes, index) => nodes.slice(rows(nodes)[index], rows(nodes)[index + 1]);
  const head = nodes => nodes.slice(0, rows(nodes)[0]);
  const tick = () => new Promise(resolve => setImmediate(resolve));
  for (const [index, name] of ["form", "list"].entries()) {
    screen.go("내 템플릿");
    const release = store.deferSave();
    action(screen.show(), "현재 Playground 내용으로 「" + name + "」 덮어쓰기").props.onPress();
    action(screen.show(), "덮어쓰기 확인").props.onPress();
    const progress = "「" + name + "」 템플릿을 덮어쓰는 중…";
    assert.ok(row(screen.show(), index).includes(progress));
    assert.ok(!head(screen.show()).includes(progress));
    assert.ok(!head(screen.show()).includes("저장 중…"));
    assert.equal(action(screen.show(), "「가」 삭제").props.disabled, true);
    screen.go("Playground");
    assert.ok(!screen.show().includes(progress) && !screen.show().includes("저장 중…"));
    release();
    await tick();
    const success = "「" + name + "」 템플릿을 덮어썼습니다. 새 세션부터 반영됩니다.";
    assert.ok(!screen.show().includes(success), "목록 행 결과가 저장 양식에 섞이면 안 된다");
    screen.go("내 템플릿");
    assert.ok(row(screen.show(), index).includes(success));
    assert.ok(!head(screen.show()).includes(success));
  }
  store.fail("쓰기 실패");
  action(screen.show(), "현재 Playground 내용으로 「form」 덮어쓰기").props.onPress();
  action(screen.show(), "덮어쓰기 확인").props.onPress();
  await tick();
  assert.ok(row(screen.show(), 0).includes("쓰기 실패"));
  screen.go("Playground");
  assert.ok(!screen.show().includes("쓰기 실패"));
  store.fail(undefined);
  screen.go("내 템플릿");
  const releaseDelete = store.deferSave();
  action(screen.show(), "「가」 삭제").props.onPress();
  action(screen.show(), "삭제 확인").props.onPress();
  assert.ok(row(screen.show(), 2).includes("「가」 템플릿을 삭제하는 중…"));
  assert.ok(!head(screen.show()).includes("저장 중…"));
  releaseDelete();
  await tick();
  assert.equal(rows(screen.show()).length, 2);
  assert.ok(head(screen.show()).includes("「가」 템플릿을 삭제했습니다."));

  screen.edit("템플릿 이름", "추가");
  screen.edit("언제 쓰는지", "용도");
  const releaseForm = store.deferSave();
  action(screen.show(), "저장").props.onPress();
  assert.ok(screen.show().includes("「추가」 템플릿을 저장 중…"));
  screen.go("내 템플릿");
  assert.ok(!screen.show().includes("저장 중…") && !screen.show().includes("「추가」 템플릿을 저장 중…"));
  releaseForm();
  await tick();
  screen.go("Playground");
  assert.ok(screen.show().includes("「추가」 템플릿을 저장했습니다. 새 세션부터 반영됩니다."));
});

test("template loading cannot modify the draft during an agent request and resumes after it ends", async () => {
  const store = host({ betterPaseoCompat: true, templates: [{ name: "가", description: "용도", body: source("불러온 원문") }] });
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const screen = gallery(store, {
    useRpc: () => async () => "mock",
    usePaseo: () => ({ agents: { create: async () => ({ id: "mock", run: () => pending }) } }),
  });
  screen.edit("Express 문장", source("지시 전"));
  screen.edit("템플릿 이름", "기존 이름");
  screen.edit("언제 쓰는지", "기존 용도");
  screen.go("내 템플릿");
  const staleLoad = action(screen.show(), "「가」 Playground로 불러오기");
  screen.edit("에이전트 지시문", "요청");
  const running = action(screen.show(), "에이전트에게 지시").props.onPress();
  staleLoad.props.onPress();
  assert.equal(label(screen.show(), "Express 문장").props.value, source("지시 전"));
  screen.go("내 템플릿");
  const load = action(screen.show(), "「가」 Playground로 불러오기");
  assert.equal(load.props.disabled, true);
  load.props.onPress();
  assert.ok(!label(screen.show(), "Express 문장"));
  screen.go("Playground");
  assert.equal(label(screen.show(), "Express 문장").props.value, source("지시 전"));
  assert.equal(label(screen.show(), "템플릿 이름").props.value, "기존 이름");
  assert.equal(label(screen.show(), "언제 쓰는지").props.value, "기존 용도");
  finish({ status: "idle", lastMessage: "```a2ui-express\n" + source("답변") + "\n```" });
  await running;
  screen.go("내 템플릿");
  assert.equal(action(screen.show(), "「가」 Playground로 불러오기").props.disabled, false);
  action(screen.show(), "「가」 Playground로 불러오기").props.onPress();
  assert.equal(label(screen.show(), "Express 문장").props.value, source("불러온 원문"));
  assert.equal(label(screen.show(), "템플릿 이름").props.value, "가");
});

test("the save form turns off only for visible gaps and reports duplicate names and the template limit after pressing", async () => {
  const store = host();
  const screen = gallery(store);
  screen.open();
  const form = () => {
    const nodes = screen.show();
    return nodes.slice(nodes.indexOf(nodes.find(node => node?.props?.testID === "agent-ui-template-save")));
  };
  const save = () => action(form(), "저장");
  let nodes = form();
  for (const field of ["템플릿 이름", "언제 쓰는지"]) {
    const at = nodes.indexOf(field);
    assert.ok(at >= 0, field);
    assert.ok(nodes.indexOf(label(nodes, field)) > at, field);
    assert.match(label(nodes, field).props.placeholder, /^예: /);
  }
  assert.ok(!nodes.includes("필수") && !nodes.includes("0/40") && !nodes.includes("0/200"));
  assert.ok(nodes.includes("0/5") && !nodes.includes("저장됨 0/5"));
  const sentences = nodes => nodes.filter(node => typeof node === "string" && /[.다요]$/.test(node));
  assert.deepEqual(sentences(nodes), [], "빈 양식에는 설명·잠김 사유 문장이 없다");
  assert.equal(save().props.disabled, true);

  // 눈에 보이는 이유: 빈 칸, 원문 검증 오류, 한도를 넘은 글자 수.
  screen.edit("템플릿 이름", "가");
  screen.edit("언제 쓰는지", "용도");
  assert.equal(save().props.disabled, true, "원문이 비어 있음");
  screen.edit("Express 문장", 'surface("sample")\nroot = Text(');
  assert.equal(save().props.disabled, true, "원문 검증 오류");
  screen.edit("Express 문장", source("본문"));
  assert.equal(save().props.disabled, false);
  screen.edit("템플릿 이름", "가".repeat(31));
  assert.ok(!form().includes("31/40"), "80% 미만이면 글자 수를 숨긴다");
  screen.edit("템플릿 이름", "가".repeat(32));
  assert.ok(form().includes("32/40"), "80% 이상이면 글자 수를 보인다");
  screen.edit("템플릿 이름", "가".repeat(41));
  assert.ok(form().includes("41/40"));
  assert.equal(save().props.disabled, true, "글자 수 초과");
  assert.deepEqual(sentences(form()), []);

  screen.edit("템플릿 이름", "가");
  await save().props.onPress();
  assert.deepEqual(store.values.templates.map(item => item.name), ["가"]);
  assert.ok(form().includes("「가」 템플릿을 저장했습니다. 새 세션부터 반영됩니다."));

  // 누른 뒤에야 알 수 있는 이유: 이름 중복, 최대 5개. 버튼은 켜져 있고 누르면 한 줄로 알린다.
  assert.equal(save().props.disabled, false, "이름 중복은 버튼을 끄지 않는다");
  await save().props.onPress();
  const duplicate = form().filter(node => node?.type === "Text" && node.props.accessibilityRole === "alert");
  assert.deepEqual(duplicate.map(node => node.props.children), ["같은 이름의 템플릿이 있습니다."]);
  assert.equal(store.values.templates.length, 1);

  const fullStore = host({ betterPaseoCompat: true, templates: ["1", "2", "3", "4", "5"].map(name =>
    ({ name, description: "용도", body: source(name) })) });
  const full = gallery(fullStore);
  full.edit("Express 문장", source("본문"));
  full.edit("템플릿 이름", "새 이름");
  full.edit("언제 쓰는지", "용도");
  const fullSave = () => action(full.show(), "저장");
  assert.equal(fullSave().props.disabled, false, "최대 개수도 버튼을 끄지 않는다");
  assert.ok(!full.show().some(node => typeof node === "string" && node.includes("최대")));
  await fullSave().props.onPress();
  assert.deepEqual(full.show().filter(node => node?.type === "Text" && node.props.accessibilityRole === "alert")
    .map(node => node.props.children), ["템플릿은 최대 5개까지 저장할 수 있습니다."]);
  assert.equal(fullStore.writes, 0);

  const loading = host();
  loading.setStatus("loading");
  const waiting = gallery(loading);
  waiting.open();
  nodes = waiting.show();
  assert.equal(label(nodes, "템플릿 이름").props.editable, false);
  assert.equal(action(nodes, "저장").props.disabled, true);
});

test("the save form shows one error line with a reload only when host settings fail to load", async () => {
  const form = screen => {
    const nodes = screen.show();
    return nodes.slice(nodes.indexOf(nodes.find(node => node?.props?.testID === "agent-ui-template-save")));
  };
  const alerts = nodes => nodes.filter(node => node?.type === "Text" && node.props.accessibilityRole === "alert")
    .map(node => node.props.children);
  const ready = gallery(host());
  ready.open();
  assert.deepEqual(alerts(form(ready)), []);
  assert.equal(action(form(ready), "다시 읽기"), undefined);
  for (const status of ["error", "invalid"]) {
    const store = host();
    store.setStatus(status);
    const screen = gallery(store);
    screen.open();
    assert.deepEqual(alerts(form(screen)), ["저장된 설정을 읽을 수 없습니다."], status);
    assert.equal(action(form(screen), "저장").props.disabled, true);
    await action(form(screen), "다시 읽기").props.onPress();
    assert.equal(store.reloads, 1, status);
  }
});

test("the body count appears from 80% of the template limit and an over-limit body turns save off", () => {
  const screen = gallery(host());
  screen.go("Playground");
  const sized = length => { const body = source(""); return source("가".repeat(length - [...body].length)); };
  screen.edit("템플릿 이름", "가");
  screen.edit("언제 쓰는지", "용도");
  const save = () => action(screen.show(), "저장");
  screen.edit("Express 문장", sized(1599));
  assert.ok(!screen.show().some(node => typeof node === "string" && /^\d+\/2000$/.test(node)), "80% 미만이면 숨긴다");
  screen.edit("Express 문장", sized(1600));
  assert.ok(screen.show().includes("1600/2000"));
  assert.equal(save().props.disabled, false);
  screen.edit("Express 문장", sized(2000));
  assert.ok(screen.show().includes("2000/2000"));
  assert.equal(save().props.disabled, false);
  screen.edit("Express 문장", sized(2001));
  assert.ok(screen.show().includes("2001/2000"));
  assert.equal(save().props.disabled, true, "본문 글자 수 초과");
});

test("both screens show host read and format failures and recover to default settings", async () => {
  for (const [file, component, status] of [
    ["client/gallery.tsx", "GalleryScreen", "error"],
    ["client/settings.tsx", "SettingsScreen", "invalid"],
    ["client/gallery.tsx", "GalleryScreen", "invalid"],
    ["client/settings.tsx", "SettingsScreen", "error"],
  ]) {
    const store = host();
    store.setStatus(status);
    const app = clientRenderer(file, { useSettings: store.useSettings });
    const show = () => app.render(app[component]);
    if (component === "GalleryScreen") action(show(), "내 템플릿").props.onPress();
    assert.equal(action(show(), "다시 읽기").props.error, status === "error" ? "호스트 읽기 실패" : "템플릿 형식 오류");
    action(show(), "다시 읽기").props.onPress();
    assert.equal(store.reloads, 1);
    store.fail("초기화 쓰기 실패");
    await action(show(), "기본값으로 되돌리기").props.onPress();
    assert.equal(action(show(), "기본값으로 되돌리기").props.error, "초기화 쓰기 실패");
    store.fail(undefined);
    await action(show(), "기본값으로 되돌리기").props.onPress();
    assert.equal(store.reloads, 2);
    assert.deepEqual(store.values, { betterPaseoCompat: false, templates: [] });
    assert.equal(action(show(), "기본값으로 되돌리기"), undefined);
    if (component === "SettingsScreen") {
      assert.deepEqual(show().filter(node => node?.type === "SettingsSwitch").map(node => node.props.label),
        ["Better Paseo 호환 모드"]);
    }
  }
});
