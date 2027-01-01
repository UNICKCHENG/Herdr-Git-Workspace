import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";

// Record the elements the actual dialog builds, including clipping and scroll ownership.
const nodes=[];
function widget(){
  const calls=new Map();
  nodes.push(calls);
  return new Proxy({}, {get(_,key,el){return (...args)=>{
    calls.set(key,args);
    if(key==="when" && args[0])args[1](el);
    return el;
  };}});
}
const ScrollHandle={new(){
  return {x:0,y:0,offset(){return {x:this.x,y:this.y};},scroll_to_item(i){this.index=i;},
    viewport_size:()=>({width:640,height:400}), content_size:()=>({width:1600,height:220000})};
}};
let now=1000;
const ctx=vm.createContext({
  Date:class extends Date {static now(){return now;}},
  div:widget,h_flex:widget,v_flex:widget,svg:widget,Input:{new:widget},
  ScrollHandle,Scrollbar:{vertical:widget,horizontal:widget},v_virtual_list:widget,
  InputState:{new:()=>({on(){},value:()=>""})},checking:()=>true,settings:()=>({zoom:1}),
  theme:()=>({accent:"#cccccc"}),View:class {},
});
const source=name=>readFileSync("mods/herdr-git-workspace-git/"+name+".js","utf8")
  .replace(/^import .*$/gm,"").replaceAll("export ","");
const {Review}=vm.runInContext(source("ui")+"\n"+source("review")+"\n;({Review})",ctx);
const timers=[];
const cx={focus_handle:()=>({}),notify(){},timer:{after(ms,fn){timers.push(fn);return {cancel(){}};}}};
const tick=()=>{for(const fn of timers.splice(0))fn(cx);};
const review=new Review({repo:{root:"/project"},item:{id:"abc12345",parents:[],time:0}},cx);
review.files=Array.from({length:90},(_,i)=>({path:"a/"+i,add:1,del:0,mark:"M"}));
review.file=review.files[0];
review.loading=false;
review.body="long message\n".repeat(20);
review.diff={width:200,rows:Array.from({length:10000},(_,i)=>({content:"line "+i,kind:"+"}))};
const draw=()=>{nodes.length=0;review.render(cx);};
draw();
assert.equal(nodes.filter(n=>n.has("overflow_scrollbar")||n.has("overflow_y_scrollbar")||n.has("overflow_x_scrollbar")).length,0,
  "Review should not paint permanent native tracks");
const areas=nodes.filter(n=>n.has("track_scroll"));
const wrappers=nodes.filter(n=>n.has("on_scroll_wheel"));
assert.equal(wrappers.length,3);
assert.equal(new Set(areas.map(n=>n.get("track_scroll")[0])).size,3);
assert(areas.every(n=>n.has("absolute") && n.has("inset_0")));
const diff=areas.find(n=>n.has("overflow_scroll"));
assert(diff,"A single viewport owns vertical and horizontal diff scrolling");
const handle=diff.get("track_scroll")[0];
assert(!review.area.vertical);
for(const y of [0,109000,219600]){
  handle.y=y;
  handle.x=y===0?0:960;
  for(const wrapper of wrappers)wrapper.get("on_scroll_wheel")[0]({},cx);
  tick();
  const {vertical,horizontal}=review.area;
  if(y===0)assert.equal(vertical.start,2);
  if(y===219600)assert.equal(vertical.start+vertical.size,398);
  if(handle.x)assert.equal(horizontal.start+horizontal.size,638);
  draw();
  const lines=nodes.map(n=>n.get("child")?.[0]).filter(t=>typeof t==="string" && t.startsWith("line "));
  assert(lines.includes("line "+Math.floor(y/22)));
  assert(lines.includes("line "+Math.floor((y+399)/22)));
  assert(lines.length<160,"Only render nearby lines");
}
now+=800;
tick();
assert.equal(review.area.vertical,null);
assert.equal(review.area.horizontal,null);
assert.equal(timers.length,0);
const edge=nodes.find(n=>n.get("id")?.[0]==="patch-a/0-edge-y");
edge.get("on_mouse_down")[1]({},cx);
now+=800;
tick();
assert(review.area.vertical,"Visible throughout a drag");
edge.get("on_window_mouse_up")[1]({},cx);
now+=800;
tick();
assert.equal(review.area.vertical,null);
review.cache.set(review.files[1].path,review.diff);
review.select(review.files[1],cx);
draw();
assert.equal(handle.index,0);
assert(nodes.some(n=>n.get("child")?.[0]==="line 0"),"A new file starts at line one");
// Exercise the native child-view path as well as the fallback above.
const marks=[];
let redraws=0;
cx.notify=()=>redraws++;
cx.new=(Thumb,props)=>{
  const child=new Thumb();
  child.init(props);
  return {set_props(mark){child.update(mark);marks.push(mark);}};
};
const native=new Review({repo:review.repo,item:review.item},cx);
nodes.length=0;
native.area.render("patch",[],{},true);
const event=(id,name)=>nodes.find(n=>n.get("id")?.[0]===id).get(name)[0];
event("patch","on_size_change")({},cx);
tick(); // Establish the initial virtual row window.
redraws=0;
const wheel=event("patch-wrap","on_scroll_wheel");
native.area.handle.x=480;
wheel({},cx);
tick();
assert(marks.some(m=>!m.vertical && m.shown && m.start>2));
const hover=event("patch-edge-y","on_hover");
hover(true,cx);
tick();
assert(marks.at(-1).vertical && marks.at(-1).wide);
hover(false,cx);
tick();
assert.equal(marks.at(-1).wide,false);
assert.equal(redraws,0,"Scroll and hover only repaint the thumbs within a row window");
native.area.handle.y=440;
wheel({},cx);
tick();
assert.equal(redraws,1,"Crossing a row window repaints the diff");
now+=800;
tick();
assert.equal(marks.at(-1).shown,false);
assert.equal(redraws,1,"Fading the thumbs leaves the diff alone");
console.log("PASS independent review scroll areas, child thumbs, 10,000-line patch");
