import assert from "node:assert/strict";
import {spawnSync,execFileSync} from "node:child_process";
import {mkdirSync,mkdtempSync,readFileSync,realpathSync,writeFileSync} from "node:fs";
import vm from "node:vm";

const root=realpathSync(mkdtempSync("scratch/generate-"));
const repo={root,on:"ssh-project"};
const git=(...args)=>execFileSync("git",args,{cwd:root});
git("init","-q","-b","main");
writeFileSync(root+"/tracked","staged line\n");
git("add","tracked");
writeFileSync(root+"/tracked","private unstaged line\n");

const tasks=[],calls=[],prefs=new Map();
const cx={spawn(fn){tasks.push(fn(cx));},notify(){}};
const drain=async()=>{while(tasks.length)await tasks.shift();};
const input={new:()=>({text:"",on(k,fn){if(k==="change")this.change=fn;},value(){return this.text;},
  set_value(text){this.text=text;this.change?.({},cx);},set_selected_range(){},focus(){}})};
let duringGeneration=()=>{},historyReads=0;
const exec=async(cmd,args,opts)=>{
  if(cmd==="git"){
    assert.equal(opts.on,repo.on);
    assert.equal(opts.cwd,root);
    if(args.includes("log")){
      historyReads++;
      assert(args.includes("--no-merges") && args.includes("-12"));
    }
    const r=spawnSync(cmd,args,{cwd:root,encoding:"utf8"});
    return {code:r.status,stdout:r.stdout,stderr:r.stderr};
  }
  calls.push({cmd,args,on:opts.on});
  duringGeneration();
  return {code:0,stdout:"Add tracked file"};
};
function load(file,names,env={}){
  const code=readFileSync("mods/herdr-git-workspace-git/"+file+".js","utf8").replace(/^import .*$/gm,"").replaceAll("export ","");
  return vm.runInNewContext(code+"\n;({"+names+"})",env);
}
const api=load("git","status,git,patch,guard,stage,historyStyle",{exec});
const lookups=[];
const agentApi=load("agents","installed,generate",{
  exec, knownAgents:async({on})=>{
    lookups.push(on);
    if(on==="offline")throw new Error("Host disconnected");
    return [{key:"codex",name:"Codex",installed:true,run:["codex","--no-daemon"]}];
  },
});
const {Dialog,generationHosts}=load("dialogs","Dialog,generationHosts",{
  ...api,...agentApi,models:async()=>[],checking:()=>false,EditorState:input,InputState:input,
  localStorage:{getItem:k=>prefs.get(k)??null,setItem:(k,v)=>prefs.set(k,v)},
  machines:()=>[{name:null,layout:"ready"},{name:"ssh-tools",layout:"ready"},{name:"offline",layout:"unavailable"}],
});
const {Changes}=load("changes","Changes",{...api,PatchPane:class {}});
assert.deepEqual(Array.from(generationHosts(repo),host=>host.value),[repo.on,null,"ssh-tools"]);
assert.deepEqual(Array.from(generationHosts({on:null}),host=>host.value),[null]);
const inline=Object.create(Changes.prototype);
Object.assign(inline,{repo,preview:{},pick(){}});
const form=inline.form=new Dialog({mode:"commit",repo,inline},cx);
inline.update(await api.status(repo),cx);
await drain();
assert.equal(form.s.staged[0].add,1);
for(const host of [repo.on,null,"ssh-tools"]){
  form.discover(host,cx);
  await drain();
  assert.equal(lookups.at(-1),host);
  form.run("Generate",cx);
  await drain();
  assert.equal(form.error,"");
  assert.equal(form.message.value(),"Add tracked file");
  const call=calls.at(-1);
  assert.equal(call.on,host);
  assert.equal(call.args[0],"--no-daemon");
  assert.match(call.args.at(-1),/staged line/);
  assert.match(call.args.at(-1),/concise imperative/);
  assert.doesNotMatch(call.args.at(-1),/private unstaged/);
}
assert.equal(historyReads,0,"Skip git log on an unborn branch");
// A repository without history falls back to a concise subject. Once there
// is history, send only format hints to the selected machine.
git("-c","user.name=Test","-c","user.email=test@example.org","commit","-qm","fix(secret-component): 修复私密内容");
git("add","tracked");
inline.update(await api.status(repo),cx);
await drain();
form.run("Generate",cx);await drain();
assert.equal(form.error,"");
assert.match(calls.at(-1).args.at(-1),/type\(scope\):/);
assert.match(calls.at(-1).args.at(-1),/Chinese/);
assert.doesNotMatch(calls.at(-1).args.at(-1),/secret-component|私密/);
assert.equal(historyReads,1);
form.style="conventional";
form.run("Generate",cx);await drain();
assert.match(calls.at(-1).args.at(-1),/Conventional Commits/);
assert.doesNotMatch(calls.at(-1).args.at(-1),/Chinese/);
assert.equal(historyReads,1,"Conventional Commits must skip history");
prefs.set("git-source-ssh-project","host:ssh-tools");
const reopened=new Dialog({mode:"commit",repo,inline},cx);
await drain();
assert.equal(reopened.on,"ssh-tools");
prefs.set("git-source-ssh-project","host:offline");
const attempts=lookups.length;
const offline=new Dialog({mode:"commit",repo,inline},cx);
await drain();
assert.deepEqual(lookups.slice(attempts),["offline"]);
assert.equal(offline.agent,null);
assert.match(offline.agentNote,/Try another machine/);
duringGeneration=()=>form.message.set_value("user edit");
form.run("Generate",cx);await drain();
assert.match(form.error,/edits were kept/);
assert.equal(form.message.value(),"user edit");
duringGeneration=()=>{writeFileSync(root+"/tracked","changed again");git("add","tracked");};
form.run("Generate",cx);await drain();
assert.match(form.error,/Staged files changed/);
assert.equal(form.message.value(),"user edit");
const count=calls.length;
form.run("Generate",cx);await drain();
assert.match(form.error,/Staged files changed/);
assert.equal(calls.length,count);
console.log("PASS Generate after numstat, local and SSH routing, edit and index guards");

