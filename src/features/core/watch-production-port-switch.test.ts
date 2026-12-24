import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, renameSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

// Nov 26-27 2026: every merge gave RunCloud 502 alerts because the watcher
// stopped the running CRM before the new release started (up to ~1.5 min on
// port 3000 with nothing listening). deploy/port-switch.mjs now holds port
// 3000 and the watcher swaps releases behind it. These tests run the real
// switch against throwaway HTTP servers, and drive deploy_sha with stubbed
// process control.

const SCRIPT = "deploy/watch-production.sh";
const SWITCH = "deploy/port-switch.mjs";

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

function release(name: string): Promise<http.Server> {
  return new Promise((resolve) => {
    const server = http.createServer((_request, response) => {
      response.setHeader("connection", "close");
      response.end(name);
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function portOf(server: http.Server) {
  return (server.address() as AddressInfo).port;
}

function get(port: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const request = http.get({ host: "127.0.0.1", port, path: "/api/health", agent: false }, (response) => {
      let body = "";
      response.on("data", (chunk) => (body += chunk));
      response.on("end", () => resolve(body));
    });
    request.on("error", reject);
    request.setTimeout(20000, () => request.destroy(new Error("timeout")));
  });
}

function pointAt(file: string, port: number) {
  writeFileSync(`${file}.tmp`, `${port}\n`);
  renameSync(`${file}.tmp`, file);
}

async function startSwitch(listenPort: number, targetFile: string, extraEnv: Record<string, string> = {}) {
  const child = spawn(process.execPath, [SWITCH], {
    env: {
      ...process.env,
      PORT_SWITCH_LISTEN_PORT: String(listenPort),
      PORT_SWITCH_LISTEN_HOST: "127.0.0.1",
      PORT_SWITCH_TARGET_FILE: targetFile,
      ...extraEnv,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise<void>((resolve, reject) => {
    child.stdout!.on("data", (chunk) => {
      if (String(chunk).includes("listening on")) resolve();
    });
    child.once("exit", (code) => reject(new Error(`port switch exited with ${code}`)));
  });
  return child;
}

function stop(child: ChildProcess) {
  return new Promise<void>((resolve) => {
    if (child.exitCode !== null) return resolve();
    child.once("exit", () => resolve());
    child.kill("SIGTERM");
  });
}

test("the port switch moves traffic to the new release with no failed request", async () => {
  const dir = mkdtempSync(join(tmpdir(), "port-switch-"));
  const target = join(dir, "upstream");
  const oldRelease = await release("old");
  const newRelease = await release("new");
  pointAt(target, portOf(oldRelease));
  const listenPort = await freePort();
  const proxy = await startSwitch(listenPort, target);
  try {
    assert.equal(await get(listenPort), "old");

    const seen: string[] = [];
    const failures: string[] = [];
    let running = true;
    const traffic = (async () => {
      while (running) {
        try {
          seen.push(await get(listenPort));
        } catch (error) {
          failures.push(String(error));
        }
      }
    })();

    await new Promise((resolve) => setTimeout(resolve, 200));
    pointAt(target, portOf(newRelease)); // what the watcher does after the health check
    await new Promise((resolve) => setTimeout(resolve, 200));
    await new Promise<void>((resolve) => oldRelease.close(() => resolve())); // old release stops
    await new Promise((resolve) => setTimeout(resolve, 300));
    running = false;
    await traffic;

    assert.deepEqual(failures, []);
    assert.ok(seen.includes("old") && seen.at(-1) === "new", seen.join(","));
  } finally {
    await stop(proxy);
    newRelease.close();
    oldRelease.close();
  }
});

test("while no release answers, a request waits for one instead of failing", async () => {
  const dir = mkdtempSync(join(tmpdir(), "port-switch-"));
  const target = join(dir, "upstream");
  const releasePort = await freePort();
  pointAt(target, releasePort); // nothing listens there yet (release restarting)
  const listenPort = await freePort();
  const proxy = await startSwitch(listenPort, target);
  let late: http.Server | undefined;
  try {
    const pending = get(listenPort);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    late = http.createServer((_request, response) => response.end("restarted"));
    await new Promise<void>((resolve) => late!.listen(releasePort, "127.0.0.1", () => resolve()));
    assert.equal(await pending, "restarted");
  } finally {
    await stop(proxy);
    late?.close();
  }
});

test("the port switch gives up after its retry limit, so nginx answers instead of hanging", async () => {
  const dir = mkdtempSync(join(tmpdir(), "port-switch-"));
  const target = join(dir, "upstream");
  pointAt(target, await freePort());
  const listenPort = await freePort();
  const proxy = await startSwitch(listenPort, target, { PORT_SWITCH_RETRY_LIMIT_MS: "600" });
  try {
    const started = Date.now();
    await assert.rejects(get(listenPort));
    assert.ok(Date.now() - started < 5000);
  } finally {
    await stop(proxy);
  }
});

test("a large response passes through the switch whole", async () => {
  const dir = mkdtempSync(join(tmpdir(), "port-switch-"));
  const target = join(dir, "upstream");
  const body = "x".repeat(5 * 1024 * 1024);
  const big = http.createServer((_request, response) => response.end(body));
  await new Promise<void>((resolve) => big.listen(0, "127.0.0.1", () => resolve()));
  pointAt(target, portOf(big));
  const listenPort = await freePort();
  const proxy = await startSwitch(listenPort, target);
  try {
    assert.equal((await get(listenPort)).length, body.length);
  } finally {
    await stop(proxy);
    big.close();
  }
});

function runScenario(body: string) {
  const prelude = `
set -uo pipefail
source ${SCRIPT}
set +e
log() { printf 'LOG %s\\n' "$*"; }
log_memory() { :; }
clear_stale_next() { echo "CLEAR \${1:-}"; }
SWITCH_DRAIN_SECONDS=0
UPSTREAM_FILE=$(mktemp -u)
RELEASES_DIR=$(mktemp -d)
STATE_FILE=$(mktemp -u)
build_release() { mkdir -p "$RELEASES_DIR/$1/.next"; touch "$RELEASES_DIR/$1/.next/BUILD_ID"; }
clean_old_releases() { :; }
stop_next() { echo "STOP $child_pid"; [ -n "$child_pid" ] && kill "$child_pid" 2>/dev/null; child_pid=""; }
sleep 60 & old_pid=$!
child_pid=$old_pid
active_dir=$(mktemp -d)
active_sha=old
`;
  const result = spawnSync("bash", ["-c", prelude + body], { encoding: "utf8", timeout: 20000 });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  return result.stdout;
}

test("deploy behind the switch: the new release is healthy before traffic moves and the old one stops", () => {
  const out = runScenario(`
active_port=3001
sleep 60 & proxy_pid=$!
start_next() { echo "START $2 upstream=$(cat "$UPSTREAM_FILE" 2>/dev/null)"; sleep 60 & child_pid=$!; return 0; }
write_upstream() { echo "SWITCH $1"; printf '%s\\n' "$1" >"$UPSTREAM_FILE"; }
start_proxy() { echo PROXY_START; return 0; }
deploy_sha newsha; echo "RC=$?"
echo "ACTIVE port=$active_port sha=$active_sha new_alive=$(kill -0 "$child_pid" && echo yes) old_alive=$(kill -0 "$old_pid" 2>/dev/null && echo yes || echo no)"
kill "$child_pid" "$proxy_pid" 2>/dev/null
`);
  assert.match(out, /START 3002 upstream=\n[\s\S]*SWITCH 3002[\s\S]*STOP /);
  assert.doesNotMatch(out, /PROXY_START/);
  assert.match(out, /RC=0/);
  assert.match(out, /ACTIVE port=3002 sha=newsha new_alive=yes old_alive=no/);
});

test("a release that fails its health check leaves the running one untouched", () => {
  const out = runScenario(`
active_port=3001
sleep 60 & proxy_pid=$!
start_next() { echo "START $2"; child_pid=""; return 1; }
write_upstream() { echo "SWITCH $1"; }
deploy_sha badsha; echo "RC=$?"
echo "ACTIVE port=$active_port sha=$active_sha child_is_old=$([ "$child_pid" = "$old_pid" ] && echo yes) old_alive=$(kill -0 "$old_pid" && echo yes)"
kill "$old_pid" "$proxy_pid" 2>/dev/null
`);
  assert.match(out, /START 3002/);
  assert.doesNotMatch(out, /SWITCH|STOP/);
  assert.match(out, /RC=1/);
  assert.match(out, /ACTIVE port=3001 sha=old child_is_old=yes old_alive=yes/);
});

test("the first deploy moves the CRM from port 3000 behind the switch", () => {
  const out = runScenario(`
active_port=""
start_next() { echo "START \${2:-3000}"; sleep 60 & child_pid=$!; return 0; }
write_upstream() { echo "SWITCH $1"; printf '%s\\n' "$1" >"$UPSTREAM_FILE"; }
start_proxy() { echo "PROXY_START upstream=$(cat "$UPSTREAM_FILE")"; sleep 60 & proxy_pid=$!; return 0; }
deploy_sha newsha; echo "RC=$?"
echo "ACTIVE port=$active_port old_alive=$(kill -0 "$old_pid" 2>/dev/null && echo yes || echo no)"
kill "$child_pid" "$proxy_pid" 2>/dev/null
`);
  // new release first on 3001, then the old one leaves port 3000 to the switch
  assert.match(out, /START 3001[\s\S]*SWITCH 3001[\s\S]*STOP [\s\S]*CLEAR 3000[\s\S]*PROXY_START upstream=3001/);
  assert.match(out, /RC=0/);
  assert.match(out, /ACTIVE port=3001 old_alive=no/);
});

test("if the switch cannot start, the new release serves port 3000 directly", () => {
  const out = runScenario(`
active_port=""
start_next() { echo "START \${2:-3000}"; sleep 60 & child_pid=$!; return 0; }
write_upstream() { printf '%s\\n' "$1" >"$UPSTREAM_FILE"; }
start_proxy() { echo PROXY_FAIL; return 1; }
deploy_sha newsha; echo "RC=$?"
echo "ACTIVE port=[$active_port] sha=$active_sha upstream_file=$([ -e "$UPSTREAM_FILE" ] && echo yes || echo no)"
kill "$child_pid" 2>/dev/null
`);
  assert.match(out, /START 3001[\s\S]*PROXY_FAIL[\s\S]*START 3000/);
  assert.match(out, /RC=0/);
  assert.match(out, /ACTIVE port=\[\] sha=newsha upstream_file=no/);
});

test("a dead switch is restarted, pointed at the active release", () => {
  const out = runScenario(`
active_port=3002
true & proxy_pid=$!; sleep 0.3
write_upstream() { echo "SWITCH $1"; }
start_proxy() { echo PROXY_START; sleep 60 & proxy_pid=$!; return 0; }
supervise_proxy
supervise_proxy   # running again: nothing to do
kill "$proxy_pid" "$old_pid" 2>/dev/null
`);
  assert.match(out, /Port switch exited unexpectedly[\s\S]*CLEAR 3000[\s\S]*SWITCH 3002[\s\S]*PROXY_START/);
  assert.equal(out.match(/PROXY_START/g)?.length, 1);
});

test("without a release port the watcher keeps the old layout and never starts the switch", () => {
  const out = runScenario(`
active_port=""
start_proxy() { echo PROXY_START; return 0; }
supervise_proxy
echo "SERVING $(serving_port) NEXT $(next_backend_port)"
active_port=3001; echo "SERVING $(serving_port) NEXT $(next_backend_port)"
active_port=3002; echo "NEXT $(next_backend_port)"
printf '3002\\n' >"$UPSTREAM_FILE"; echo "READ [$(read_upstream_port)]"
printf '3000\\n' >"$UPSTREAM_FILE"; echo "READ [$(read_upstream_port)]"
kill "$old_pid" 2>/dev/null
`);
  assert.doesNotMatch(out, /PROXY_START/);
  assert.match(out, /SERVING 3000 NEXT 3001/);
  assert.match(out, /SERVING 3001 NEXT 3002/);
  assert.match(out, /NEXT 3001/);
  assert.match(out, /READ \[3002\]/);
  assert.match(out, /READ \[\]/);
});

test("end to end: two deploys with the real watcher functions under steady traffic", { timeout: 90000 }, async () => {
  const [proxyPort, portA, portB] = [await freePort(), await freePort(), await freePort()];
  const result = spawnSync(
    "bash",
    [
      "-c",
      `
set -uo pipefail
source ${SCRIPT}
set +e
log() { printf 'LOG %s\\n' "$*"; }
log_memory() { :; }
work=$(mktemp -d)
PROXY_PORT=${proxyPort}
BACKEND_PORTS="${portA} ${portB}"
UPSTREAM_FILE="$work/upstream"
ENV_BACKUP="$work/env"; : >"$ENV_BACKUP"
RELEASES_DIR="$work/releases"
STATE_FILE="$work/state"
SWITCH_DRAIN_SECONDS=1
clean_old_releases() { :; }
fake_release() {
  mkdir -p "$RELEASES_DIR/$1/.next" "$RELEASES_DIR/$1/node_modules/.bin"
  touch "$RELEASES_DIR/$1/.next/BUILD_ID"
  cat >"$RELEASES_DIR/$1/node_modules/.bin/next" <<'JS'
#!/usr/bin/env node
const a = process.argv, port = Number(a[a.indexOf("-p") + 1]), host = a[a.indexOf("-H") + 1];
const name = require("path").basename(process.cwd());
require("http").createServer((q, r) => { r.setHeader("connection", "close"); r.end(name); }).listen(port, host);
process.on("SIGTERM", () => process.exit(0));
JS
  chmod +x "$RELEASES_DIR/$1/node_modules/.bin/next"
}
build_release() { fake_release "$1"; }
fake_release first
active_sha=first; active_dir="$RELEASES_DIR/first"
start_next "$active_dir" || { echo FIRST_START_FAILED; exit 1; }
traffic() {
  while [ ! -e "$work/stop" ]; do
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "http://127.0.0.1:$PROXY_PORT/" 2>/dev/null)
    echo "$(date +%s%3N) $code" >>"$work/$1"
  done
}
traffic codes1 & t1=$!
deploy_sha second; echo "DEPLOY1=$? PORT=$active_port"
touch "$work/stop"; wait "$t1"; rm -f "$work/stop"
traffic codes2 & t2=$!
deploy_sha third; echo "DEPLOY2=$? PORT=$active_port"
touch "$work/stop"; wait "$t2"
echo "SERVED=$(curl -s "http://127.0.0.1:$PROXY_PORT/")"
for n in 1 2; do
  awk -v n="$n" '$2 == 200 { ok++ } $2 != 200 { fail++; if (!first) first = $1; last = $1 }
    END { printf "FAIL%s=%d OK%s=%d GAP%s=%d\\n", n, fail, n, ok, n, (fail ? last - first : 0) }' "$work/codes$n"
done
stop_next; stop_proxy
`,
    ],
    { encoding: "utf8", timeout: 85000 },
  );
  const out = result.stdout + result.stderr;
  assert.equal(result.status, 0, out);
  assert.match(out, new RegExp(`DEPLOY1=0 PORT=${portA}`), out);
  assert.match(out, new RegExp(`DEPLOY2=0 PORT=${portB}`), out);
  assert.match(out, /SERVED=third/, out);
  // Second deploy runs fully behind the switch: not one failed request.
  assert.match(out, /FAIL2=0 OK2=[1-9]/, out);
  // The one-time move off port 3000 leaves a gap of about a second, not the
  // minute and a half of the old stop-then-start.
  const gap1 = Number(/GAP1=(\d+)/.exec(out)?.[1] ?? 99999);
  assert.ok(gap1 < 3000, out);
});
