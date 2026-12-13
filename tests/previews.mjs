import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import { resolve } from "node:path";
import vm from "node:vm";

const src = name => readFileSync("mods/herdr-git-workspace-files/" + name + ".js", "utf8")
  .replace(/^import .*$/gm, "").replaceAll("export ", "");
const overlays = [], urls = [], jobs = new Map(), attempts = [], reads = [];
let layout = "herdr-git-workspace", busy = 2, blocked = false;
let curl = { code: 0, stdout: "HTTP/1.1 200 OK\r\n\r\n\n200" };
const cx = { sleep: async () => {}, open_url: url => urls.push(url) };
const appHome = () => resolve("scratch");
const exec = async (cmd, args, opts) => {
  if (cmd === "hc") {
    assert.equal(args[0], "kill");
    jobs.delete(args[1]);
    return {code:0};
  }
  reads.push([cmd, args, opts]);
  if (cmd === "curl") return curl;
  const result = spawnSync(cmd,args,{encoding:"utf8",maxBuffer:8*1024*1024});
  return {code:result.status,stdout:result.stdout};
};
const hc = async ([cmd,...args]) => {
  if (cmd === "machine") return {code:0,stdout:JSON.stringify({machines:[
    {name:"dev",target:"user@dev.example:2222"},{name:"second",target:"work"},
    {name:"custom",via:"other",target:"custom"}
  ]})};
  if (cmd === "run") {
    const argv = args.slice(args.indexOf("--")+1);
    const on = args.includes("--on") && args[args.indexOf("--on")+1];
    const id = (on ? on+"/" : "") + args[args.indexOf("--name")+1];
    attempts.push(argv);
    if (argv[0]==="ssh") {
      assert(!on);
      assert(argv.includes("ExitOnForwardFailure=yes"));
      assert(argv.includes("BatchMode=yes"));
      if (blocked || busy > 0) { if (busy > 0) busy--; return {code:0,stdout:JSON.stringify({address:id})}; }
      jobs.set(id,"preview-ready");
    } else {
      assert.equal(argv[0],"miniserve");
      assert(argv.includes("--disable-indexing") && argv.includes("--no-symlinks"));
      jobs.set(id,"127.0.0.1:"+argv[argv.indexOf("-p")+1]+"/"+argv[argv.indexOf("--route-prefix")+1]);
    }
    return {code:0,stdout:JSON.stringify({address:id})};
  }
  if (cmd === "kill") { jobs.delete(args[0]); return {code:0}; }
  assert(["read","get"].includes(cmd));
  return jobs.has(args[0]) ? {code:0,stdout:cmd==="get"?'{"state":"live"}':jobs.get(args[0])} : {code:3};
};

const api = vm.runInNewContext(["resources","link","media","web","address"].map(src).join("\n") +
  "\n;({PreviewConfirmation,resolveLocation,handleLink,follow,markdownParts,loadAsset,removeAsset,openWeb,stopAllPreviews,activePreviews,sshTarget,cancelOpening,forwardPort,refreshForwards,stopPreview,checkWebsite,localAddress})",
  {URL,Buffer,exec,hc,randomBytes,fs,appHome,notify(){},props:()=>({overlay:"confirm"}),closeOverlay:id=>assert.equal(id,"confirm"),shared:()=>layout,openOverlay:p=>overlays.push(p)});