// Filtering must never replace the full index snapshot used by guard or Generate.
mkdirSync(root+"/src");
for(const path of ["src/Test file.ts","src/中文[1].ts","other.ts"])writeFileSync(root+"/"+path,"sample");
inline.listScroll={scroll_to_item(i){assert.equal(i,0);}};
inline.pick=function(f,staged){this.preview.file=f;this.staged=staged;};
inline.update(await api.status(repo),cx);await drain();
form.search.set_value("  SRC/  ");
const matches=()=>Array.from(form.groups()[0].items,f=>f.path);
assert.deepEqual(matches(),["src/Test file.ts","src/中文[1].ts"]);
assert.equal(inline.preview.file.path,"src/Test file.ts");
form.run("Stage",cx,matches());await drain();
assert.equal(form.error,"");
assert.equal(form.s.staged.length,3);
assert.equal(form.s.changes[0].path,"other.ts");
assert.equal(form.groups()[0].key,"staged");
assert.equal(inline.staged,true);
form.search.set_value("中文[1]");
assert.deepEqual(matches(),["src/中文[1].ts"]);
form.run("Unstage",cx,matches());await drain();
assert.equal(form.error,"");
assert.deepEqual(Array.from(form.s.staged,f=>f.path),["src/Test file.ts","tracked"]);
form.search.set_value("missing");
assert.equal(form.groups().length,0);
assert.equal(inline.preview.file,undefined);
form.search.set_value("");
assert.equal(form.groups().length,2);
assert.equal(form.s.count,4);
console.log("PASS path filtering, Unicode, literal filtered stage/unstage and preview selection");
