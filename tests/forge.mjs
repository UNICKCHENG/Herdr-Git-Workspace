import vm from 'node:vm';
import {mkdtempSync,mkdirSync,realpathSync,readFileSync,symlinkSync} from 'node:fs';
import {spawnSync,execFileSync} from 'node:child_process';
import {strict as assert} from 'node:assert';
const root=realpathSync(mkdtempSync('scratch/multi-'));
const git=(p,...args)=>execFileSync('git',['-C',p,...args],{encoding:'utf8'});
const repo=(sub,url)=>{
 const dir=root+'/'+sub;
 mkdirSync(dir,{recursive:true});git(dir,'init','-q','-b','main');
 if(url)git(dir,'remote','add','origin',url);
 return dir;
}
const a=repo("A B","git@github.com:sample/demo.git");
git(a,"-c","user.name=Tester","-c","user.email=test@example.invalid","-c","commit.gpgsign=false","commit","-q","--allow-empty","-m","dummy");
// A gitfile exercises discovery for linked checkouts and submodules.
git(root,"init","-q","--separate-git-dir",root+"/metadata","wt");
git(root+"/wt","remote","add","origin","git@github.com:sample/demo.git");
repo("A B/src/sub ' $branch","https://user:password@git.example.net/team/client/demo.git?token=secret");
repo("no-remote");
repo("other","https://github.com/sample/demo.git");
symlinkSync(root,root+"/other/link");
const calls=[];
let noShell=false;
let commands=[];
const exec=async(cmd,args,{on,cwd})=>{
 if(cmd==="gh"||cmd==="glab"){
   if(args[0]==="auth")return {code:0,stdout:cmd==="gh"?"github.com\n":'"git.example.net"\n'};
   calls.push([cmd,on,args.at(-1)]);
   if(on)throw Error('not available');
   if(args.at(-1).includes("item:"))return {stdout:JSON.stringify({data:{project:{item:{description:"ok"}}}})};
   const page2=args.at(-1).includes('after:"two"');
   const nodes=(page2?[2,3]:[1,2]).map(id=>({iid:String(id),state:"opened",headPipeline:{status:id===1?"RUNNING":"SUCCESS",path:"/team/client/demo/-/pipelines/4"},author:{username:"dev"},title:"test "+id,sourceBranch:"feature",targetBranch:"main",labels:{nodes:[{title:"enhancement"}]},updatedAt:"2025-01-01",createdAt:"2024-01-0"+id,userNotesCount:id}));
   return {stdout:JSON.stringify({data:{project:{list:{nodes,pageInfo:{hasNextPage:!page2,endCursor:page2?null:"two"}}}}})};
 }
 assert.equal(on,"test");
 commands.push(cmd);
 if(noShell&&cmd==="sh")throw Error();
 const r=spawnSync(cmd,args,{cwd,encoding:"utf8"});
 if(cmd==="sh")assert.doesNotMatch(r.stdout,/password|secret/);
 return {code:r.status,stdout:r.stdout,stderr:r.stderr};
};
const code=f=>readFileSync("mods/herdr-git-workspace-forge/"+f+".js","utf8").replace(/^import .*$/gm,"").replaceAll("export ","");
const {scan,remote,loadProjects,item,description}=vm.runInNewContext(code("sources")+"\n;({scan,remote,loadProjects,item,description})",{exec});
const {filterRows}=vm.runInNewContext(code("main").split("default class")[0]+"\n;({filterRows})",{View:class {}});
const at={root,on:"test"};
for(noShell of [false,true]){
 commands=[];
 const info=await scan(at);
 if(!noShell)assert.deepEqual(commands,["sh"]);
 else assert(commands.includes("find"));
 assert.equal(info.count,5);assert.equal(info.projects.length,2);assert.equal(info.unlinked,1);
 assert.equal(info.shared,2);assert.equal(info.skipped,0);
 assert.equal((await scan({...at,root:root+"/no-remote"})).unlinked,1);
 assert(!JSON.stringify(info).includes("password"));
 const child=await scan({...at,root:a+"/src"});
 assert.equal(child.count,2);assert.equal(child.projects.length,2);
 assert.equal((await scan({...at,root:a})).count,2);
}
const p=remote('ssh://git@git.example.net:2222/team/client/demo.git');
assert.equal(p.key,"git.example.net/team/client/demo");
assert.equal(remote("C:/dev/project"),null);
const gh=remote('git@github.com:sample/demo.git');
for(const [state,tone] of [['SUCCESS','Passed'],['FAILURE','Failed'],['PENDING','Pending'],['MANUAL','Manual'],['SKIPPED','Skipped'],[null,'']]){
 const v=item({number:21,url:'https://github.com/sample/demo/pull/21',state:"OPEN",commits:{nodes:[{commit:{statusCheckRollup:{state}}}]}},gh,"prs");
 assert.equal(v.ci,tone);assert(v.checks.endsWith("/checks"));
}
const pages=new Map();
const load=more=>loadProjects([p,remote("git@unknown.example:org/missing")],at,"prs","open",pages,more,()=>true,(p,page)=>pages.set(p.key,page));
await load(false);assert.equal(pages.get(p.key).rows.length,2);assert(pages.get('unknown.example/org/missing').error);
await load(true);assert.equal(pages.get(p.key).rows.length,3);
await load(false);assert.equal(pages.get(p.key).rows.length,3);
const rows=pages.get(p.key).rows;
assert.equal(filterRows(rows,{ci:'Pending',author:'dev',assignee:'Unassigned',label:'enhancement'},"demo @dev #1","oldest").length,1);
assert.equal(filterRows(rows,{},"","comments")[0].id,"3");
assert.equal(filterRows(rows,{},"","created")[0].id,"3");
assert.equal(filterRows(rows,{},"","oldest")[0].id,"1");
assert.equal(await description(rows[0],"prs",at.on),"ok");
assert(calls.some(c=>c[1]==="test")&&calls.some(c=>!c[1]));
console.log("PASS • nested repos + gitfiles + worktrees, batched scan and fallback, remote dedup, credentials, pagination, filters and CI");
