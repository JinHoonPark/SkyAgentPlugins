import assert from "node:assert/strict";
import { test } from "node:test";
import contribute from "../index.server.ts";
import { a2uiStrictSchema, display, exampleInput, isA2uiRenderTool } from "../shared/a2ui.ts";
import { validate } from "../server/validate.ts";

function fixture() {
  const input = structuredClone(exampleInput);
  const c = input.messages[0].createSurface.components;
  c[0].children.push("row", "check", "field", "button", "card");
  c.push(
    {id:"row", component:"Row", children:["divider"]},
    {id:"divider", component:"Divider"},
    {id:"check", component:"CheckBox", label:"동의", value:false},
    {id:"field", component:"TextField", label:"이름", value:""},
    {id:"button", component:"Button", child:"text", action:{event:{name:"send"}}},
    {id:"text", component:"Text", text:"보내기"},
    {id:"card", component:"Card", child:"text"});
  return input;
}
function setup(pages = [{entries:[],hasOlder:false}]) {
  let open, removed=false;
  const cleanup=contribute({handle(){},addHook(name,fn){ assert.equal(name,"agent.open.before"); open=fn; return ()=>{removed=true}; }});
  const calls=[];
  const context={agent:{id:"agent-a"},paseo:{agents:{ref(id){ calls.push(id); return {timeline:{async refetch(opts) {
    calls.push(opts.direction);
    return opts.direction === "tail" ? pages[0] : pages[1];
  }}}}}}};
  return {open,cleanup,context,calls,get removed(){return removed}};
}
async function tool(s=setup()) { return (await s.open({request:{tools:[]}})).tools[0]; }
async function execute(input,s=setup()) { return (await tool(s)).execute(input,s.context); }
const wrap=(name,payload)=>({version:"1.0",[name]:payload});
const id="retry-choice";
const event=(input,seq,output="UI를 표시했다.",name="paseo.a2ui_render",callId=String(seq),status="completed")=>({
  seqStart:seq,seqEnd:seq,item:{type:"tool_call",status,name,callId,detail:{type:"unknown",input,output}}
});
test("두 기록 이름만 인식한다",()=>{
  for(const n of ["paseo.a2ui_render","mcp__paseo__a2ui_render"]) assert.equal(isA2uiRenderTool(n),true);
  for(const n of ["a2ui_render","paseo.a2ui_render_x"]) assert.equal(isA2uiRenderTool(n),false);
});
test("아홉 부품과 네 메시지를 받는다",async()=>{
 const input=fixture();
 input.messages.push(wrap("updateComponents",{surfaceId:id,components:[{id:"text",component:"Text",text:"완료"}]}),
 wrap("updateDataModel",{surfaceId:id,path:"/x",value:1}),wrap("deleteSurface",{surfaceId:id}));
 assert.equal(a2uiStrictSchema.safeParse(input).success,true);
 assert.deepEqual(await execute(input),{text:"UI를 표시했다."});
});
test("순서대로 갱신하고 오류 시 원래 상태를 보존한다",()=>{
 const initial=validate(a2uiStrictSchema.parse(fixture()),new Map()).surface;
 const previous=new Map([[id,initial]]); const snapshot=structuredClone(initial);
 for (const path of [undefined,"/"]) {
  const result=validate(a2uiStrictSchema.parse({messages:[wrap("updateDataModel",{surfaceId:id,...(path?{path}:{}),value:{a:1}})]}),previous);
  assert.deepEqual(result.surface.data,{a:1});
 }
 const update=validate(a2uiStrictSchema.parse({messages:[
  wrap("updateDataModel",{surfaceId:id,path:"/a~1b/~0x",value:3}),
  wrap("updateDataModel",{surfaceId:id,path:"/a~1b/~0x",value:null}),
  wrap("updateComponents",{surfaceId:id,components:[{id:"text",component:"Text",text:"새 글"}]})
 ]}),previous);
 assert.deepEqual(update.surface.data["a/b"],{});
 assert.equal(update.surface.components.find(x=>x.id==="text").text,"새 글");
 const bad=validate(a2uiStrictSchema.parse({messages:[
  wrap("updateDataModel",{surfaceId:id,path:"/x",value:1}),
  wrap("updateComponents",{surfaceId:id,components:[{id:"text",component:"Text",text:"x"},{id:"text",component:"Text",text:"y"}]})
 ]}),previous);
 assert.match(bad.errors.join("\n"),/messages\[1\].*중복/);
 assert.deepEqual(bad.surface,snapshot); assert.deepEqual(previous.get(id),snapshot);
});
test("생성 이력과 삭제 이후 갱신을 거부한다",()=>{
 const initial=validate(a2uiStrictSchema.parse(fixture()),new Map()).surface;
 const existing=new Map([[id,initial]]);
 assert.match(validate(a2uiStrictSchema.parse(fixture()),existing).errors.join(),/이미 만든/);
 const dead=validate(a2uiStrictSchema.parse({messages:[wrap("deleteSurface",{surfaceId:id})]}),existing);
 assert.equal(dead.surface,null);
 assert.match(validate(a2uiStrictSchema.parse({messages:[wrap("updateDataModel",{surfaceId:id,value:{}})]}),new Map([[id,null]])).errors.join(),/삭제/);
 assert.match(validate(a2uiStrictSchema.parse({messages:[wrap("updateDataModel",{surfaceId:"absent",value:{}})]}),new Map()).errors.join(),/생성/);
 const same=fixture(); same.messages.push(structuredClone(same.messages[0]));
 assert.match(validate(a2uiStrictSchema.parse(same),new Map()).errors.join(),/이미 만든/);
 same.messages[1].createSurface.surfaceId="another";
 assert.match(validate(a2uiStrictSchema.parse(same),new Map()).errors.join(),/같은 ID/);
});
test("추천의 ID와 선택지 값을 검사한다",()=>{
 for(const recommendation of [{missing:"x"},{question:"wrong"},[]]){
  const input=fixture(); input.messages[0].createSurface.dataModel.recommended=recommendation;
  assert.match(validate(a2uiStrictSchema.parse(input),new Map()).errors.join(),/recommended/);
 }
});
test("연결 오류를 거부한다",()=>{
 for(const mutate of [
 c=>c[0].children.push("missing"),c=>c[0].id="not-root",c=>c[0].children.push("root"),
 c=>c.push({...c[0]})
 ]){
 const input=fixture();mutate(input.messages[0].createSurface.components);
 assert.ok(validate(a2uiStrictSchema.parse(input),new Map()).errors.length);
 }
});
test("두 페이지를 순서대로 읽고 중복과 실패 호출을 무시한다",async()=>{
 const input=fixture();
 const update={messages:[wrap("updateDataModel",{surfaceId:id,path:"/n",value:1})]};
 const s=setup([{entries:[event(update,2),event(input,4,{output:"UI를 표시했다."},"paseo.a2ui_render","1"),
  event(input,3,"오류: UI를 표시했다.","paseo.a2ui_render","fail")],hasOlder:true,startCursor:"cursor"},
 {entries:[event(input,1)],hasOlder:false}]);
 const r=await execute({messages:[wrap("updateDataModel",{surfaceId:id,path:"/n",value:2})]},s);
 assert.deepEqual(r,{text:"UI를 표시했다."});
 assert.deepEqual(s.calls,["agent-a","tail","before"]);
 assert.match((await execute(input,s)).text,/이미 만든/);
});
test("옛 성공 문구의 기록은 재생하지 않는다",async()=>{
 const input=fixture();
 const old = structuredClone(input);
 delete old.messages[0].createSurface.dataModel;
 const s=setup([{entries:[event(old,1,{output:"카드를 표시했다."},"mcp__paseo__a2ui_render")],hasOlder:false}]);
 assert.deepEqual(await execute(input,s),{text:"UI를 표시했다."});
 assert.deepEqual(await execute({messages:[wrap("updateDataModel",{surfaceId:id,value:{changed:true}})]},s),{
  isError:true,text:"messages[0].updateDataModel.surfaceId: 아직 생성되지 않았거나 삭제된 UI다",
 });
});
test("기록 조회 오류는 거부한다",async()=>{
 const s=setup([{entries:[],hasOlder:false,error:"불가"}]);
 assert.match((await execute(fixture(),s)).text,/messages: 기록 조회 실패/);
 const unreadable=setup([{entries:[event({messages:[]},1,{content:[{type:"text",text:"UI를 표시했다."}]})],hasOlder:false}]);
 assert.deepEqual(await execute(fixture(),unreadable),{isError:true,text:"messages: 기록 조회 실패: Error: 성공 기록의 입력을 읽을 수 없다"});
});
test("UTF-8 크기와 원본 추가 속성을 검사한다",async()=>{
 const input=fixture();const model=input.messages[0].createSurface.dataModel;model.padding="";
 const n=65536-Buffer.byteLength(JSON.stringify(input));model.padding="가".repeat(Math.floor(n/3))+"a".repeat(n%3);
 assert.equal(Buffer.byteLength(JSON.stringify(input)),65536);assert.deepEqual(await execute(input),{text:"UI를 표시했다."});
 model.padding+="a";assert.match((await execute(input)).text,/64 KiB/);
 const extra=fixture();extra.extra="a".repeat(65536);assert.match((await execute(extra)).text,/64 KiB/);
});
test("훅은 지침과 도구를 보존하고 오류 시 원본을 반환한다",async(t)=>{
 const s=setup();const request={tools:[{name:"old"}],appendSystemPrompt:["원본"]};
 const result=await s.open({request});assert.equal(result.tools.length,2);assert.equal(result.appendSystemPrompt[0],"원본");
 assert.equal(result.tools[0],request.tools[0]);
 const directive = result.appendSystemPrompt[1];
 const description = result.tools[1].description;
 for (const text of ["AGENT-UI-FREEFORM-M1","사용자와 대화하는 팀장 에이전트만 쓰고 워커로 지시받은 에이전트는 쓰지 않는다",
  "질문이 여럿이면 한 UI에 모아 낸다","한 턴에 질문 UI는 하나","ChoicePicker의 label 필수","질문 UI를 낸 뒤 턴 종료",
  "질문 도구와 권한 승인","한 번 교정","같은 질문과 선택지","결정 받기","입력 받기","결과 요약",
  "보내기","입력창에 담기","[이전]","[다음]","N/M 선택됨","(미선택)","응답됨 잠금"]) assert.ok(directive.includes(text),text);
 for (const copy of [directive,description]) {
  for (const text of ["Column","Row","Card","Text","Divider","Button","ChoicePicker","CheckBox","TextField",
    "createSurface","updateComponents","updateDataModel","deleteSurface","required","dataModel.recommended",
    "mutuallyExclusive","multipleSelection","shortText","longText","spaceEvenly"]) assert.ok(copy.includes(text),text);
  for (const name of ["DateTimeInput","Image","Video","AudioPlayer","agentFunctionResponse","callRendererFunction",
    "openUrl","Icon","List","Tabs","Modal","Slider"]) assert.doesNotMatch(copy,new RegExp("\\b"+name+"\\b"));
 }
 const log=t.mock.method(console,"error",()=>{});const broken={get tools(){throw Error("oops")}};
 assert.equal(await s.open({request:broken}),broken);assert.equal(log.mock.calls.length,1);
 s.cleanup();assert.equal(s.removed,true);
});

