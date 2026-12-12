import {exec,spaces,panes,focused} from "herdr";

const lastFolders=new Map();
export function location() {
  const s=spaces().find(s=>s.active),f=focused(),p=f?.pane&&panes().find(p=>p.pane===f.pane);
  const on=f?.pane===null?(f.terminal?.includes("/")?f.terminal.split("/")[0]:null):s?.machine??null;
  const tab=JSON.stringify([s?.id,f?.tab]);
  if(p?.mod==="herdr-git-workspace-forge"&&lastFolders.has(tab))return lastFolders.get(tab);
  const at={root:p?.cwd||f?.cwd||s?.folder,on};
  if(at.root&&f?.tab&&!p?.mod)lastFolders.set(tab,at);
  if(lastFolders.size>40)lastFolders.delete(lastFolders.keys().next().value);
  return at;
}

// One round trip for an SSH workspace. Pass paths as arguments, never as shell code.
// Emit a marker even for repositories without fetch remotes.
const scanner = `
export LC_ALL=C
command -v find >/dev/null && command -v sed >/dev/null && command -v git >/dev/null || exit 127
{
  if [ ! -e .git ] && git rev-parse --show-toplevel >/dev/null 2>&1; then
    echo .git
    git remote -v
  fi
  find . -name .git -prune ! -type l -exec sh -c '
    for marker do
      echo .git
      git -C "\${marker%/.git}" remote -v
    done
  ' sh {} +
} | sed -E 's#(://)[^/]*@#\\1#g; s#[?][^ ]*##g'
`;

async function discover(at) {
  const result=await command("sh",["-c",scanner],at.on,at.root,90000).catch(()=>null);
  if(!result || result.code!==0)return fallback(at);
  const repos=[];
  for(const line of result.stdout.split(/\r?\n/)) {
    if(line===".git")repos.push([]);
    const fetch=line.match(/^[^\t]+\t(.+) \(fetch\)$/);
    if(fetch)repos[repos.length-1]?.push(fetch[1]);
  }
  return {repos,skipped:result.stderr?1:0};
}

const command=(cmd,args,on,cwd,timeout=35000)=>exec(cmd,args,{on,...(cwd?{cwd}:{}),timeout});

