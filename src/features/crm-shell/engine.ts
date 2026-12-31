import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";

import { DIRECTION_ALIASES } from "@/features/legacy-crm/entity-tokens";
import { composeProductionHtml } from "@/features/legacy-crm/production-ui";

/**
 * The new interface shows the CRM's own numbers, not a second copy of them.
 *
 * Every calculation (project sums, stages, next step, funnel, month totals)
 * lives in the working CRM script. Here that same script is loaded on the
 * server without a browser, given the workspace this employee is allowed to
 * see, and asked for ready read models. Nothing is saved from here.
 */

const LEGACY_DIR = path.join(process.cwd(), "private", "legacy");
// The modules the working CRM is composed from, plus the read models of the new interface.
const MODULES = ["production-stages.js", "project-cabinet.js", "owner-board.js", "project-claims.js", "installer-day.js", "contractor-job.js", "staff-notes.js", "crm-shell-models.js", "owner-dynamics-model.js"];
export const DEFAULT_TIME_ZONE = "America/Los_Angeles";

let compiled: vm.Script | null = null;

export function composeEngineSource(read: (file: string) => string = (file) => readFileSync(path.join(LEGACY_DIR, file), "utf8")) {
  const html = MODULES.reduce((page, file) => composeProductionHtml(page, read(file)), read("rolanpro-crm-cloud.html"));
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
  const main = scripts.sort((a, b) => b.length - a.length)[0];
  if (!main || !main.includes("function renderOrderCleanProgress(")) throw new Error("CRM script was not found in the legacy page.");
  return main;
}

function engineScript() {
  if (compiled && process.env.NODE_ENV === "production") return compiled;
  compiled = new vm.Script(composeEngineSource(), { filename: "rolanpro-crm-engine.js" });
  return compiled;
}

/** A browser that does nothing: the script only has to load and calculate. */
function createSandbox() {
  const noop: unknown = new Proxy(function () {}, {
    get: (_target, key) => (key === Symbol.toPrimitive ? () => "" : key === "then" ? undefined : noop),
    apply: () => noop,
    construct: () => noop as object,
  });
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, String(value)),
    removeItem: (key: string) => void store.delete(key),
  };
  const listener = { addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true };
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  class Channel {
    postMessage() {}
    close() {}
    addEventListener() {}
  }
  const sandbox: Record<string, unknown> = {
    CRM_SHELL_MARKER_DIRECTION_ALIASES: { ...DIRECTION_ALIASES },
    console: { log() {}, info() {}, debug() {}, warn() {}, error() {} },
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: () => 0,
    clearInterval() {},
    requestAnimationFrame: () => 0,
    cancelAnimationFrame() {},
    queueMicrotask() {},
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    structuredClone,
    atob,
    btoa,
    performance,
    crypto: globalThis.crypto,
    navigator: { userAgent: "rolanpro-server", language: "ru", onLine: true, serviceWorker: noop, clipboard: noop },
    location: {
      protocol: "https:",
      hostname: "server.local",
      host: "server.local",
      pathname: "/legacy-crm",
      hash: "",
      search: "",
      href: "https://server.local/legacy-crm",
      origin: "https://server.local",
      assign() {},
      replace() {},
      reload() {},
    },
    localStorage: storage,
    sessionStorage: storage,
    document: {
      ...listener,
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: () => null,
      createElement: () => noop,
      body: noop,
      documentElement: noop,
      head: noop,
      cookie: "",
      readyState: "complete",
      visibilityState: "visible",
      title: "",
    },
    // Network calls never resolve: the engine reads the workspace it was given and nothing else.
    fetch: () => new Promise(() => {}),
    alert() {},
    confirm: () => false,
    prompt: () => null,
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    ...listener,
    history: { pushState() {}, replaceState() {} },
    innerWidth: 1280,
    innerHeight: 800,
    screen: {},
    Image: noop,
    Audio: noop,
    FileReader: noop,
    Notification: noop,
    speechSynthesis: noop,
    MutationObserver: Observer,
    IntersectionObserver: Observer,
    ResizeObserver: Observer,
    BroadcastChannel: Channel,
    CustomEvent: class {},
    Event: class {},
  };
  for (const name of ["window", "self", "globalThis", "top", "parent"]) sandbox[name] = sandbox;
  return sandbox;
}