const partsPath = "messages[0].createSurface.components";
const errorCases = [
 ["부품", s=>s.components[1].component="Image", partsPath+"[1].component", "지원하지 않는 부품"],
 ["메시지", (s,m)=>{m.unsupported={};delete m.createSurface}, "messages[0].unsupported", "지원하지 않는 메시지"],
 ["열거값", s=>s.components[1].variant="bad", partsPath+"[1].variant", "허용값"],
 ["라벨", s=>delete s.components[1].label, partsPath+"[1].label", "필수 속성이 없다"],
 ["필수", s=>delete s.components[1].value, partsPath+"[1].value", "필수 속성이 없다"],
 ["URL", s=>s.components[7].action={url:"https://example.com"}, partsPath+"[7].action.url", "URL 열기는 지원하지 않는다"],
 ["버튼 이벤트", s=>s.components[7].action.event.name="openUrl", partsPath+"[7].action.event.name", "URL 열기는 지원하지 않는다"],
 ["버튼 함수", s=>s.components[7].action={functionCall:{"@call":"openUrl",args:{url:"https://example.com"}}},
   partsPath+"[7].action.functionCall.@call", "URL 열기는 지원하지 않는다"],
 ...["openUrl","formatString"].map(name => [name,
   s=>s.components[6]["@checks"]=[{condition:{"@call":name,args:{value:"x"}}}],
   partsPath+"[6].@checks[0].condition.@call","함수 required만 허용"]),
 ["자식", s=>s.components[0].children.push("missing"), partsPath+"[0].children[7]", "존재하지 않는 ID"],
 ["루트", s=>s.components[0].id="other", partsPath, "root 부품이 없다"],
 ["추천 질문", s=>s.dataModel.recommended={other:"x"}, "messages[0].createSurface.dataModel.recommended.other", "ChoicePicker가 없다"],
 ["추천 값", s=>s.dataModel.recommended={question:"x"}, "messages[0].createSurface.dataModel.recommended.question", "선택지 값이 아니다"],
 ["추천 형식", s=>s.dataModel.recommended=[], "messages[0].createSurface.dataModel.recommended", "객체가 필요하다"],
];
for(const [name,mutate,path,reason] of errorCases) test("오류 경로와 이유: "+name,async()=>{
 const input=fixture();
 mutate(input.messages[0].createSurface,input.messages[0]);
 const result=await execute(input);
 assert.equal(result.isError,true);
 assert.ok(result.text.split("\n").some(line=>line.startsWith(path+": ") && line.includes(reason)),result.text);
 const prior=new Map();
 const parsed=a2uiStrictSchema.safeParse(input);
 if (parsed.success) assert.equal(validate(parsed.data,prior).surface,undefined);
 assert.equal(prior.size,0);
});