const origin = {cwd:"/example/docs",on:"dev"};
for(const [link,path] of [
  ["../cover%20art.png","/example/cover art.png"],["file:///tmp/a%23b.svg","/tmp/a#b.svg"],
  ["./%E5%9B%BE.png#x","/example/docs/图.png"],["file:///C:/My%20Files/a.html","C:/My Files/a.html"],
]) {
  const result = api.resolveLocation(link,origin,"markdown");
  assert.equal(result.path,path);
  assert.equal(result.on,"dev");
}
assert.equal(api.resolveLocation("./100% #1.png",origin).path,"/example/docs/100% #1.png");
for (const invalid of ["file://other/private","file:////remote/path","//other/path","file:///a%00","javascript:foo","data:text/plain,hi","https://user:pass@example.com","http://localhost:99999"]) {
  assert.throws(()=>api.resolveLocation(invalid,origin));
}
const click = (link,machine="dev") => api.handleLink({link,source:{machine,cwd:"/example"}});
assert.equal(click({kind:"file",raw:"./img.png",path:null}),"handled");
assert.equal(overlays.at(-1).props.preview.path,"/example/img.png");
assert.equal(overlays.at(-1).props.preview.on,"dev");
assert.equal(click({kind:"url",url:"file:///tmp/remote.txt"}),"handled");
assert.equal(overlays.at(-1).props.preview.on,"dev");
assert.equal(click({kind:"url",url:"http://localhost:5173/x"}),"handled");
assert.equal(overlays.at(-1).props.confirmPreview.on,"dev");
assert.equal(overlays.at(-1).props.confirmPreview.url,"http://localhost:5173/x");
api.follow("http://localhost:4173/view?a=b#page",origin,cx);
assert.equal(overlays.at(-1).props.confirmPreview.url,"http://localhost:4173/view?a=b#page");
assert.equal(click({kind:"url",url:"http://localhost:5173"},null),"pass");
assert.equal(click({kind:"url",url:"https://localhost.example.com:5173"}),"pass");
assert.equal(click({kind:"file",line:1,raw:"./main.js:1"}),"pass");
layout="main";
assert.equal(click({kind:"url",url:"http://localhost:3000"}),"pass");
api.follow("file:///srv/project/index.html",origin,cx);
assert.equal(overlays.at(-1).props.preview.path,"/srv/project/index.html");
api.follow("https://example.com",origin,cx);
assert.equal(urls.pop(),"https://example.com/");
console.log("PASS machine-bound file URLs, terminal dispatch, Markdown links and rejected schemes");

const parts=api.markdownParts([
  "Title", "![Cover](../img/cover.png)", "![Diagram](<map one.svg>)", "![Online](https://example.com/track.png)",
  "~~~", "![Example](hidden.png)", "~~~", "\u0060![Code](code.png)\u0060"
].join("\n"),"/example/docs/index.md","dev");
assert.deepEqual(Array.from(parts.filter(p=>p.path),p=>p.path),["/example/img/cover.png","/example/docs/map one.svg"]);
assert(parts.at(-1).text.includes("hidden.png"));
if(process.platform!=="win32"){
  const path = resolve("scratch", "art ' $(sample) #1.png");
  const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64");
  await fs.writeFile(path,png);
  const asset = await api.loadAsset(path,"dev");
  assert.equal(reads.at(-1)[2].on,"dev");
  assert.equal(reads.at(-1)[1].at(-1),path);
  assert.deepEqual(await fs.readFile(resolve(appHome(),asset)),png);
  await api.removeAsset(asset);
  await assert.rejects(fs.stat(resolve(appHome(),asset)));
  await fs.writeFile(path,Buffer.alloc(5242881));
  await assert.rejects(api.loadAsset(path,null),/5 MiB/);
  await fs.writeFile(path,"invalid");
  await assert.rejects(api.loadAsset(path,null),/Unrecognized/);
}
await assert.rejects(api.loadAsset("draft.svg",null,"<svg><script/></svg>"));
const svg = await api.loadAsset("draft.svg",null,"<svg/>");
await api.removeAsset(svg);
const icon=await api.loadAsset("icon.svg",null,'<svg width="16" height="8" viewBox="0 0 16 8"><rect width="2"/></svg>');
assert.equal(await fs.readFile(resolve(appHome(),icon),"utf8"),'<svg width="1024" height="512" viewBox="0 0 16 8"><rect width="2"/></svg>');
await api.removeAsset(icon);
console.log("PASS Markdown image selection, binary transport, bounds, SVG drafts and cleanup");

