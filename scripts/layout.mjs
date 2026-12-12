import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dirname, "..");
export const mods = ["herdr-git-workspace-files", "herdr-git-workspace-forge", "herdr-git-workspace-git", "herdr-git-workspace-tabs"];
export const layout = "layouts/herdr-git-workspace.json";

export function runtimeFiles(source = root) {
  const files = [];
  function check(path, type) {
    const stat = lstatSync(join(source, path));
    if (type === "dir" ? !stat.isDirectory() : !stat.isFile()) {
      throw new Error(`Unexpected file type: ${path}`);
    }
  }
  const json = path => JSON.parse(readFileSync(join(source, path), "utf8"));
  check("mods", "dir");
  check("layouts", "dir");
  for (const name of mods) {
    const dir = `mods/${name}`;
    check(dir, "dir");
    for (const file of readdirSync(join(source, dir)).sort()) {
      if (!/^(mod\.json|[\w.-]+\.(js|svg))$/.test(file) || file.startsWith(".")) continue;
      check(`${dir}/${file}`);
      files.push(`${dir}/${file}`);
    }
    if (!files.includes(`${dir}/main.js`) || json(`${dir}/mod.json`).place !== "none") {
      throw new Error(`Incomplete mod: ${name}`);
    }
  }
  check(layout);
  const tree = json(layout);
  if (tree.id !== "root" || !files.includes(tree.preview)) throw new Error("Invalid layout or preview");
  // Register each mod after its assets, then make the layout available.
  return [...files.filter(f => !f.endsWith("/mod.json")), ...mods.map(n => `mods/${n}/mod.json`), layout];
}