test("두 번째 메시지의 오류 경로와 전체 미적용",async()=>{
 const input=fixture();input.messages.push(wrap("updateDataModel",{surfaceId:"other",value:{}}));
 const result=await execute(input);
 assert.deepEqual(result,{isError:true,text:"messages[1].updateDataModel.surfaceId: 한 호출에 같은 ID만 사용한다"});
 const prior=new Map();
 assert.equal(validate(a2uiStrictSchema.parse(input),prior).surface,undefined);
 assert.equal(prior.size,0);
 const s=setup([{entries:[event(input,1,{isError:true,content:[{type:"text",text:result.text}]})],hasOlder:false}]);
 assert.deepEqual(await execute(fixture(),s),{text:"UI를 표시했다."});
});
test("전체 데이터 모델 null은 지워지고 추천 갱신은 검증한다",()=>{
 const initial=validate(a2uiStrictSchema.parse(fixture()),new Map()).surface;const map=new Map([[id,initial]]);
 let result=validate(a2uiStrictSchema.parse({messages:[wrap("updateDataModel",{surfaceId:id,value:null})]}),map);
 assert.equal(result.surface.data,null);
 result=validate(a2uiStrictSchema.parse({messages:[wrap("updateDataModel",{surfaceId:id,path:"/recommended/question",value:"bad"})]}),map);
 assert.deepEqual(result.errors,["messages[0].updateDataModel.value: 선택지 값이 아니다"]);
 assert.equal(result.surface,initial);
 result=validate(a2uiStrictSchema.parse({messages:[wrap("updateDataModel",{surfaceId:id,path:"/recommended",value:{question:"bad"}})]}),map);
 assert.deepEqual(result.errors,["messages[0].updateDataModel.value.question: 선택지 값이 아니다"]);
 const other={id:"text",component:"Text",text:"별개 갱신"};
 const question={...initial.components[1],options:[{label:"기존 설정",value:"fixed"}]};
 result=validate(a2uiStrictSchema.parse({messages:[wrap("updateComponents",{surfaceId:id,components:[other,question]})]}),map);
 assert.deepEqual(result.errors,["messages[0].updateComponents.components[1].options: 선택지 값이 아니다"]);
 assert.equal(result.surface,initial);
 result=validate(a2uiStrictSchema.parse({messages:[wrap("updateComponents",{surfaceId:id,components:[{id:"question",component:"Text",text:"질문 대체"}]})]}),map);
 assert.deepEqual(result.errors,["messages[0].updateComponents.components[0].component: ChoicePicker가 없다"]);
});
test("없는 하위 키를 삭제해도 부모 키를 만들지 않는다",()=>{
 const initial=validate(a2uiStrictSchema.parse(fixture()),new Map()).surface;
 const map=new Map([[id,initial]]);
 const input=a2uiStrictSchema.parse({messages:[wrap("updateDataModel",{surfaceId:id,path:"/absent/key",value:null})]});
 const result=validate(input,map);
 assert.deepEqual(result.errors,[]);
 assert.deepEqual(result.surface.data,initial.data);
});
test("배열 원소 갱신과 삭제를 적용하고 배열 속성 접근은 경로 오류로 돌려준다",()=>{
 const initial=validate(a2uiStrictSchema.parse(fixture()),new Map()).surface;
 const map=new Map([[id,initial]]);
 const replace=wrap("updateDataModel",{surfaceId:id,value:["a","b"]});
 const check=(path,value)=>validate(a2uiStrictSchema.parse({messages:[
  replace,wrap("updateDataModel",{surfaceId:id,path,value})
 ]}),map);
 assert.deepEqual(check("/1","c").surface.data,["a","c"]);
 const deleted=check("/0",null).surface.data;
 assert.deepEqual(deleted,[null,"b"]);
 assert.equal(display({"@path":"/1"},deleted),"b");
 for (const path of ["/2","/8"]) assert.deepEqual(check(path,null).surface.data,["a","b"]);
 const invalid=check("/length","c");
 assert.equal(invalid.surface,initial);
 assert.deepEqual(invalid.errors,["messages[1].updateDataModel.path: 배열의 유효한 원소 위치가 필요하다"]);
});
test("실행 중 호출과 다른 에이전트는 이력에 포함하지 않는다",async()=>{
 const input=fixture();const s=setup([{entries:[event(input,1,"UI를 표시했다.","paseo.a2ui_render","running","running")],hasOlder:false}]);
 assert.deepEqual(await execute(input,s),{text:"UI를 표시했다."});assert.equal(s.calls[0],"agent-a");
});
test("추가 입력 속성도 도구의 느슨한 스키마를 통과하여 크기 검사에 포함된다",async()=>{
 const input=fixture();input.extra="x".repeat(65536);const t=await tool();
 assert.equal(t.input.parse(input).extra,input.extra);
 assert.match((await t.execute(t.input.parse(input),setup().context)).text,/64 KiB/);
});

