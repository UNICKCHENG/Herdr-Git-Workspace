import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = name => readFileSync("mods/herdr-git-workspace-files/"+name+".js","utf8")
  .replace(/^import .*$/gm,"").replaceAll("export default ","").replaceAll("export ","");
const tasks = [], calls = [], prefs = new Map(), disk = new Map();
const cx = { spawn(fn) { tasks.push(fn(cx)); }, notify() {}, timer:{after() {}} };
const drain = async () => { while(tasks.length) await tasks.shift(); };
let writes=0, reads=0, exits=0;
function editor({value,readonly,soft_wrap}) {
  let range={start:0,end:0};
  return {
    readonly, soft_wrap, value:()=>value, set_value(v){value=v; this.change?.({},cx);},
    set_soft_wrap(wrap){this.soft_wrap=wrap;}, selected_range:()=>range, set_selected_range(r){range=r;},
    on(name,handler){this[name]=handler;}, focus(){}, blur(){}, release(){this.released=true;},
  };
}
const context = vm.createContext({
  URL, Buffer, loadAsset:async()=> "data/test.png", removeAsset:async()=>{}, markdownParts:()=>[],
  View:class {}, EditorState:{new:editor}, window:()=>({platform:"macos"}), theme:()=>({}),
  settings:()=>({}), localStorage:{getItem:k=>prefs.get(k),setItem:(k,v)=>prefs.set(k,v)},
  readTextFile:async path=>{reads++;return disk.get(path)??null;},
  writeTextFile:async (path,text,expected)=>{
    writes++;await Promise.resolve();
    if(disk.get(path)!==expected)throw Error("stale");
    disk.set(path,text);
  },
  exec:async (program,args)=>{
    if (program==="/usr/bin/osascript" && args[0]==="-l") return {code:0,stdout:JSON.stringify({
      current:"/First.app",apps:[{path:"/Second.app",name:"Second"},{path:"/First.app",name:"First.app"}]
    })};
    calls.push([program,...args]);return {code:0};
  }
});
const {FileView,desktop,Files}=vm.runInContext(["resources","applications","desktop","viewer","main"].map(source).join("\n")+"\n;({FileView,desktop,Files})",context);
const open=async (file,text,on=null)=>{
  disk.set(file,text);
  const view=new FileView(file,on,()=>exits++);
  view.load(cx);await drain();return view;
};

const doc=await open("/work/task.js","a\r\nb\r\n");
assert(doc.reader.readonly && doc.reader.soft_wrap);
doc.reader.set_selected_range({start:1,end:2});
doc.mode(true,cx);
assert(!doc.source.readonly);
assert.equal(doc.source.selected_range().start,1);
doc.source.set_value("x\ny\n");
doc.toggleWrap(cx);
assert(!doc.source.soft_wrap&&!doc.reader.soft_wrap);
assert.equal(doc.source.selected_range().start,1);
doc.mode(false,cx);
assert.equal(doc.reader.value(),"x\r\ny\r\n");
assert.equal(writes,0);
doc.exit(cx);assert(doc.confirm);assert.equal(exits,0);
doc.mode(true,cx);
doc.save(cx,true);
doc.source.set_value("more");
await drain();
assert.equal(exits,0);
assert.equal(disk.get(doc.path),"x\r\ny\r\n");
assert(doc.dirty && !doc.saved);
disk.set(doc.path,"external edit");
doc.save(cx);await drain();
assert(doc.error && doc.dirty);
assert.equal(disk.get(doc.path),"external edit");
assert.equal(doc.source.value(),"more");
const md=await open("/work/Notes.MD","# Hello");
assert(md.markdown && !md.wrap);
md.mode(true,cx);md.source.set_value("# Draft");md.mode(false,cx);
assert.equal(md.snapshot,"# Draft");
md.save(cx,true);await drain();
assert.equal(exits,1);
assert.equal(disk.get(md.path),"# Draft");
assert(!md.dirty);

