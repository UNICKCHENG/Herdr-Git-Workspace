// Browser boundary. A future native opener can consume the original resource
// here. Only the external HTTP(S) fallback needs local port mappings.
import { exec, hc, notify } from "herdr";
import { randomBytes } from "crypto";
import { folderOf, isLoopback } from "./resources.js";

const sessions = globalThis[Symbol.for("herdr-git-workspace-files.previews")] ??= new Map();
const highPort = () => 49152 + Math.floor(Math.random() * 16384);

export function sshTarget(machine) {
  const target = machine?.target || "";
  if (!target || machine.via || machine.temporary || !/^(?:ssh:\/\/)?(?:[\w.-]+@)?(?:[\w][\w.-]*|\[[a-f0-9:]+\])(?::\d+)?$/i.test(target) || target.startsWith("-")) {
    throw Error("Use a saved SSH host with key or agent login.");
  }
  return !target.startsWith("ssh://") && /:\d+$/.test(target) ? "ssh://" + target : target;
}

export function forwardArgs(target, local, host, port, dual) {
  const destination = local + ":" + host + ":" + port;
  return ["ssh", "-NT", "-o", "BatchMode=yes", "-o", "ExitOnForwardFailure=yes",
    "-o", "ConnectTimeout=6", "-o", "ServerAliveInterval=20", "-o", "ServerAliveCountMax=3",
    "-o", "ControlPath=none", "-o", "PermitLocalCommand=yes", "-o", "LocalCommand=echo preview-ready",
    "-L", "127.0.0.1:" + destination, ...(dual ? ["-L", "[::1]:" + destination] : []), "--", target];
}

async function runJob(session, on, argv, marker, cx) {
  if (sessions.get(session.key) !== session) throw Error("Preview cancelled.");
  const name = "hgw-" + randomBytes(10).toString("hex");
  const index = session.jobs.push(on ? on + "/" + name : name) - 1;
  const r = await hc(["run", "--bg", "--rm", "--json", "--no-parent", "--name", name, ...(on ? ["--on", on] : []), "--", ...argv]);
  if (r.code) {
    session.jobs.pop();
    throw Error("Could not start " + argv[0] + ". Check that it is installed.");
  }
  const id = JSON.parse(r.stdout).address;
  if (!id || (on ? !id.startsWith(on + "/") : id.includes("/"))) throw Error("Unexpected preview host.");
  session.jobs[index] = id;
  if (sessions.get(session.key) !== session) {
    await hc(["kill", id]);
    throw Error("Preview cancelled.");
  }
  // Only inspect the short startup output of the process we created. Never
  // probe a potentially unrelated listener on an occupied local port.
  for (let i = 0; i < 24 && sessions.get(session.key) === session; i++) {
    await cx.sleep(Math.min(420, 80 + i * 35));
    const out = await hc(["read", id]);
    if (out.code) break;
    if (out.stdout.includes(marker)) {
      const live = await hc(["get", id, "--json"]);
      if (!live.code && JSON.parse(live.stdout).state === "live") return;
      break;
    }
  }
  throw Error(argv[0] === "ssh" ? "SSH forwarding failed. Check login and TCP forwarding." :
    "Cannot serve this folder. Check miniserve or open the project’s dev URL.");
}

export function activePreviews(on) {
  return [...sessions.values()].filter(s => s.on === on && s.ready);
}

export async function stopPreview(session) {
  if (sessions.get(session.key) === session) sessions.delete(session.key);
  // The App delivers exec even during its bounded close hook on quit.
  await Promise.all(session.jobs.splice(0).map(id => exec("hc", ["kill", id]).catch(() => {})));
}

export function cancelOpening(owner) {
  const session = owner.opening;
  if (session && !session.ready) return stopPreview(session);
}

export async function stopAllPreviews() {
  await Promise.all([...sessions.values()].map(stopPreview));
}

async function start(session, cx, local) {
  const { on, folder, host, port } = session;
  let target;
  if (on) {
    const result = await hc(["machine", "ls", "--json"]);
    if (result.code) throw Error("Cannot read Herdr machines.");
    target = sshTarget(JSON.parse(result.stdout).machines.find(m => m.name === on));
  }
  if (folder) {
    session.prefix = randomBytes(16).toString("hex");
    await runJob(session, on, ["miniserve", "-i", "127.0.0.1", "-p", String(port), "--no-symlinks",
      "--disable-indexing", "--route-prefix", session.prefix, "--", folder], "127.0.0.1:" + port + "/" + session.prefix, cx);
  }
  session.local = local ?? port;
  if (on) {
    // Only advertise localhost if both loopbacks are ours. Explicit -L entries
    // make a partial bind fail, including when a different app owns ::1.
    const preferred = local ?? (port < 1024 ? highPort() : port);
    const attempts = folder ? [[preferred, false]] : [[preferred, true], [preferred, false]];
    if (local == null) {
      const spare = highPort();
      if (!folder) attempts.push([spare, true]);
      attempts.push([spare, false]);
    }
    for (const [i, [candidate, dual]] of attempts.entries()) {
      session.local = candidate;
      session.dual = dual;
      try {
        await runJob(session, null, forwardArgs(target, candidate, host, port, dual), "preview-ready", cx);
        break;
      } catch (e) {
        if (session.jobs.length <= Number(!!folder)) throw e;
        await hc(["kill", session.jobs.pop()]).catch(() => {});
        if (sessions.get(session.key) !== session) throw e;
        if (i === attempts.length - 1) {
          if (local != null) throw Error("Cannot forward to local port " + local + ". Check availability and SSH access.");
          throw e;
        }
      }
    }
  }
}