export function resolveTimeZone(value: string | null | undefined) {
  if (!value || value.length > 64) return DEFAULT_TIME_ZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return value;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

export type EngineViewer = {
  /** CRM cards this employee may act as (from the employee directory). */
  legacyUserIds: string[];
  /** The CRM role the session is signed in with. Field roles only read the calendar. */
  role: "owner" | "manager" | "installer" | "measurer";
  timeZone?: string;
};

export type EngineRequest =
  | { model: "overview"; period?: string; shift?: number }
  | { model: "money"; period?: string; shift?: number }
  | { model: "analytics"; period?: string; shift?: number }
  | { model: "ownerDynamics"; from: string; to: string }
  | { model: "projects" }
  | { model: "leadLinks" }
  | { model: "clients" }
  | { model: "tasks" }
  | { model: "inventory" }
  | { model: "materials" }
  | { model: "calendar"; from: string; to: string }
  | { model: "districts"; period: string }
  | { model: "myPay"; from: string; to: string }
  | { model: "installerCabinet"; week: string; from: string; to: string; historyFrom: string; historyTo: string; historyAll?: boolean }
  | { model: "project"; projectId: string }
  | { model: "margin"; projectId: string }
  /** The server's own match of Zelle payments to projects; the answer is a list of changes (payments/zelle-match.ts). */
  | { model: "bankMatch"; transactions: unknown[]; proposals: unknown[]; since?: string }
  | { model: "proposalPublish"; projectId: string };

/**
 * Pictures and files kept inside the workspace (photo previews, signatures, team photos, film pictures) are
 * stored as text, tens of kilobytes each. The calculations only ask whether a picture is there and what kind
 * it is, never what it shows, yet every screen used to carry all of them through the engine: the whole text
 * was copied, hashed for the short cache and parsed again inside the CRM script. Only the beginning of each
 * one ("data:image/jpeg;base64,") is passed on, so "is there a photo" and "is it a picture" read the same.
 * The one project page that shows its own photos gets that project's pictures in full, and so does a КП being
 * published, whose project fields may be saved back.
 */
export const ENGINE_INLINE_FILE_LIMIT = 2048;

function inlineFileStub(value: string) {
  const comma = value.indexOf(",");
  return comma > 0 && comma < 100 ? value.slice(0, comma + 1) : "data:,";
}

function slimValue(value: unknown): unknown {
  if (typeof value === "string") {
    return value.length > ENGINE_INLINE_FILE_LIMIT && value.startsWith("data:") ? inlineFileStub(value) : value;
  }
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    let copy: unknown[] | null = null;
    for (let index = 0; index < value.length; index += 1) {
      const next = slimValue(value[index]);
      if (next !== value[index]) {
        copy ??= value.slice();
        copy[index] = next;
      }
    }
    return copy ?? value;
  }
  let copy: Record<string, unknown> | null = null;
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    const next = slimValue(item);
    if (next !== item) {
      copy ??= { ...(value as Record<string, unknown>) };
      copy[key] = next;
    }
  }
  return copy ?? value;
}

/** The workspace as the engine needs it: the same records, without the inside of stored pictures and files. Never changes `payload`. */
export function slimEnginePayload(payload: unknown, request: EngineRequest): unknown {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return payload;
  const keepId = request.model === "project" || request.model === "proposalPublish" ? request.projectId : null;
  const source = payload as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(source)) {
    if (key === "orders" && keepId && Array.isArray(item)) {
      result[key] = item.map((order) =>
        order && typeof order === "object" && (order as { id?: unknown }).id === keepId ? order : slimValue(order));
    } else {
      result[key] = slimValue(item);
    }
  }
  return result;
}

/** Prepares the CRM script once after a server start, so the first screen someone opens does not wait for it. */
export function warmCrmEngine() {
  engineScript();
}

/**
 * Runs the CRM calculations over one workspace and returns a plain JSON model.
 * The call is synchronous on purpose: the time zone of the viewer is applied
 * for its duration only, so dates and month borders match what the same person
 * sees in the working CRM on their own device.
 */
export function runCrmEngine<T>(
  payload: unknown,
  viewer: EngineViewer,
  request: EngineRequest,
  script: vm.Script = engineScript(),
  /** Records the working CRM loads beside the workspace (consultations booked from leads). */
  extras: { consultations?: unknown[] } = {},
): T {
  const input = JSON.stringify({ payload: slimEnginePayload(payload, request), viewer: { legacyUserIds: viewer.legacyUserIds, role: viewer.role }, request, consultations: extras.consultations });
  const timeZone = resolveTimeZone(viewer.timeZone);
  const cache = engineCache(script);
  const key = createHash("sha256").update(timeZone).update("\0").update(input).digest("hex");
  const now = Date.now();
  const kept = cache.get(key);
  // A fresh copy every time: callers may add to the model they get back.
  if (kept && now - kept.at < ENGINE_CACHE_MS) return JSON.parse(kept.output) as T;

  const sandbox = createSandbox();
  sandbox.__crmShellInput = input;
  const context = vm.createContext(sandbox);
  const previousZone = process.env.TZ;
  process.env.TZ = timeZone;
  try {
    script.runInContext(context);
    const output = vm.runInContext("crmShellRun(__crmShellInput)", context, { timeout: 5000 }) as string;
    const result = JSON.parse(output) as T;
    cache.delete(key);
    cache.set(key, { at: now, output });
    for (const [old, entry] of cache) {
      if (cache.size <= ENGINE_CACHE_SIZE && now - entry.at < ENGINE_CACHE_MS) break;
      cache.delete(old);
    }
    return result;
  } finally {
    if (previousZone === undefined) delete process.env.TZ;
    else process.env.TZ = previousZone;
  }
}

/**
 * Server speed (Owner, 2026-12-09: «делай дальше»). Every screen of the new interface asks the engine, and each
 * answer used to load the whole working CRM script (about 4 MB) again — the same screen opened twice, or by two
 * of its parts at once, paid for it twice. The same workspace, viewer, question and time zone get the same answer
 * for a few seconds: the key is a hash of exactly what the engine is given, so a change in the data, another
 * employee or another question is a new key and is calculated again. Kept per script, so a rebuilt script in
 * development starts empty; only the text of the answer is kept, never a live object.
 */
export const ENGINE_CACHE_MS = 15_000;
export const ENGINE_CACHE_SIZE = 50;
const engineCaches = new WeakMap<vm.Script, Map<string, { at: number; output: string }>>();
function engineCache(script: vm.Script) {
  let cache = engineCaches.get(script);
  if (!cache) engineCaches.set(script, (cache = new Map()));
  return cache;
}