const request = {url:"http://localhost:5173/view?q=1#card",on:"dev"};
const confirmation = new api.PreviewConfirmation(request);
assert.equal(confirmation.input,undefined);
assert.equal(jobs.size,0);
let opening;
confirmation.submit({...cx,notify(){},spawn:fn=>{opening=fn(cx);}});
await opening;
assert.equal(attempts.length,3);
assert.equal(attempts[0].at(-1),"ssh://user@dev.example:2222");
assert(attempts[0].includes("127.0.0.1:5173:localhost:5173"));
assert(attempts[0].includes("[::1]:5173:localhost:5173"));
assert.match(urls[0],/^http:\/\/localhost:\d{5}\/view\?q=1#card$/);
await api.openWeb(request,cx);
assert.equal(urls[0],urls[1]);
assert.equal(attempts.length,3);
await api.openWeb({...request,on:"second"},cx);
assert.equal(jobs.size,2);
assert.equal(api.activePreviews("dev").length,1);
await api.openWeb({html:"/work/project/index 1.html",on:"dev"},cx);
assert.match(urls.at(-1),/\/[a-f0-9]{32}\/index%201.html$/);
assert([...jobs.keys()].some(id=>id.startsWith("dev/")));
await api.stopAllPreviews();
assert.equal(jobs.size,0);
const opened = urls.length;
blocked = true;
await assert.rejects(api.openWeb(request,cx),/SSH forwarding/);
for (const on of ["unknown","custom"]) await assert.rejects(api.openWeb({...request,on},cx));
for (const target of ["-o","host;echo","$(cmd)","bad host"]) assert.throws(()=>api.sshTarget({target}));
assert.equal(urls.length,opened);
assert.equal(api.activePreviews("dev").length,0);
blocked=false;
const owner={};
await assert.rejects(api.openWeb(request,{...cx,sleep:()=>api.cancelOpening(owner)},owner));
assert.equal(jobs.size,0);
assert.equal(urls.length,opened);
console.log("PASS SSH target, collisions, per-host reuse, static site, stop, cancellation and no local fallback");

const remote = {on:"dev",root:"/example",port:5173,host:"127.0.0.1"};
for (const invalid of [{on:null},{port:65536},{port:-1},{port:0},{port:3.5},{host:"example.com"}]) {
  await assert.rejects(api.forwardPort({...remote,...invalid},cx,{}));
}
const forwarded = await api.forwardPort(remote,cx,{});
assert.equal(urls.length,opened);
assert.equal(jobs.size,1);
await api.openWeb(request,cx);
assert.equal(jobs.size,1);
assert.equal(urls.at(-1),"http://localhost:5173/view?q=1#card");
await api.stopPreview(forwarded);
assert.equal(jobs.size,0);
await api.forwardPort(remote,cx,{});
jobs.clear();
await api.refreshForwards("dev");
assert.equal(api.activePreviews("dev").length,0);
console.log("PASS forward without opening a browser, URL reuse, validation and expired tunnel removal");

for (const local of [0, -1, 65536, "3000", 3.1]) await assert.rejects(api.forwardPort({...remote,local},cx,{}));
const fixed = await api.forwardPort({...remote,local:4100},cx,{});
assert.equal(fixed.local,4100);
assert.equal(await api.forwardPort({...remote,local:4100},cx,{}),fixed);
blocked=true;
await assert.rejects(api.forwardPort({...remote,local:4200},cx,{}), /local port 4200/);
assert.equal(api.activePreviews("dev")[0],fixed);
assert.equal(jobs.size,1);
blocked=false;
const editOwner={};
await assert.rejects(api.forwardPort({...remote,local:4300},{...cx,sleep:()=>api.cancelOpening(editOwner)},editOwner));
assert.equal(api.activePreviews("dev")[0],fixed);
const moved=await api.forwardPort({...remote,local:4500},cx,{});
assert.equal(jobs.size,1);
assert.equal(api.activePreviews("dev")[0],moved);
await api.openWeb({...request,url:"https://localhost:5173/login?a=b#site"},cx);
assert.equal(urls.at(-1),"https://localhost:4500/login?a=b#site");
assert.equal(moved.protocol,"https:");
assert.equal(await api.checkWebsite(moved,"https:"),200);
const [command, flags, options] = reads.at(-1);
assert.equal(command,"curl");
assert(flags.includes("--head") && !flags.includes("--location"));
assert.equal(flags.at(-1),"https://localhost:4500/");
assert(!options.on && options.timeout < 10000);
curl={code:28,stdout:"000"};
await assert.rejects(api.checkWebsite(moved,"http:"), /6s/);
curl={code:60,stdout:"000"};
await assert.rejects(api.checkWebsite(moved,"https:"), /certificate/);
await api.stopPreview(moved);
await assert.rejects(api.checkWebsite(moved,"http:"), /closed/);
busy=1;
const ipv4=await api.forwardPort({...remote,local:4567},cx,{});
assert.equal(api.localAddress(ipv4),"127.0.0.1:4567");
await api.stopAllPreviews();
console.log("PASS fixed local port, live edits and rollback, hostname, protocol, IPv4 fallback and bounded HTTP check");
