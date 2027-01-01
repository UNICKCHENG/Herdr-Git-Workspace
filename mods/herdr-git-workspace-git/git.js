import { exec, spaces, panes, focused } from "herdr";

export function location() {
  const s = spaces().find(s => s.active), f = focused();
  const pane = f?.pane && panes().find(p => p.pane === f.pane);
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : s?.machine ?? null;
  return { root: pane?.cwd || f?.cwd || s?.folder, on };
}

const flags = ["--literal-pathspecs", "--no-pager", "-c", "color.ui=false", "-c", "credential.interactive=false"];
// Reads leave .git untouched, so they can't wake the folder watch that started them.
const readFlags = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
export async function git(repo, args, write = false, accept = []) {
  const opts = {cwd: repo.root, on: repo.on, timeout: write ? 120000 : 30000};
  const result = await exec("git", [...flags, ...write ? [] : readFlags, ...args], opts);
  if (result.code !== 0 && !accept.includes(result.code)) {
    const reason = (result.stderr || result.stdout || "Git command failed").trim()
      .replace(/(https?:\/\/)[^/\s@]+@/g, "$1").slice(0, 1200);
    throw new Error(reason);
  }
  return result.stdout;
}

export async function findRepo(at) {
  if (!at.root) throw new Error("Open a project to view its history.");
  const root = (await git(at, ["rev-parse", "--show-toplevel"])).trimEnd();
  return { root, on: at.on };
}

export async function status(repo) {
  const raw = await git(repo, ["status","--porcelain=v2","--branch","--no-renames","-z","--untracked-files=all"]);
  const s = {oid:"", branch:"", upstream:"", ahead:0, behind:0, staged:[], changes:[], conflicts:[], count:0};
  for (const line of raw.split("\0")) {
    if (!line) continue;
    if (line.startsWith("# ")) {
      const [,key,value,n] = line.split(" ");
      if (key === "branch.oid" && value !== "(initial)") s.oid = value;
      if (key === "branch.head" && value !== "(detached)") s.branch = value;
      if (key === "branch.upstream") s.upstream = value;
      if (key === "branch.ab") { s.ahead = Number(value) || 0; s.behind = -Number(n) || 0; }
      continue;
    }
    s.count++;
    const parts = line.split(" ");
    if (parts[0] === "?") s.changes.push({path:line.slice(2),mark:"?"});
    if (parts[0] === "u") s.conflicts.push({path:parts.slice(10).join(" "),mark:"U"});
    if (parts[0] !== "1") continue;
    const path = parts.slice(8).join(" "), [x,y] = parts[1];
    if (x !== ".") s.staged.push({path,mark:x,blob:parts[7],mode:parts[4]});
    if (y !== ".") s.changes.push({path,mark:y});
  }
  return s;
}

export const sameHead = (a,b) => a.oid === b.oid && a.branch === b.branch;
// The Changes panel adds line counts to its rows after rendering. Compare only
// the fields from Git's index, including mode-only updates and deletions.
function sameIndex(current, expected) {
  if (current.length !== expected.length) return false;
  const byPath = new Map(expected.map(file => [file.path, file]));
  return current.every(({path, mark, blob, mode}) => {
    const previous = byPath.get(path);
    return previous && previous.mark === mark && previous.blob === blob && previous.mode === mode;
  });
}
export async function guard(repo, state, index = false) {
  const now = await status(repo);
  if (!sameHead(now, state) || now.upstream !== state.upstream) throw new Error("The branch changed. Reopen this window to review it.");
  if (index && !sameIndex(now.staged, state.staged)) throw new Error("Staged files changed. Refresh and review them first.");
  if (now.conflicts.length) throw new Error("Resolve the merge conflicts first.");
  return now;
}
export async function stage(repo,s,unstage,path) {
  const files=Array.isArray(path)?path:path?[path]:["."];
  if(!files.length)return;
  await guard(repo,s,true);
  const cmd = !unstage ? ["add","-A"] : s.oid ? ["restore","--staged"] : ["rm","--cached","-r"];
  await git(repo,[...cmd,"--",...files],true);
}
export async function commit(repo,s,message) {
  if (!s.staged.length || !message.trim()) throw new Error("Stage a file and enter a message.");
  await guard(repo,s,true);
  await git(repo,["commit","-m",message.trim()],true);
}

