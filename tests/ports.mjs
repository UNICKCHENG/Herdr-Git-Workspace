import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";

const src = name => readFileSync("mods/herdr-git-workspace-files/" + name + ".js", "utf8")
  .replace(/^import .*$/gm, "").replace(/^export (?=(?:async )?(?:function|class|const) )/gm, "");
const root = resolve("scratch", "Project 'A' $demo");
const origin = { root, on: "dev" };
let linux = false;
const exec = async (cmd, args, options) => {
  assert.equal(options.on, "dev");
  assert.equal(options.cwd, root);
  assert(!args[1].includes(root));
  const fixture = linux ? `
ss() {
  echo 'LISTEN 0 128 127.0.0.1:5173 0.0.0.0:* users:(("node",pid=10,fd=12),("node",pid=13,fd=1))'
  echo 'LISTEN 0 128 [::]:8000 [::]:* users:(("worker",pid=11,fd=7))'
  echo 'LISTEN 0 128 *:9000 *:* users:(("other",pid=12,fd=3))'
}
readlink() {
  case "$1" in
    */12/*) echo "$project-other";;
    */11/*) echo "$project";;
    *) echo "$project/ui";;
  esac
}` : `
lsof() {
  case "$*" in
  *cwd*) printf 'p10\nn%s/ui\np11\nn%s\np12\nn%s-other\np13\nn%s/ui\n' "$project" "$project" "$project" "$project";;
  *) printf 'p10\ncnode\ntIPv4\nn127.0.0.1:5173\np11\ncworker\ntIPv6\nn*:8000\np12\ncother\ntIPv4\nn*:9000\np13\ncnode\ntIPv6\nn[::1]:5173\n';;
  esac
}`;
  const script = args[1].replaceAll("/proc/", linux ? "./proc/" : "./none/");
  const result = spawnSync(cmd, ["-c", fixture + "\n" + script], {cwd:root, encoding:"utf8"});
  assert.equal(result.status, 0, result.stderr);
  assert(!result.stdout.includes("other"));
  return { code: result.status, stdout: result.stdout };
};

const { discover, listeners, portRows, otherPreviews } = vm.runInNewContext(
  ["listeners", "web", "ports"].map(src).join("\n") + "\n;({ discover, listeners, portRows, otherPreviews })", { exec });
if (process.platform !== "win32") {
  for (const pid of ["self","10","11","12","13"]) mkdirSync(resolve(root,"proc",pid),{recursive:true});
  for (linux of [false,true]) {
    const ports = await discover(origin);
    assert.deepEqual(Array.from(ports,p=>p.port),[5173,8000]);
    assert.equal(ports[0].host,"127.0.0.1");
    assert.equal(ports[0].pids.size,2);
    assert.equal(ports[1].host,"[::1]");
  }
}
await assert.rejects(discover({ root: "/" }));
await assert.rejects(discover({ root: "C:/project" }));
const ports = listeners("1\tnode\t*:5173\n1\tnode\t[::1]:5173\n2\tssh\t127.0.0.1:9000\n3\tdb\t192.0.2.1:7000\n4\tbad\t*:70000\n");
assert.equal(ports.length,2);
assert.equal(ports[1].host,null);
const active = {...origin,host:"localhost",port:5173,local:50200};
const rows = portRows(origin,ports,[active,{...active,port:4000},{...active,root:"/other",port:5000},
  {...active,on:"another",port:5174},{...active,folder:root,port:8181}]);
assert.equal(rows.length,3);
assert.equal(rows[0].session.local,50200);
assert.equal(rows[1].session,undefined);
assert.equal(rows[2].port,4000);
assert.equal(rows[2].pid,undefined);
const html = {on:"dev",folder:"/example/",port:52575,local:52575};
const link = {on:"dev",host:"localhost",port:8080,local:8080};
const matched = {...link, port:5173};
const previews = [html,link,matched,{...active,port:9100,root:"/other"}];
const projectRows = portRows(origin,ports,previews);
assert.deepEqual([...otherPreviews(projectRows,previews)], [html,link]);
assert.deepEqual([...otherPreviews([], [{...html,on:null}])], [{...html,on:null}]);
console.log("PASS project port discovery, ss and lsof fixtures, dual stack, process counts and forward scope");
