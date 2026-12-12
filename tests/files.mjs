import {execFileSync} from 'node:child_process';
import {readFileSync, mkdirSync, mkdtempSync, writeFileSync, unlinkSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const src=readFileSync('mods/herdr-git-workspace-files/main.js','utf8');
const {indexChanges,gitColor} = vm.runInNewContext(src.slice(src.indexOf('const under ='),src.indexOf('async function directory'))+';({indexChanges,gitColor})');
const cwd=resolve(mkdtempSync('scratch/repo-'));
const git=(...args)=>execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.invalid','-c','commit.gpgSign=false',...args],{cwd,encoding:'utf8'});
const put=(path,value)=>{mkdirSync(dirname(cwd+'/'+path),{recursive:true});writeFileSync(cwd+'/'+path,value)};
git('init','-q','-b','test');
for(const path of ['src/lib/a.js','docs/删除.txt','src/other/b.txt','src/conflict/a','clean']) put(path,'base');
git('add','.');
git('commit','-qm','base');
git('switch','-qc','other');
put('src/conflict/a','other');
git('commit','-qam','other');
git('switch','-q','test');
put('src/conflict/a','test');
git('commit','-qam','test');
try {git('merge','other')} catch(e) {assert.equal(e.status,1)}
put('src/lib/a.js','edit');
put('src/lib/中文 文件.ts','new');
put('nested/dir/file','new');
put('staged/a','staged');
git('add','staged');
unlinkSync(cwd+'/docs/删除.txt');
const output=git('status','--porcelain=v1','-z','--no-renames','--untracked-files=all');
const marks={};
indexChanges(marks,cwd,output);
for(const [path,mark] of Object.entries({'src':'U','src/lib':'M','src/lib/a.js':'M','src/lib/中文 文件.ts':'A','src/other':undefined,'docs':'D','nested':'A','nested/dir':'A','staged':'A','clean':undefined,'src/conflict/a':'U'})) assert.equal(marks[cwd+'/'+path],mark,path);
const other={};
indexChanges(other,cwd,output.split('\0').reverse().join('\0'));
assert.deepEqual(marks,other);
for (const mode of ['light','dark']) {
  const t={ansi2:mode+'-add',ansi1:mode+'-danger',blocked:mode+'-edit'};
  for(const [mark,expected] of Object.entries({A:t.ansi2,M:t.blocked,U:t.ansi1,D:t.ansi1})) assert.equal(gitColor(t,mark),expected);
}
console.log('Git paths, mixed states, conflict precedence, clean siblings, theme roles passed');
