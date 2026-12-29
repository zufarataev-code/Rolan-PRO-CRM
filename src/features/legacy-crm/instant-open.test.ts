import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

import { jsonWithEtag } from "./json-etag";
import { legacyPageForSession, loadLegacyPage } from "./page-cache";

// Owner, 2026-11-28: «сделай так, чтобы у нас CRM мгновенно открывалась».
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stateRoute = readFileSync("app/api/v1/legacy-crm/state/route.ts", "utf8");
const pageRoute = readFileSync("app/legacy-crm/route.ts", "utf8");
const fn = (name: string) => {
  const start = html.search(new RegExp(`(async )?function ${name}\\(`));
  assert.ok(start >= 0, name);
  return html.slice(start, html.indexOf("\n}\n", start) + 3);
};

test("an unchanged workspace is answered «not modified» instead of the whole file again", async () => {
  const body = { data: { payload: { users: [{ id: "u1" }] }, revision: 7 }, meta: {}, errors: [] };
  const first = jsonWithEtag(body, null);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("cache-control"), "private, no-cache");
  assert.deepEqual(await first.json(), body);
  const etag = first.headers.get("etag") ?? "";
  assert.match(etag, /^"[\w-]+"$/);

  const again = jsonWithEtag(body, etag);
  assert.equal(again.status, 304);
  assert.equal(await again.text(), "");
  assert.equal(jsonWithEtag(body, `W/${etag}`).status, 304, "a proxy may weaken the tag");

  const changed = jsonWithEtag({ ...body, data: { ...body.data, revision: 8 } }, etag);
  assert.equal(changed.status, 200, "a change by anyone gives the new data");
  assert.notEqual(changed.headers.get("etag"), etag);
});

test("only the browser's own request may get «not modified»; server-side readers get the body", () => {
  assert.match(stateRoute, /if \(request\.nextUrl\.pathname === "\/api\/v1\/legacy-crm\/state"\) \{\n\s*[\s\S]*?return jsonWithEtag\(\{ data: browserData, meta: \{\}, errors: \[\] \}, request\.headers\.get\("if-none-match"\)\);\n\s*\}\n\s*return apiSuccess\(data\);/);
  assert.ok(stateRoute.indexOf("requireRequestSession(request, LEGACY_WORKSPACE_VIEW_ROLES)") < stateRoute.indexOf("jsonWithEtag("), "sign-in is checked first");
  // The browser now revalidates its copy instead of skipping its cache.
  assert.doesNotMatch(html, /fetch\('\/api\/v1\/legacy-crm\/state', \{ cache: 'no-store' \}\)/);
  assert.equal(html.split("fetch('/api/v1/legacy-crm/state', { cache: 'no-cache' })").length - 1, 4);
});

test("the sign-in key reaches the page before the CRM starts", async () => {
  const page = await loadLegacyPage(path.join(process.cwd(), "private", "legacy"));
  const { html: served, etag } = legacyPageForSession(page, "<!--late-->", "<script>window.__ROLANPRO_DEVICE_VIEW__ = \"k1\";</script>");
  const key = served.indexOf("__ROLANPRO_DEVICE_VIEW__ = \"k1\"");
  assert.ok(key > 0 && key < served.indexOf("else if (ROLANPRO_CLOUD) cloudBoot();"), "set before cloudBoot runs");
  assert.ok(served.indexOf("<!--late-->") > served.indexOf("else if (ROLANPRO_CLOUD) cloudBoot();"));
  assert.notEqual(legacyPageForSession(page, "<!--late-->", "<script>window.__ROLANPRO_DEVICE_VIEW__ = \"k2\";</script>").etag, etag, "another sign-in, another page tag");
  assert.match(pageRoute, /const headUi = `\$\{singleEntry\}\$\{fieldEntry\}\$\{EMBED_FRAME_HEAD_HTML\}\$\{directProjectExit\}\$\{directProjectMenu\}\$\{CRM_THEME_HTML\}\$\{deviceViewUi\}`;\n\s*const \{ html: htmlWithCloudUi, etag \} = legacyPageForSession\(page, injectedUi, headUi\);/);
  // A field employee's workspace depends on today's assignments: no copy for them.
  assert.match(pageRoute, /const owner = session\.roles\.includes\(ROLE_CODES\.OWNER\);\n\s*if \(!owner && \(!isPrivilegedLegacyWorkspaceRole\(session\.roles\) \|\| session\.roles\.includes\(ROLE_CODES\.INSTALLER\)\)\) return "";\n\s*const identity/);
  assert.match(pageRoute, /session\.user\.user_id,\n\s*\[\.\.\.session\.roles\]\.sort\(\)\.join\(","\),[\s\S]*session\.preview \? "preview" : "own"/);
});

