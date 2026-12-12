import vm from "node:vm";
import {readFileSync} from "node:fs";
import {strict as assert} from "node:assert";
const widget=()=>new Proxy({},{get(o,k,proxy){return (...args)=>{
 if(k==="on_click")o.click=args[0];
 if(k==="tooltip")o.tip=args[0];
 if(k==="test")return o;
 return proxy;
}}});
const src=readFileSync('mods/herdr-git-workspace-forge/main.js','utf8').replace(/^import .*$/gm,'').replaceAll("export default ","").replaceAll("export ","");
const Forge=vm.runInNewContext(src+"\n;Forge",{View:class {},h_flex:widget,svg:widget});
const view=new Forge();
let clip,stop,queue=[];
const cx={stop_propagation(){stop=true},write_to_clipboard(url){clip=url},notify(){},timer:{after(ms,fn){queue.push(fn)}}};
for(const uid of ['pull','issues']){
 const item={uid,url:"https://github.com/project/repo/"+uid+"/7",path:"project/repo",number:"#7",checks:"https://github.com/project/repo/pull/7/checks"};
 stop=false;
 const button=()=>view.copyButton(item,{}).test();
 assert.equal(button().tip,undefined);
 button().click({},cx);
 assert(stop);assert.equal(clip,item.url);assert.equal(view.copied.uid,uid);
 button().click({},cx);
 queue.shift()(cx);assert.equal(view.copied.uid,uid);
 queue.shift()(cx);assert.equal(view.copied,null);
}
console.log("PASS PR and Issue row: propagation stopped, canonical URL copied, feedback and repeat clicks");
