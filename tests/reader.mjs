import vm from "node:vm";
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const source=readFileSync('mods/herdr-git-workspace-forge/main.js','utf8').replace(/^import .*$/gm,"").replaceAll("export default ","").replaceAll("export ","");
let closed=false,created=false,focus="main",calls=0;
const timers=[],tasks=[],cx={notify(){},spawn(f){tasks.push(f(cx))},timer:{after(n,f){timers.push(f);return {cancel(){}}}}};
const {Forge,scrollMark}=vm.runInNewContext(source+"\n;({Forge,scrollMark})",{
 View:class {},focused:()=>({pane:focus,tab:"tab"}),panes:()=>created?[{tab:"tab",pane:"new",mod:"herdr-git-workspace-forge"}]:[],
 run(cmd,params){assert.equal(cmd,"pane.split");assert.equal(params.mod,"herdr-git-workspace-forge");assert.equal(params.direction,"right");assert.equal(params.props.on,"test");created=true},
 closeOverlay(){closed=true},description:async()=>{calls++;return "Hello <!-- internal -->![image](https://example.com)"},
 div:()=>({h(){return this},flex_none(){return this}}),
});
const f=new Forge();
Object.assign(f,{item:{uid:"1",updated:12},on:"test",kind:"issues",overlay:"abc"});
f.loadBody(cx);await Promise.all(tasks);
assert.equal(f.body,"Hello [image](https://example.com)");
f.moveToPane(cx);assert(created&&!closed);timers.shift()(cx);assert(closed);
const pane=new Forge();Object.assign(pane,{item:f.item,on:"test",kind:"issues"});
pane.loadBody(cx);assert.equal(calls,1);assert.equal(pane.body,f.body);
let offset=0;
const handle={viewport_size:()=>({height:710}),content_size:()=>({height:31000}),offset:()=>({y:offset})};
assert.equal(scrollMark(handle,false).y,2);
offset=30290;
const mark=scrollMark(handle,false);assert.equal(mark.y+mark.h,708);
const list=new Forge();
list.scroll=handle;
Object.assign(list,{grouped:false,order:'updated',filters:{},collapsed:new Set(),viewHeight:710,offset:0,pages:new Map([['project',{rows:Array.from({length:500},(_,i)=>({uid:i,updated:500-i}))}]])});
let rendered=[];
list.row=item=>{rendered.push(item.uid);return {}};
const {lines,height}=list.listData("");
assert.equal(height,31000);
for(offset of [0,15000,30290]){
 rendered=[];list.measureList(offset,cx);
 list.listContent(lines,height,{});
 assert(rendered.includes(Math.floor(offset/62)));
 assert(rendered.includes(Math.floor((offset+709)/62)));
 assert(rendered.length<42);
 console.log("offset",offset,"rows rendered",rendered.length,"range",rendered[0],rendered.at(-1));
}
console.log("PASS scroll geometry, pane handoff and in-memory description reuse");