test("the copy on the device is shown at once to the same sign-in only, and only to look at", () => {
  const store = new Map<string, string>();
  const root = { inert: false, dataset: {} as Record<string, string>, innerHTML: "" };
  const rendered: string[] = [];
  const sandbox: Record<string, unknown> = {
    window: { __ROLANPRO_DEVICE_VIEW__: "me" },
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
    document: { getElementById: () => root },
    state: { currentUserId: null, lang: "ru" },
    db: null,
    getUser: (id: string) => ({ id, lang: "en" }),
    parseHash: () => {},
    renderNow: () => rendered.push(String((sandbox.db as { users: unknown[] }).users.length)),
    cloudStatus: () => {},
    console,
    Date,
    JSON,
    Number,
    Array,
  };
  vm.runInNewContext(
    `${html.match(/const CLOUD_DEVICE_VIEW_STORE = [^\n]+\nconst CLOUD_DEVICE_VIEW_MAX_AGE = [^\n]+\n/)?.[0]}
     ${fn("cloudRememberDeviceView")}${fn("cloudForgetDeviceView")}${fn("cloudShowDeviceView")}${fn("cloudLeaveDeviceView")}
     this.api = { cloudRememberDeviceView, cloudForgetDeviceView, cloudShowDeviceView, cloudLeaveDeviceView,
       set: (d, s) => { db = d; state = s; }, get: () => ({ db, state }) };`,
    sandbox,
  );
  const api = sandbox.api as {
    cloudRememberDeviceView(): void; cloudForgetDeviceView(): void; cloudShowDeviceView(): boolean; cloudLeaveDeviceView(): void;
    set(d: unknown, s: unknown): void; get(): { db: unknown; state: { currentUserId: string | null } };
  };

  assert.equal(api.cloudShowDeviceView(), false, "nothing kept yet: wait for the server as before");
  store.set("rolanpro_crm", JSON.stringify({ users: [{ id: "u_m1" }] }));
  api.set(null, { currentUserId: "u_m1", lang: "ru" });
  api.cloudRememberDeviceView();
  api.set(null, { currentUserId: null, lang: "ru" });

  assert.equal(api.cloudShowDeviceView(), true);
  assert.deepEqual([rendered.length, api.get().state.currentUserId, root.inert, root.dataset.deviceCopy], [1, "u_m1", true, "1"]);
  api.cloudLeaveDeviceView();
  assert.deepEqual([root.inert, root.dataset.deviceCopy], [false, undefined]);

  (sandbox.window as Record<string, string>).__ROLANPRO_DEVICE_VIEW__ = "someone-else";
  api.set(null, { currentUserId: null, lang: "ru" });
  assert.equal(api.cloudShowDeviceView(), false, "another sign-in on this phone sees nothing");
  assert.equal(api.get().db, null);

  (sandbox.window as Record<string, string>).__ROLANPRO_DEVICE_VIEW__ = "me";
  const meta = JSON.parse(store.get("rolanpro_crm_view") ?? "{}");
  store.set("rolanpro_crm_view", JSON.stringify({ ...meta, savedAt: Date.now() - 15 * 24 * 3600 * 1000 }));
  assert.equal(api.cloudShowDeviceView(), false, "a copy older than two weeks is not shown");

  store.set("rolanpro_crm_view", JSON.stringify(meta));
  api.cloudForgetDeviceView();
  assert.deepEqual([store.has("rolanpro_crm"), store.has("rolanpro_crm_view")], [false, false], "sign-out leaves no copy");
});

test("the CRM shows the copy before asking the server, and works on the server's data only", () => {
  const boot = fn("cloudBoot");
  assert.ok(boot.indexOf("cloudShowDeviceView();") < boot.indexOf("fetch('/api/v1/auth/me'"));
  assert.match(boot, /db = stateResult\.data\.payload;[\s\S]*cloudReady = true;[\s\S]*parseHash\(\);[\s\S]*if \(document\.getElementById\('app'\)\?\.dataset\.deviceCopy\) renderNow\(\);\n\s*else render\(\);\n\s*cloudLeaveDeviceView\(\);/, "taps work again only once the server's data is drawn");
  assert.equal(boot.split("cloudLeaveDeviceView();").length - 1, 2, "unlocked only after the fresh render, or on the error screen");
  assert.match(boot, /if \(cacheCrmWorkspace\(\)\) cloudRememberDeviceView\(\);/);
  assert.match(boot, /cloudStatus\('CRM временно недоступна', 'red'\);\n\s*cloudLeaveDeviceView\(\);/);
  assert.match(html, /\['click', 'input', 'change', 'submit', 'keydown'\]\.forEach\(type => document\.addEventListener\(type, event => \{\n\s*const root = document\.getElementById\('app'\);\n\s*if \(root\?\.dataset\.deviceCopy && root\.contains\(event\.target\)\) \{ event\.preventDefault\(\); event\.stopPropagation\(\); \}/, "browsers without inert ignore taps on the copy too");
  assert.match(fn("cloudServerLogout"), /cloudForgetDeviceView\(\);\n\s*await fetch\('\/api\/v1\/auth\/logout'/);
  assert.match(readFileSync("src/features/crm-shell/shell.tsx", "utf8"), /removeItem\("rolanpro_crm_view"\);\n\s*window\.localStorage\.removeItem\("rolanpro_crm"\);[\s\S]*window\.location\.assign\("\/login"\)/);
});


test("hosted cache storage failure cannot prevent CRM from saving to the server", () => {
  const error = new Error("storage denied");
  const context = {
    ROLANPRO_CLOUD: true,
    db: { users: [] },
    localStorage: { setItem() { throw error; } },
    console: { warn() {} },
  };
  const cache = vm.runInNewContext(fn("cacheCrmWorkspace") + "; cacheCrmWorkspace", context);
  assert.equal(cache(), false);
  context.ROLANPRO_CLOUD = false;
  assert.throws(cache, error);
  assert.match(fn("save"), /cacheCrmWorkspace\(\);\s*if \(ROLANPRO_CLOUD && cloudReady\) \{\s*cloudScheduleSave\(\);/);
});