test("필수 값과 템플릿 자식의 정확한 경로를 보고한다", async () => {
  const fixtureWithoutValue = fixture();
  delete fixtureWithoutValue.messages[0].createSurface.components[1].value;
  assert.deepEqual(await execute(fixtureWithoutValue), {
    isError: true,
    text: "messages[0].createSurface.components[1].value: 필수 속성이 없다",
  });
  const fixtureWithMissingChild = fixture();
  fixtureWithMissingChild.messages[0].createSurface.components[0].children = { componentId: "missing", path: "/items" };
  assert.deepEqual(await execute(fixtureWithMissingChild), {
    isError: true,
    text: "messages[0].createSurface.components[0].children.componentId: 존재하지 않는 ID missing",
  });
});

test("성공 기록의 부품 갱신과 삭제를 순번으로 재생한다", async () => {
 const deleted = {messages:[wrap("deleteSurface",{surfaceId:id})]};
 const patch = {messages:[wrap("updateComponents",{surfaceId:id,components:[{id:"extra",component:"Text",text:"새 부품"}]})]};
 const update = {messages:[wrap("updateComponents",{surfaceId:id,components:[{id:"root",component:"Card",child:"extra"}]})]};
 const entries = [event(patch,2),event(fixture(),1)];
 assert.deepEqual(await execute(update,setup([{entries,hasOlder:false}])),{text:"UI를 표시했다."});
 const s = setup([{entries:[event(deleted,3),...entries],hasOlder:false}]);
 assert.deepEqual(await execute(update,s),{isError:true,text:"messages[0].updateComponents.surfaceId: 아직 생성되지 않았거나 삭제된 UI다"});
 assert.deepEqual(await execute(fixture(),s),{isError:true,text:"messages[0].createSurface.surfaceId: 이미 만든 UI ID다"});
});