export async function target(repo,s) {
  if (!s.branch) throw new Error("Select a branch first.");
  const data = await git(repo,["for-each-ref","--format=%(refname)%09%(upstream:remotename)%09%(upstream:remoteref)","refs/heads/"+s.branch]);
  const line = data.split("\n").find(l=>l.startsWith("refs/heads/"+s.branch+"\t"));
  const [,name,ref] = line?.split("\t") ?? [];
  if (name && name !== "." && ref?.startsWith("refs/heads/")) return {remote:name,branch:ref.slice(11),publish:false};
  if (name || s.upstream) throw new Error("Set a remote tracking branch first.");
  const names = (await git(repo,["remote"])).split("\n").filter(Boolean);
  if (!names.length) throw new Error("No Git remote is configured.");
  return {remote:names.includes("origin")?"origin":names[0],branch:s.branch,publish:true,names};
}

export async function sync(repo,s,dest,push) {
  const now = await guard(repo,s);
  if (!push && now.count) throw new Error("Commit or stash changes before pulling.");
  const ref="refs/heads/"+dest.branch;
  await git(repo,push ? ["push",...(dest.publish?["--set-upstream"]:[]),"--",dest.remote,"HEAD:"+ref]
    : ["pull","--ff-only","--no-rebase","--no-autostash","--",dest.remote,ref],true);
}

const diffFlags = ["--no-color","--no-ext-diff","--no-textconv","--no-renames"];
export async function patch(repo,staged,file) {
  if (file?.mark === "?") return git(repo,["diff",...diffFlags,"--no-index","--","/dev/null",file.path],false,[1]);
  return git(repo,["diff",...diffFlags,...(staged?["--cached"]:[]),"--",...(file?[file.path]:[])]);
}
// Derive bounded, fixed-vocabulary hints here. Never include historical
// subjects, scopes or ticket IDs in the prompt sent to another machine.
export async function historyStyle(repo,oid) {
  if(!oid)return "";
  const raw=await git(repo,["log","-12","--no-merges","--no-show-signature","--format=%s","-z",oid,"--"]);
  const titles=raw.split("\0").map(s=>s.trim()).filter(Boolean);
  if(!titles.length)return "";
  const majority=(rows,re)=>rows.filter(s=>re.test(s)).length>rows.length/2;
  const hints=[];
  const emoji=/^(?::[\w+-]+:|\p{Extended_Pictographic}[\uFE0F\u200D\p{Extended_Pictographic}]*)\s*/u;
  if(majority(titles,emoji))hints.push("Start with one relevant emoji.");
  const subjects=titles.map(t=>t.replace(emoji,""));
  const typed=/^[a-z]+(?:\([^)]+\))?!?:\s*/i, bracket=/^\[[^\]]+\]\s*/;
  if(majority(subjects,typed)) {
    hints.push(majority(subjects,/^[a-z]+\(/i)?"Use type(scope): description with a relevant scope.":"Use type: description.");
    if(majority(subjects,/^(?:feat|fix|docs|chore|build|refactor|test|perf|ci|style|revert)[(:!]/))
      hints.push("Choose a lowercase Conventional Commits type.");
  } else if(majority(subjects,bracket))hints.push("Use [area] description with a relevant area.");
  const descriptions=subjects.map(t=>t.replace(typed,"").replace(bracket,""));
  const uses=re=>majority(descriptions,re);
  if(uses(/[ぁ-ヿ]/))hints.push("Write in Japanese.");
  else if(uses(/[가-힣]/))hints.push("Write in Korean.");
  else if(uses(/[\u3400-\u9fff]/))hints.push("Write in Chinese.");
  else {
    if(uses(/^(add|fix|remove|update|use|support|improve|refactor|make|enable|allow|bump|change|set|avoid|replace)\b/i))
      hints.push("Write in English with an imperative verb.");
    if(uses(/^[A-Z][a-z]/))hints.push("Capitalize the description.");
    else if(uses(/^[a-z]/))hints.push("Start the description with lowercase.");
  }
  if(uses(/[.。]$/))hints.push("End the subject with a period.");
  return hints.join(" ");
}
export async function history(repo,s,all,n) {
  if (!s.oid && !all) return [];
  const refs = [...(s.oid?["HEAD"]:[]),...(all?["--branches","--remotes","--tags"]:[])];
  const raw = await git(repo,["log","--topo-order","--decorate=short","--no-show-signature","-z","-n",String(n),
    "--format=%H%x00%P%x00%ct%x00%an%x00%s%x00%D",...refs,"--"]);
  const fields=raw.split("\0"), rows=[];
  for (let i=0;i+5<fields.length;i+=6) {
    const [id,parents,time,author,title,refs]=fields.slice(i,i+6);
    rows.push({id,parents:parents.split(" ").filter(Boolean),time:Number(time),author,title,refs});
  }
  return rows;
}
