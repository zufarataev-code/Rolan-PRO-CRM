// Port switch for the production CRM (started by deploy/watch-production.sh).
//
// nginx always sends the CRM's traffic to port 3000. Before Nov 2026 the
// Next.js release itself listened there, so every deploy stopped the old
// release before the new one started: up to ~1.5 minutes of 502s per merge
// (RunCloud alerts Nov 26, Nov 27). Now this tiny TCP relay owns port 3000 and
// forwards each connection to the release port written in the target file
// (3001 or 3002). The watcher starts the new release on the free port, waits
// until it is healthy, rewrites the target file, and only then stops the old
// release, so nginx never sees a closed port. No nginx change is needed.
//
// While no release answers (a crash being restarted by the watcher), a new
// connection waits and retries for up to RETRY_LIMIT_MS instead of failing at
// once. Plain Node, no dependencies: it must not change with the CRM's
// node_modules.

import fs from "node:fs";
import net from "node:net";

const listenPort = Number(process.env.PORT_SWITCH_LISTEN_PORT || 3000);
const listenHost = process.env.PORT_SWITCH_LISTEN_HOST || "0.0.0.0";
const targetFile = process.env.PORT_SWITCH_TARGET_FILE || "";
const targetHost = process.env.PORT_SWITCH_TARGET_HOST || "127.0.0.1";
const RETRY_MS = Number(process.env.PORT_SWITCH_RETRY_MS || 250);
const RETRY_LIMIT_MS = Number(process.env.PORT_SWITCH_RETRY_LIMIT_MS || 15000);

function log(message) {
  process.stdout.write(`[${new Date().toISOString()}] port-switch: ${message}\n`);
}

if (!targetFile) {
  log("PORT_SWITCH_TARGET_FILE is not set");
  process.exit(1);
}

// Re-read the target only when the file changes. The watcher replaces it with
// mv, so the inode changes even when the size and mtime look the same.
let cachedKey = "";
let cachedPort = 0;
function targetPort() {
  try {
    const stat = fs.statSync(targetFile);
    const key = `${stat.ino}:${stat.size}:${stat.mtimeMs}`;
    if (key !== cachedKey) {
      const port = Number(fs.readFileSync(targetFile, "utf8").trim());
      const valid = Number.isInteger(port) && port > 0 && port < 65536 && port !== listenPort;
      if (valid && port !== cachedPort) log(`forwarding to port ${port}`);
      cachedPort = valid ? port : 0;
      cachedKey = key;
    }
  } catch {
    // Keep the last known port while the file is briefly missing.
  }
  return cachedPort;
}

const server = net.createServer({ allowHalfOpen: true }, (client) => {
  const startedAt = Date.now();
  let upstream = null;
  let closed = false;

  client.pause();
  client.on("error", () => client.destroy());
  // "close" comes after both directions ended (or after an error): nothing
  // more can reach this client, so the release side is dropped too.
  client.on("close", () => {
    closed = true;
    if (upstream) upstream.destroy();
  });

  const retry = () => {
    if (closed) return;
    if (Date.now() - startedAt >= RETRY_LIMIT_MS) {
      client.destroy();
      return;
    }
    setTimeout(connect, RETRY_MS);
  };

  const connect = () => {
    if (closed) return;
    const port = targetPort();
    if (!port) {
      retry();
      return;
    }
    const socket = net.connect({ host: targetHost, port, allowHalfOpen: true });
    socket.on("error", () => {
      socket.destroy();
      if (upstream === socket) client.destroy();
      else retry();
    });
    socket.once("connect", () => {
      if (closed) {
        socket.destroy();
        return;
      }
      upstream = socket;
      // A clean end of the release side is passed on by pipe(), which flushes
      // the rest of the response first; only an error cuts the client off.
      socket.on("close", (hadError) => {
        if (hadError) client.destroy();
      });
      socket.pipe(client);
      client.pipe(socket);
      client.resume();
    });
  };

  connect();
});

server.on("error", (error) => {
  log(`cannot listen on ${listenHost}:${listenPort}: ${error.message}`);
  process.exit(1);
});

server.listen(listenPort, listenHost, () => {
  log(`listening on ${listenHost}:${listenPort}`);
  targetPort();
});

function shutdown() {
  server.close();
  // Let requests already in flight finish, but never hang the watcher.
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
