import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";

// Record native widget options and geometry along the real Generate → compose path.
const nodes=[],tasks=[],prefs=new Map();
function widget(kind){
  const calls=new Map();
  const node=new Proxy({}, {get(_,key,el){return (...args)=>{
    calls.set(key,args);
    if(key==="when" && args[0])args[1](el);
    return el;
  };}});
  nodes.push({kind,calls,node});
  return node;
}
const cx={spawn(fn){tasks.push(fn(cx));},notify(){}};
const drain=async()=>{while(tasks.length)await tasks.shift();};
const state={new:options=>{
  const listeners={};
  return {options,text:"",on(key,fn){listeners[key]=fn;},value(){return this.text;},
    set_value(text){this.text=text;this.cursor=text.length;listeners.change?.({},cx);},
    set_selected_range(range){this.cursor=range.start;},
    focus(){listeners.focus?.({},cx);},blur(){listeners.blur?.({},cx);}};
}};
const text="fix(ui): keep the generated message readable\n\n"+"Long explanation 中文 ".repeat(100);
const env=vm.createContext({
  div:widget,v_flex:widget,h_flex:widget,svg:widget,theme:()=>({}),Popover:{new:widget},
  Input:{new:widget},Editor:{new:widget},
  InputState:state,EditorState:state,checking:()=>false,
  installed:async()=>[{key:"codex",name:"Codex"}],models:async()=>[],
  localStorage:{getItem:k=>prefs.get(k),setItem:(k,v)=>prefs.set(k,v)},guard:async()=>{},patch:async()=>"diff",
  generate:async()=>text,
});
const source=name=>readFileSync("mods/herdr-git-workspace-git/"+name+".js","utf8")
  .replace(/^import .*$/gm,"").replaceAll("export ","");
const Dialog=vm.runInContext(source("ui")+"\n"+source("dialogs")+"\n;Dialog",env);
const inline={width:360,height:640};
let draft;
const params={mode:"commit",repo:{on:null,root:"/repo"},inline,saveDraft:value=>draft=value};
const form=new Dialog(params,cx);
form.s={staged:[{}],conflicts:[],oid:""};
await drain();
const draw=()=>{nodes.length=0;form.compose();};
const byId=id=>nodes.find(n=>n.calls.get("id")?.[0]===id)?.calls;
const field=()=>nodes.find(n=>n.kind===form.message).calls;
draw();
assert(byId("message-placeholder"));
assert(nodes.some(n=>n.kind==="mods/herdr-git-workspace-forge/expand.svg"));
assert.equal(byId("message-size").get("tooltip")[0],"Expand commit message");
assert.equal(form.style,"history");
const lastAction=()=>nodes.find(n=>n.node===byId("agent-bar").get("child")[0]).calls.get("id")[0];
assert(!byId("message-style-info"));
assert.equal(lastAction(),"generate");
assert.match(byId("Message style0").get("tooltip")[0],/12 recent non-merge commits/);
assert.match(byId("Message style1").get("tooltip")[0],/fix\(ui\):/);
byId("Message style1").get("on_click")[0]({},cx);
draw();
assert(!byId("message-style-info"));
assert.equal(new Dialog(params,cx).style,"conventional");
assert.equal(new Dialog({...params,repo:{on:null,root:"/other"}},cx).style,"history");
await drain();
form.run("Generate",cx);
draw();
assert.equal(byId("Message style1"),undefined);
assert.equal(lastAction(),"generating");
assert.equal(byId("generate"),undefined);
assert.match(form.phase,/Reading/);
const animating=nodes.some(n=>n.calls.has("spin"));
await drain();
assert.equal(form.error,"");
draw();
assert.equal(form.message.value(),text);
assert.equal(draft,text);
assert(!byId("message-placeholder"));
assert.equal(form.message.cursor,0,"Show the subject first after generating a long message");
assert(animating,"A visible spinner must run throughout generation");
assert(!nodes.some(n=>n.calls.has("spin")),"Stop the spinner after generation");
assert.equal(form.message.options.soft_wrap,true);
assert(field().has("size_full"));
const expanded=byId("message-viewport").get("h")[0];
assert(expanded>130 && expanded<inline.height/2);
assert(byId("message-viewport").has("overflow_hidden"));
assert(nodes.some(n=>n.kind==="mods/herdr-git-workspace-forge/restore.svg"));
assert.equal(byId("message-size").get("tooltip")[0],"Collapse commit message");
byId("message-size").get("on_click")[0]({},cx);
draw();
assert(byId("message-viewport").get("h")[0]<expanded);
assert.equal(form.message.value(),text);
form.message.focus();
draw();
assert.equal(byId("message-viewport").get("h")[0],expanded);
inline.height=420;
draw();
assert(byId("message-viewport").get("h")[0]<expanded);
env.generate=async()=>{throw new Error("Agent failed");};
form.run("Generate",cx);
await drain();
draw();
assert.match(form.error,/Agent failed/);
assert(!byId("generating"));
assert.equal(form.phase,"");
assert.equal(form.message.value(),text);
console.log("PASS generation animation, subject first, scrollable editor and inline expansion");

Object.assign(env,{
  checking:()=>true,machines:()=>[],settings:()=>({zoom:1}),
  ScrollHandle:{new:()=>({scroll_to_item(){}})},Scrollbar:{vertical:widget},
  PatchPane:class {patch(){return widget();}},
});
const Changes=vm.runInContext(source("changes")+"\n;Changes",env);
const panel=new Changes(cx);
panel.height=650;
panel.repo={on:"studio-dev",root:"/repo"};
const search=panel.form=new Dialog({mode:"commit",repo:panel.repo,inline:panel},cx);
search.loading=false;
search.agent={name:"Codex"};search.agents=[search.agent];
search.s={staged:[{path:"src/file.ts",mark:"M"}],conflicts:[],branch:"main",count:3,
  changes:[{path:"src/file.ts",mark:"M"},{path:"src/test.ts",mark:"?"},{path:"README",mark:"M"}]};
panel.pick=function(f,staged){this.preview.file=f;this.staged=staged;};
const render=()=>{nodes.length=0;panel.render(cx);};
const shows=text=>nodes.some(n=>n.calls.get("child")?.[0]===text);
for(const width of [280,299,300,320,380,479,480,560]){
  panel.width=width;
  render();
  const w=id=>byId(id).get("w")[0];
  assert.equal(lastAction(),"generate");
  assert(w("Message style")+(width<480?w("Machine"):0)+64<=width);
  assert(w("Agent")+(width>=480?w("Machine")+3:0)+w("generate")+32+9+1+9+22+34<=width);
}
byId("group-changes").get("on_click")[0]({},cx);
render();
assert(!shows("README"));
search.search.set_value("src/");
render();
assert(shows("2 / 3"),"A partially staged file counts once");
assert(shows("Stage matches") && shows("Unstage matches"));
assert(!shows("README") && shows("test.ts"));
assert(shows("1 staged total"));
let paths;
search.run=(action,cx,files)=>{assert.equal(action,"Stage");paths=Array.from(files);};
byId("all-Stage").get("on_click")[0]({},cx);
assert.deepEqual(paths,["src/file.ts","src/test.ts"]);
search.search.set_value("nothing");
render();
assert(shows("No matching files") && !byId("all-Stage"));
byId("clear-search").get("on_click")[0]({},cx);
render();
assert(shows("README") && !byId("clear-search"));
console.log("PASS responsive Changes controls, collapsed groups, search counts, scoped actions and reset");
