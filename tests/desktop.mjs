import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import vm from "node:vm";

const source = ["applications", "desktop"].map(name =>
  readFileSync("mods/herdr-git-workspace-files/" + name + ".js","utf8")).join("\n")
  .replace(/^import .*$/gm,"").replaceAll("export ","");
const calls = [];
const ok = (stdout="") => ({code:0, stdout, stderr:""});
const missing = { code:1, stdout:"", stderr:"missing" };
let launch = () => ok();
const { desktop, desktopProfile, applications } = vm.runInNewContext(source + "\n;({desktop,desktopProfile,applications})", {
  exec: async (cmd,args) => { calls.push([cmd,...args]);return launch(cmd,args); }
});

const name = "/work/中文 'test' #50%.pptx";
const linux = desktopProfile("linux");
launch = cmd => cmd==="sh" ? ok("/usr/bin/sushi\n") : ok();
await linux.detect();
assert.equal(linux.preview.name,"GNOME Sushi");
await desktop("look",name,linux);
assert.deepEqual(calls.at(-1),["/usr/bin/sushi",name]);
await desktop("folder",name,linux);
assert.equal(calls.at(-1)[0],"gdbus");
assert.equal(calls.at(-1).at(-2),"['file:///work/%E4%B8%AD%E6%96%87%20%27test%27%20%2350%25.pptx']");
launch = cmd => cmd==="xdg-open" ? ok() : missing;
await desktop("folder",name,linux);
assert.deepEqual(calls.at(-1),["xdg-open","/work"]);
await desktop("open",name,linux);
assert.deepEqual(calls.at(-1),["xdg-open",name]);
launch = cmd => { if(cmd==="gio")return ok();throw Error("not installed"); };
await linux.detect();
assert.equal(linux.preview,null);
await desktop("open",name,linux);
assert.deepEqual(calls.at(-1),["gio","open",name]);
await assert.rejects(desktop("look",name,linux),/unavailable/);
launch = () => ok("1\0/usr/share/applications/view.desktop\0View\0"+"0\0/usr/share/applications/edit.desktop\0Edit\0");
const apps = await applications(name,"linux");
assert.equal(apps.name,"View");
assert.equal(apps.choices.length,1);
assert.equal(calls.at(-1).at(-1),name);
await desktop("choose",name,linux,apps.choices[0].path);
assert.deepEqual(calls.at(-1),["gio","launch","/usr/share/applications/edit.desktop",name]);

const windows = desktopProfile("windows");
launch = () => missing;
await windows.detect();
assert.equal(windows.preview,null);
launch = () => ok();
await desktop("folder","C:/A B/name.xlsx",windows);
assert.deepEqual(calls.at(-1),["explorer.exe","/select,","C:\\A B\\name.xlsx"]);
await desktop("open","C:/A B/name.xlsx",windows);
assert.deepEqual(calls.at(-1),["explorer.exe","C:\\A B\\name.xlsx"]);
await assert.rejects(desktop("open","C:/test.cmd",windows));

const wsl = desktopProfile("windows","Ubuntu");
const quick = "C:\\Apps\\QuickLook.exe", winFile = "\\\\wsl.localhost\\Ubuntu\\work\\中文 'test' #50%.pptx";
launch = (cmd,args) => {
  if(cmd==="powershell.exe")return ok(quick+"\r\n");
  if(cmd==="wslpath")return ok(args[0]==="-u"?"/mnt/c/Apps/QuickLook.exe\n":winFile+"\n");
  return ok();
};
await wsl.detect();
assert.equal(wsl.preview.name,"QuickLook");
assert.deepEqual(calls.at(-1),["wslpath","-u",quick]);
await desktop("look",name,wsl);
assert.deepEqual(calls.at(-2),["wslpath","-w",name]);
assert.deepEqual(calls.at(-1),["/mnt/c/Apps/QuickLook.exe",winFile]);
await desktop("folder",name,wsl);
assert.deepEqual(calls.at(-1),["explorer.exe","/select,",winFile]);
await desktop("choose",name,wsl);
assert.deepEqual(calls.at(-1),["rundll32.exe","shell32.dll,OpenAs_RunDLL",winFile]);
launch = () => missing;
await assert.rejects(desktop("open",name,wsl),/translate/);
await assert.rejects(desktop("open",name,linux),/default app/);
console.log("PASS preview detection, default apps, Linux reveal fallbacks and WSL path translation");

if (process.platform !== "win32") {
  const dir = mkdtempSync(join(tmpdir(),"Herdr desktop "));
  try {
    const apps = join(dir, "applications");
    mkdirSync(apps);
    writeFileSync(join(apps,"one.desktop"),"[Desktop Entry]\nName=App One\n");
    writeFileSync(join(apps,"two.desktop"),"[Desktop Entry]\nName=App Two\n");
    writeFileSync(join(dir,"xdg-mime"),`#!/bin/sh
if [ "$2" = filetype ]; then
  test "$3" = "$FILENAME" || exit 1
  echo application/pdf
else echo two.desktop; fi
`, {mode:0o755});
    writeFileSync(join(dir,"gio"),"#!/bin/sh\nprintf 'Applications:\\n  one.desktop\\n  two.desktop\\n  one.desktop\\n'\n", {mode:0o755});
    launch = (cmd,args) => ok(execFileSync(cmd,args,{
      encoding:"utf8",env:{PATH:dir+":/usr/bin:/bin",XDG_DATA_HOME:dir,XDG_DATA_DIRS:dir,FILENAME:name}
    }));
    const result = await applications(name,"linux");
    assert.equal(result.name,"App Two");
    assert.equal(result.choices.length,1);
    assert.equal(result.choices[0].name,"App One");
    console.log("PASS XDG desktop entry lookup, quoted paths and duplicate filtering");
  } finally { rmSync(dir,{recursive:true,force:true}); }
}

// In Windows CI, exercise the actual discovery script without launching an app.
if (process.platform==="win32") {
  const dir = mkdtempSync(join(tmpdir(),"Herdr viewer "));
  try {
    const exe = join(dir,"PowerToys.Peek.UI.exe");
    writeFileSync(exe,"");
    launch = (cmd,args) => ok(execFileSync(cmd,args,{
      encoding:"utf8",env:{...process.env,PATH:dir+";"+process.env.PATH}
    }));
    await windows.detect();
    assert.equal(windows.preview?.command,exe);
    console.log("PASS Windows PowerShell preview provider discovery");
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
