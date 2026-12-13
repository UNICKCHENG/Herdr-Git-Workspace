import { notify, shared } from "herdr";
import { confirmPreview, isLoopback, previewFile, resolveLocation } from "./resources.js";

export function handleLink({ link, source }) {
  if (shared("layout") !== "herdr-git-workspace") return "pass";
  const { machine: on, cwd } = source;
  try {
    if (link.kind === "url") {
      if (/^file:/i.test(link.url)) {
        previewFile(resolveLocation(link.url, { on, cwd }, "terminal"));
        return "handled";
      }
      const url = new URL(link.url);
      if (!on || !/^https?:$/.test(url.protocol) || !isLoopback(url.hostname)) return "pass";
      confirmPreview(resolveLocation(link.url, { on, cwd }));
    } else {
      // A remote path is intentionally null in Herdr. Only use the raw
      // destination on the machine the click came from.
      if (link.line || link.column) return "pass";
      const file = !on && link.path ? { path: link.path, on } :
        resolveLocation(link.raw, { on, cwd }, "terminal");
      if (!file.path) return "pass";
      previewFile(file);
    }
  } catch {
    notify({ title: "Cannot preview this link", body: "Check the path and its source machine.", level: "warning" });
  }
  return "handled";
}