const remote=await open("/work/task.md","# Preview","remote");
remote.mode(true,cx);assert(remote.source.readonly);
remote.launch("open",cx);remote.save(cx);
const truncated=await open("/work/long.txt","a".repeat(400001));
assert(truncated.truncated&&!truncated.canEdit&&truncated.reader.readonly);
const binary=await open("/work/data","a\0b");
assert(!binary.canEdit && !binary.reader);
assert.equal(calls.length,0);
const before=reads;
for(const ext of ["pdf","XLSX","ppt","pptx","docx","png"]) {
  const f=await open("/work/Report."+ext,"");
  assert(f.type&&!f.canEdit);
}
assert.equal(reads,before);
assert.equal(writes,3);
const path="/work/space and 'quote' $(no).svg";
const svg=await open(path,"<svg/>");
assert(svg.canEdit);
assert.equal(svg.apps.name,"First");
assert.equal(svg.apps.choices.length,1);
assert.equal(svg.apps.choices[0].name,"Second");
svg.launch("look",cx);await drain();
await desktop("folder",path,svg.tools);
await desktop("open",path,svg.tools);
await desktop("choose",path,svg.tools,svg.apps.choices[0].path);
assert.deepEqual(calls,[
  ["/usr/bin/qlmanage","-p",path],["/usr/bin/open","-R",path],["/usr/bin/open",path],
  ["/usr/bin/open","-a","/Second.app",path]
]);
context.window=()=>({platform:"windows"});
context.exec=async (program,args)=>{
  calls.push([program,...args]);
  return {code:0,stdout:"C:\\Program Files\\PowerToys\\WinUI3Apps\\PowerToys.Peek.UI.exe\r\n"};
};
const win=await open("C:\\A B\\name.xlsx","");
assert.equal(win.name,"name.xlsx");
assert.equal(win.tools.preview.name,"PowerToys Peek");
assert.equal(win.tools.shortcut,"Ctrl+S");
assert(win.apps.chooser);
win.launch("look",cx);await drain();
assert.deepEqual(calls.at(-1),[win.tools.preview.command,win.path]);
const count=calls.length;
await open("/work/report.pdf","","remote");
await open("C:/test.pdf","");
assert.equal(calls.length,count,"Remote files skip probes, local availability is cached");
const panel=new Files();
Object.assign(panel,{root:"/work",on:null,drafts:new Map(),fileScroll:{apps:{reset(){}},markdown:{reset(){}}}});
disk.set("/work/edit.js","initial");
panel.show("edit.js",cx);await drain();
panel.viewer.mode(true,cx);panel.viewer.source.set_value("unsaved");
panel.show(null);
panel.on="ssh";panel.show("edit.js",cx);await drain();
assert(!panel.viewer.canEdit);
panel.on=null;panel.show("edit.js",cx);
assert.equal(panel.viewer.source.value(),"unsaved");
panel.viewer.save(cx,true);await drain();
assert.equal(disk.get("/work/edit.js"),"unsaved");
assert.equal(panel.viewer,null);
panel.show("edit.js",cx);
const stale=panel.viewer;
panel.show(null);await drain();
assert(stale.closed&&!stale.reader);
const linked=new FileView("/work/edit.js",null,()=>{},null,true);
linked.openText("read only");
linked.mode(true,cx);
assert(!linked.canEdit && !linked.source && linked.reader.readonly);
const html=await open("/work/index.html","<h1>Site</h1>","ssh");
html.mode(true,cx);
assert(html.html && html.source.readonly && !html.tools);
const bigSvg=await open("/work/large.svg","<svg>"+" ".repeat(400001)+"</svg>","ssh");
assert(!bigSvg.picture && bigSvg.truncated && !bigSvg.canEdit);
const released=[];
context.removeAsset=async path=>released.push(path);
let complete;
context.loadAsset=()=>new Promise(resolve=>{complete=resolve;});
const pending=new FileView("/remote/banner.png","ssh",()=>{});
pending.load(cx);
pending.dispose();
complete("data/old.png");
await drain();
assert(!pending.asset);
assert.deepEqual(released,["data/old.png"]);
console.log("PASS file modes, wrap, drafts, save races, truncation, remote guards and desktop actions");