async function live(session) {
  const checks = await Promise.all(session.jobs.map(id => hc(["get", id, "--json"])));
  if (checks.some(r => r.code || JSON.parse(r.stdout).state !== "live")) await stopPreview(session);
  return sessions.get(session.key) === session;
}

export async function refreshForwards(on) {
  await Promise.all(activePreviews(on).map(live));
}

export function matchesPort(session, { port, host }) {
  return !session.folder && port === session.port && !!host &&
    (host === session.host || host === "localhost" || session.host === "localhost");
}

async function ensurePreview({ on, folder, host, port, root, local }, cx, owner, announce) {
  const key = JSON.stringify([on, folder || host, folder ? null : port]);
  let session = sessions.get(key) || (!folder && [...sessions.values()].find(s => s.on === on && matchesPort(s, { host, port })));
  if (session && !session.ready) throw Error("This preview is starting. Try again shortly.");
  if (session && !await live(session)) session = null;
  if (!session || (local != null && session.local !== local)) {
    // A failed edit or a dismissed dialog must leave the previous tunnel intact.
    const previous = session;
    if (previous?.replacing) throw Error("This port is being updated.");
    if (previous) previous.replacing = true;
    session = { key: previous ? Symbol() : key, on, folder, port, host, root, jobs: [] };
    owner.opening = session;
    sessions.set(session.key, session);
    try {
      await start(session, cx, local);
      if (sessions.get(session.key) !== session || (previous && sessions.get(previous.key) !== previous)) {
        throw Error("Preview cancelled.");
      }
      session.ready = true;
      if (previous) {
        sessions.delete(session.key);
        session.key = key;
        sessions.set(key, session);
        session.protocol = previous.protocol;
        session.hostname = previous.hostname;
        await stopPreview(previous);
      }
    } catch (err) { await stopPreview(session); throw err; }
    finally { if (previous) previous.replacing = false; }
    if (announce) notify({ title: "Preview ready", body: (on ? on + " · " + port + " → " : "") +
      localAddress(session) + " · Stop in Files → Ports" });
  }
  if (sessions.get(session.key) !== session) throw Error("Preview cancelled.");
  return session;
}

export async function forwardPort({ on, root, host = "localhost", port, local }, cx, owner) {
  if (!on || !["localhost", "127.0.0.1", "[::1]"].includes(host) ||
      !Number.isInteger(port) || port < 1 || port > 65535) throw Error("Enter a remote port from 1 to 65535.");
  if (local != null && (!Number.isInteger(local) || local < 1 || local > 65535)) throw Error("Enter a local port from 1 to 65535.");
  const session = await ensurePreview({ on, root, host, port, local }, cx, owner, false);
  session.root = root;
  return session;
}

export function localAddress(session) {
  const hostname = session.hostname || "localhost";
  const name = session.dual && ["localhost", "[::1]"].includes(hostname) ? hostname : "127.0.0.1";
  return name + ":" + session.local;
}

// Explicit, bounded request through an existing tunnel. Never follow redirects,
// send credentials, or pass the user's original path and query to another process.
export async function checkWebsite(session, protocol) {
  if (!session?.ready || !session.on || session.folder || !["http:", "https:"].includes(protocol) ||
      sessions.get(session.key) !== session || !await live(session)) throw Error("Tunnel closed. Forward the port again.");
  let result;
  try {
    result = await exec("curl", ["-q", "--silent", "--noproxy", "*", "--head", "--max-time", "6",
      "--write-out", "\\n%{http_code}", "--", protocol + "//" + localAddress(session) + "/"], { timeout: 7500 });
  } catch { throw Error("Cannot run the local curl check."); }
  if (result.code === 28) throw Error("No HTTP response in 6s. Check the remote service.");
  if (result.code === 60) throw Error("TLS certificate verification failed.");
  if (result.code === 35) throw Error("TLS handshake failed. Check the protocol.");
  if (result.code === 7) throw Error("Local connection failed. Try forwarding again.");
  const status = Number(result.stdout?.trim().split("\n").pop());
  if (result.code || !status) throw Error("No HTTP response. Check the remote port, protocol and SSH access.");
  return status;
}

export async function openWeb({ url, on = null, html }, cx, owner = {}) {
  const page = html ? null : new URL(url);
  if (page && (!/^https?:$/.test(page.protocol) || page.username || page.password)) throw Error("Invalid web address.");
  if (page && (!on || !isLoopback(page.hostname))) return cx.open_url(page.href);
  const folder = html && folderOf(html);
  if (html && (!folder || /^(?:[a-z]:)?[\\/]$/i.test(folder))) throw Error("Choose a project subfolder.");
  const host = page && ["[::]", "[::1]"].includes(page.hostname) ? "[::1]" : page?.hostname === "localhost" ? "localhost" : "127.0.0.1";
  const port = html ? highPort() : Number(page.port || (page.protocol === "https:" ? 443 : 80));
  if (!port) throw Error("Invalid port.");
  const session = await ensurePreview({ on, folder, host, port }, cx, owner, true);
  const suffix = html ? "/" + session.prefix + "/" + encodeURIComponent(html.slice(folder.length)) :
    page.pathname + page.search + page.hash;
  session.protocol = page?.protocol || "http:";
  session.hostname = page?.hostname || "127.0.0.1";
  cx.open_url(session.protocol + "//" + localAddress(session) + suffix);
}