export function remote(url) {
  if(!url||/^[a-z]:[\\/]/i.test(url))return null;
  const match=url.trim().match(/^(?:(?:https?|git|ssh):\/\/(?:[^/]*@)?([a-z0-9.-]+)(?::(\d+))?\/|(?:[^/@:]+@)?([a-z0-9.-]+):)(.+)$/i);
  if(!match)return null;
  const host=(match[1]||match[3]).toLowerCase()+(/^https?:/i.test(url)&&match[2]?":"+match[2]:"");
  const path=match[4].replace(/[?#].*$/,"").replace(/\/+$/,"").replace(/\.git$/i,"");
  if(!/^[a-z0-9.-]+(:\d+)?$/i.test(host)||path.split("/").length<2||path.split("/").some(p=>!p||p==="."||p===".."||p.includes("\\")))return null;
  return {host,path,key:host+"/"+path};
}
async function pool(items,n,task) {
  let cursor=0;
  await Promise.all(Array.from({length:Math.min(n,items.length)},async()=>{
    while(cursor<items.length)await task(items[cursor++]);
  }));
}
async function fallback(at) {
  let paths=[];
  const top=await command("git",["rev-parse","--show-toplevel"],at.on,at.root).catch(()=>null);
  if(top?.code===0)paths.push(top.stdout.trimEnd());
  let scan=await command("find",[".","-name",".git","-prune","-print0"],at.on,at.root,90000).catch(()=>null);
  if(scan?.stdout.includes("\0")||scan?.code===0)
    paths.push(...scan.stdout.split("\0").filter(Boolean).map(p=>p.slice(0,-5)||"."));
  else {
    scan=await command("powershell.exe",["-NoProfile","-Command","[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); Get-ChildItem -LiteralPath . -Recurse -Force -Filter .git -ErrorAction SilentlyContinue | ForEach-Object { Split-Path -Parent $_.FullName }"],at.on,at.root,90000);
    paths.push(...scan.stdout.split(/\r?\n/).filter(Boolean));
  }
  const result=[];
  if(top?.code===0&&paths.includes("."))paths.shift();
  await pool([...new Set(paths)],4,async p=>{
    const r=await command("git",["-C",p,"remote","-v"],at.on,at.root).catch(()=>null);
    if(r?.code===0)result.push(r.stdout.split(/\r?\n/).filter(l=>l.includes(" (fetch)")).map(l=>l.split(/\s+/)[1]));
    else {result.push([]);scan.code=1;}
  });
  return {repos:result,skipped:scan.code!==0?1:0};
}

export async function currentProjects(at) {
  if(!at.root)return [];
  const r=await command("git",["remote","-v"],at.on,at.root,6000).catch(()=>null);
  if(r?.code!==0)return [];
  const result=new Map();
  for(const line of r.stdout.split(/\r?\n/)){
    if(!line.includes(" (fetch)"))continue;
    const p=remote(line.split(/\s+/)[1]);
    if(p)result.set(p.key,p);
  }
  return [...result.values()];
}

export async function scan(at) {
  if(!at.root)throw new Error("Open a folder to discover repositories.");
  const data=await discover(at);
  const projects=new Map();let unlinked=0,shared=0;
  for(const urls of data.repos) {
    const remotes=urls.map(remote).filter(Boolean);
    if(!remotes.length)unlinked++;
    else if(remotes.every(r=>projects.has(r.key)))shared++;
    for(const r of remotes)projects.set(r.key,r);
  }
  return {projects:[...projects.values()].sort((a,b)=>a.key.localeCompare(b.key)),count:data.repos.length,unlinked,shared,skipped:data.skipped};
}

const hosts=globalThis[Symbol.for("herdr-git-workspace-forge.hosts")]??=new Map();
const routes=globalThis[Symbol.for("herdr-git-workspace-forge.routes")]??=new Map();
const routeKey=(key,on)=>JSON.stringify([key,on]);
const same=(a,b)=>a?.cli===b?.cli&&a?.on===b?.on;
async function* candidates(project,on) {
  // Try the exact client that just served this project before checking all
  // remote and local CLI logins again. Always recheck on a failed route.
  const key=routeKey(project.key,on),saved=routes.get(key);
  const first=saved&&Date.now()-saved.time<300000?saved.client:null;
  if(first)yield first;
  for(const client of await accounts(project.host,on))if(!same(client,first))yield client;
}
async function credentials(on,service) {
  const key=JSON.stringify([on,service]),hit=hosts.get(key);
  if(hit&&Date.now()-hit.time<300000)return hit.task;
  const args=service==="gh"?["auth","status","--json","hosts","--jq",".hosts | keys[]"]:
    ["auth","status","--all","--output","json","--jq",".hosts[].host"];
  const task=command(service,args,on,undefined,15000).then(r=>r.stdout.split(/\s+/).map(h=>h.replace(/"/g,"").toLowerCase()).filter(Boolean)).catch(()=>[]);
  hosts.set(key,{time:Date.now(),task});
  return task;
}
async function accounts(host,on) {
  const sites=on?[on,null]:[null], clients=host==="github.com"?["gh"]:host==="gitlab.com"?["glab"]:["glab","gh"];
  const checks=sites.flatMap(machine=>clients.map(async cli=>{
    const known=await credentials(machine,cli);
    return known.includes(host)?{on:machine,cli}:null;
  }));
  const list=(await Promise.all(checks)).filter(Boolean);
  if(!list.length&&["github.com","gitlab.com"].includes(host))list.push({on:null,cli:clients[0]});
  return list;
}

const githubCI="commits(last:1){nodes{commit{statusCheckRollup{state}}}}";
const gitlabCI="headPipeline {status path}";
const severity=state=>{
  const v=String(state||"").toLowerCase();
  if(!v)return "";
  if(/fail|error|timed_out|action_required/.test(v))return "Failed";
  if(/cancel|skipped|neutral/.test(v))return "Skipped";
  if(/success|passed/.test(v))return "Passed";
  if(/manual|blocked/.test(v))return "Manual";
  return "Pending";
};

export function query(project,service,kind,state,cursor,checks=true) {
  const pr=kind==="prs",gh=service==="gh";
  const path=JSON.stringify(project.path),after=cursor?",after:"+JSON.stringify(cursor):"";
  const ci=checks&&pr?(gh?githubCI:gitlabCI):"";
  const common="title state createdAt updatedAt";
  if(gh) {
    const [owner,name]=project.path.split("/");
    const scope=state==="all"?"":",states:["+state.toUpperCase()+"]";
    return "query { repository(owner:"+JSON.stringify(owner)+",name:"+JSON.stringify(name)+") { list:"+
      (pr?"pullRequests":"issues")+"(first:50,orderBy:{field:UPDATED_AT,direction:DESC}"+scope+after+
      ") { pageInfo {hasNextPage endCursor} nodes { number url "+common+" author {login} labels(first:12){nodes{name}} assignees(first:8){nodes{login}} comments {totalCount} "+
      (pr?"isDraft headRefName baseRefName "+ci:"")+" } } } }";
  }
  const scope=state==="all"?"":",state:"+(state==="open"?"opened":state);
  return "query { project(fullPath:"+path+") { list:"+(pr?"mergeRequests":"issues")+"(first:50,sort:UPDATED_DESC"+scope+after+
    ") { pageInfo {hasNextPage endCursor} nodes { iid webUrl "+common+" author {username} labels(first:12){nodes{title}} assignees(first:8){nodes{username}} userNotesCount "+
    (pr?"draft sourceBranch targetBranch "+ci:"")+" } } } }";
}

function safeURL(url,host) {
  if(!url)return "";
  if(url.startsWith("/")&&!url.startsWith("//"))url="https://"+host+url;
  return url.toLowerCase().startsWith("https://"+host.toLowerCase()+"/")?url:"";
}
export function item(v,project,kind) {
  const {host,key,path}=project;
  const id=v.number??v.iid, gh=!!v.number;
  const state=String(v.state).toLowerCase().replace(/^opened$/,"open");
  const pipeline=v.headPipeline,rollup=v.commits?.nodes?.[0]?.commit?.statusCheckRollup;
  const url=safeURL(v.webUrl||v.url,host);
  return {repo:key,path,host,id,number:(gh||kind==="issues"?"#":"!")+id,uid:key+"-"+kind+"-"+id,
    title:v.title,url,state,draft:v.draft||v.isDraft||false,created:Date.parse(v.createdAt),updated:Date.parse(v.updatedAt),
    author:v.author?.login||v.author?.username||"unknown",comments:v.userNotesCount??v.comments?.totalCount??0,
    labels:(v.labels?.nodes||[]).filter(Boolean).map(l=>l.title||l.name).filter(Boolean),assignees:(v.assignees?.nodes||[]).filter(Boolean).map(a=>a.username||a.login).filter(Boolean),
    source:v.sourceBranch||v.headRefName,target:v.targetBranch||v.baseRefName,ci:severity(pipeline?.status||rollup?.state),
    checks:gh&&url?url+"/checks":safeURL(pipeline?.path,host)||url};
}
async function fetchPage(p,client,kind,state,cursor,checks) {
  const {on,cli}=client;
  const r=await command(cli,["api","graphql","--hostname",p.host,"-f","query="+query(p,cli,kind,state,cursor,checks)],on);
  let json;
  try {json=JSON.parse(r.stdout);} catch {}
  const list=(json?.data?.repository||json?.data?.project)?.list;
  if(!list) {
    if(checks&&kind==="prs"&&json?.errors?.some(e=>/pipeline|rollup|commits/i.test(e.message)))return fetchPage(p,client,kind,state,cursor,false);
    const error=(r.stderr||"")+" "+(json?.errors?.[0]?.message||"");
    throw new Error(/401|login|unauth|authenticat/i.test(error)?"Sign in with "+cli:/rate limit/i.test(error)?"Rate limit reached":/403|404|forbidden/i.test(error)||json?.data?"Project unavailable or private":"Could not load project");
  }
  return {rows:list.nodes.filter(Boolean).map(v=>item(v,p,kind)),cursor:list.pageInfo.hasNextPage?list.pageInfo.endCursor:null,
    warning:kind==="prs"&&(!checks||json?.errors?.length)?"Some checks unavailable":""};
}

export async function loadProjects(projects,at,kind,state,previous,more,active,emit) {
  await pool(projects,4,async p=>{
    if(!active())return;
    const old=previous.get(p.key);
    if(more&&!old?.cursor)return;
    let problem="Sign in with gh or glab for this host";
    for await(const client of candidates(p,at.on)) {
      if(!active())return;
      try{
        // Keep the current page depth across refreshes. Don't replace the
        // visible collection until every previously loaded page has returned.
        const rows=new Map((more?old.rows:[]).map(i=>[i.uid,i]));
        const limit=more?1:old?.depth||1;
        let depth=more?(old.depth||1):0, cursor=more?old.cursor:null,warning=more?old.warning:"";
        for(let i=0;i<limit&&active();i++){
          const part=await fetchPage(p,client,kind,state,cursor,true);
          for(const v of part.rows)rows.set(v.uid,v);
          warning=warning||part.warning;
          depth++;
          cursor=part.cursor;
          if(!cursor)break;
        }
        if(active()){
          routes.set(routeKey(p.key,at.on),{client,time:Date.now()});
          if(routes.size>150)routes.delete(routes.keys().next().value);
          emit(p,{rows:[...rows.values()],depth,cursor,warning});
        }
        return;
      }catch(e){
        problem=/^(Sign in with (gh|glab)|Rate limit reached|Project unavailable or private|Could not load project)$/.test(e.message)
          ?e.message:"Check "+client.cli+" and connection";
      }
    }
    if(active())emit(p,{...old,rows:old?.rows||[],error:problem});
  });
}
export function resetHosts(){hosts.clear();routes.clear();}


export async function description(v,kind,on) {
  const pr=kind==="prs",[owner,name]=v.path.split("/");
  if(!/^\d+$/.test(String(v.id)))throw Error("Invalid number");
  for await(const {cli,on:machine} of candidates({key:v.repo,host:v.host},on)) {
    const q=cli==="gh"?
      "query {repository(owner:"+JSON.stringify(owner)+",name:"+JSON.stringify(name)+"){item:"+(pr?"pullRequest":"issue")+"(number:"+v.id+"){body}}}":
      "query {project(fullPath:"+JSON.stringify(v.path)+"){item:"+(pr?"mergeRequest":"issue")+"(iid:"+JSON.stringify(String(v.id))+"){description}}}";
    try {
      const r=await command(cli,["api","graphql","--hostname",v.host,"-f","query="+q],machine);
      const data=JSON.parse(r.stdout).data;
      const record=(data?.repository||data?.project)?.item;
      if(record)return record.body||record.description||"";
    } catch {}
  }
  throw Error("Description unavailable");
}