test("지원하는 조건, 경로 바인딩, URL이 있는 표시 글을 받는다",async()=>{
 const input=fixture();
 const parts=input.messages[0].createSurface.components;
 input.messages[0].createSurface.dataModel.name="이름";
 parts[5]["@checks"]=[{condition:{"@path":"/consent"}}];
 parts[6].value={"@path":"/name"};
 parts[6]["@checks"]=[{condition:{"@call":"required",args:{value:{"@path":"/name"}}}}];
 parts[8].text="안내 https://example.com";
 parts[1].label={"@path":"/title"};
 parts[7].action.event={name:"custom",context:{answer:{"@path":"/name"}},userMessage:{"@path":"/text"}};
 assert.deepEqual(await execute(input),{text:"UI를 표시했다."});
 assert.equal(display(parts[6].value,input.messages[0].createSurface.dataModel),"이름");

 parts[6].value={path:"/name"};
 assert.deepEqual(await execute(input),{
   isError:true,text:"messages[0].createSurface.components[6].value: 경로 바인딩에는 @path가 필요하다",
 });
 const s=setup([{entries:[event(input,1)],hasOlder:false}]);
 const update={messages:[wrap("updateDataModel",{surfaceId:id,path:"/name",value:"갱신"})]};
 assert.deepEqual(await execute(update,s),{isError:true,text:"messages: 기록 조회 실패: Error: 성공 기록의 입력을 읽을 수 없다"});
});

test("required 함수의 누락 인자를 정확히 진단한다",async()=>{
 const input=fixture();
 input.messages[0].createSurface.components[6]["@checks"]=[{condition:{"@call":"required",args:{}}}];
 assert.deepEqual(await execute(input),{
   isError:true,text:"messages[0].createSurface.components[6].@checks[0].condition.args.value: 필수 속성이 없다",
 });
});
