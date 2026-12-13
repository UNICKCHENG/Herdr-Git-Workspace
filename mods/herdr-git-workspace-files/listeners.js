import { exec } from "herdr";

// Join listening sockets to working directories on the project machine.
// No command lines, unrelated paths or terminal output cross the connection.
const command = String.raw`
export LC_ALL=C
project=$(pwd -P) || exit 1
[ "$project" != / ] || exit 4
export project
if [ -d /proc/self ] && command -v ss >/dev/null; then
  sockets=$(ss -H -ltnp) || exit 1
  printf '%s\n' "$sockets" | awk '
    {
      rest=$0
      while (match(rest, /"[^"]+",pid=[0-9]+/)) {
        item = substr(rest, RSTART + 1, RLENGTH - 1)
        rest = substr(rest, RSTART + RLENGTH)
        split(item, fields, /",pid=/)
        print fields[2] "\t" fields[1] "\t" $4
      }
    }' | while IFS="$(printf '\t')" read -r pid name endpoint; do
      [ -O "/proc/$pid" ] || continue
      cwd=$(readlink "/proc/$pid/cwd") || continue
      case "$cwd" in
        "$project"|"$project"/*) printf '%s\t%s\t%s\n' "$pid" "$name" "$endpoint";;
      esac
    done
elif command -v lsof >/dev/null; then
  sockets=$(lsof -nP -a -u "$(id -u)" -iTCP -sTCP:LISTEN -Fpcnt 2>/dev/null)
  pids=$(printf '%s\n' "$sockets" | awk '/^p[0-9]+$/ {printf "%s%s",sep,substr($0,2); sep=","}')
  [ -n "$pids" ] || exit 0
  {
    lsof -nP -a -d cwd -p "$pids" -Fpn 2>/dev/null
    echo ---
    printf '%s\n' "$sockets"
  } | awk '
    BEGIN { root = ENVIRON["project"] }
    /^---$/ { sockets=1; next }
    /^p/ { pid=substr($0,2); next }
    /^c/ { name=substr($0,2); next }
    /^t/ { ipv6=($0=="tIPv6"); next }
    /^n/ {
      value=substr($0,2)
      if (!sockets) include[pid]=(value==root || index(value,root "/")==1)
      else if (include[pid]) {
        if (ipv6) sub(/^[*]:/,"[::]:",value)
        print pid "\t" name "\t" value
      }
    }'
else
  exit 3
fi`;

// One row per TCP port. Prefer a loopback route to an interface-only bind.
export function listeners(output) {
  const ports = new Map();
  for (const line of output.split(/\r?\n/)) {
    const [pid, name, endpoint] = line.split("\t");
    const match = endpoint?.match(/^(.+):(\d+)$/);
    if (!match || !/^\d+$/.test(pid) || !name || name === "ssh") continue;
    const port = Number(match[2]), bind = match[1];
    if (!port || port > 65535) continue;
    const host = ["127.0.0.1", "0.0.0.0", "*"].includes(bind) ? "127.0.0.1"
      : ["[::1]", "[::]"].includes(bind) ? "[::1]" : null;
    const prev = ports.get(port);
    const pids = prev?.pids || new Set();
    pids.add(pid);
    if (!prev || (host && (!prev.host || (host === "127.0.0.1" && prev.host !== host)))) {
      ports.set(port, { port, host, pid, name, bind, pids });
    }
  }
  return [...ports.values()].sort((a, b) => a.port - b.port);
}

export async function discover({ root, on }) {
  if (!root || root === "/") throw Error("Select a project folder to see its ports.");
  if (!root.startsWith("/")) throw Error("Port discovery requires a macOS or Linux project.");
  const result = await exec("sh", ["-c", command], { on, cwd: root, timeout: 6000 });
  if (result.code === 3) throw Error("Install lsof or Linux ss on the project machine to list ports.");
  if (result.code) throw Error("Could not read listening ports. Try refreshing.");
  return listeners(result.stdout);
}
