import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import { ENTITY_TOKENS_HTML } from "@/features/legacy-crm/entity-tokens";
import { replaceLegacyBootstrapLogin } from "@/features/legacy-crm/html-shell";
import { composeProductionHtml } from "@/features/legacy-crm/production-ui";
import { withOptionalDeviceWorkspace } from "@/features/legacy-crm/device-workspace";
import { withContactFieldRules } from "@/features/legacy-crm/contact-field-rules-ui";
import { workingLeadIntakeHtml } from "@/features/legacy-crm/working-lead-intake";
import { directCrmWorkspaceEnabled } from "@/features/legacy-crm/working-ui-address";
import { directWorkspacePresentation } from "@/features/legacy-crm/direct-workspace-presentation";

/**
 * Owner, 2026-11-28: «почему наша CRM очень долго грузится… чтобы она моментально
 * грузилась». The working CRM page is stitched from the legacy file and three
 * modules (~3.4 MB). Stitching replaces ~480 functions, each found by a regular
 * expression over the whole 2.9 MB file: about two seconds of CPU on every open,
 * during which the one Node.js process answers nobody else either. The files
 * never change while a release runs (each release lives in its own folder), so
 * the page is stitched once and kept in memory. Size and modification time are
 * checked on every open, so an edited file (local development) is picked up.
 */

export const LEGACY_PAGE_FILES = [
  "rolanpro-crm-cloud.html",
  "production-stages.js",
  "installer-rate-core.js",
  "project-cabinet.js",
  "owner-board.js",
  "project-claims.js",
  "installer-day.js",
  "contractor-job.js",
  "staff-notes.js",
] as const;

export type LegacyPage = {
  /** The stitched page with the entity tokens at the top of <head>. */
  html: string;
  /** Where the per-session <head> additions go: right after <head>, before the entity tokens. */
  headStart: number;
  /** Where the per-session additions go: just before the last </body>. */
  bodyEnd: number;
  /** A fingerprint of the stitched page, the base of the page's ETag. */
  hash: string;
};

type PageStore = {
  cached: { key: string; page: LegacyPage } | null;
  pending: { key: string; promise: Promise<LegacyPage> } | null;
};

// Next.js bundles this module separately into the route and into
// instrumentation.ts, so module-level variables would give each its own copy:
// the warm-up would stitch a page the route never sees. One store on
// globalThis is shared by every copy in the process.
const STORE_KEY = Symbol.for("rolanpro.legacyPageCache");
const store: PageStore = ((globalThis as Record<symbol, PageStore | undefined>)[STORE_KEY] ??= {
  cached: null,
  pending: null,
});

export function stitchLegacyPage(files: Record<(typeof LEGACY_PAGE_FILES)[number], string>): LegacyPage {
  const stitched = workingLeadIntakeHtml(withOptionalDeviceWorkspace(replaceLegacyBootstrapLogin(
    composeProductionHtml(composeProductionHtml(composeProductionHtml(composeProductionHtml(
      composeProductionHtml(
        composeProductionHtml(composeProductionHtml(composeProductionHtml(files["rolanpro-crm-cloud.html"], files["installer-rate-core.js"]), files["production-stages.js"]), files["project-cabinet.js"]),
        files["owner-board.js"],
      ),
      files["project-claims.js"],
    ), files["installer-day.js"]), files["contractor-job.js"]), files["staff-notes.js"]),
  )));
  const configured = withContactFieldRules(stitched);
  const cloudHtml = directCrmWorkspaceEnabled() ? directWorkspacePresentation(configured) : configured;
  // Entity colour tokens go first in <head>: the legacy palettes read
  // window.RP_ENTITY at parse time (src/features/legacy-crm/entity-tokens.ts).
  const headIndex = cloudHtml.toLowerCase().indexOf("<head>");
  const headStart = headIndex >= 0 ? headIndex + 6 : 0;
  const html = `${cloudHtml.slice(0, headStart)}${ENTITY_TOKENS_HTML}${cloudHtml.slice(headStart)}`;
  const closingBodyIndex = html.toLowerCase().lastIndexOf("</body>");
  return {
    html,
    headStart,
    bodyEnd: closingBodyIndex >= 0 ? closingBodyIndex : html.length,
    hash: createHash("sha1").update(html).digest("hex"),
  };
}

export async function loadLegacyPage(dir = path.join(process.cwd(), "private", "legacy")): Promise<LegacyPage> {
  const stats = await Promise.all(LEGACY_PAGE_FILES.map((file) => stat(path.join(dir, file))));
  const key = `${dir}|${stats.map((info) => `${info.size}:${info.mtimeMs}`).join("|")}`;
  if (store.cached?.key === key) return store.cached.page;
  // Several people opening the CRM right after a restart share one stitching.
  if (store.pending?.key === key) return store.pending.promise;

  const promise = (async () => {
    const contents = await Promise.all(LEGACY_PAGE_FILES.map((file) => readFile(path.join(dir, file), "utf8")));
    const files = Object.fromEntries(LEGACY_PAGE_FILES.map((file, index) => [file, contents[index]])) as Record<
      (typeof LEGACY_PAGE_FILES)[number],
      string
    >;
    return stitchLegacyPage(files);
  })();
  store.pending = { key, promise };
  try {
    const page = await promise;
    store.cached = { key, page };
    return page;
  } finally {
    if (store.pending?.promise === promise) store.pending = null;
  }
}

/**
 * The page with this session's additions, and its ETag: `headUi` first in
 * <head> (before the entity tokens) for what must act or be read as the CRM
 * starts; `injectedUi` just before </body>, which runs after it has started.
 */
export function legacyPageForSession(page: LegacyPage, injectedUi: string, headUi = "") {
  return {
    html: `${page.html.slice(0, page.headStart)}${headUi}${page.html.slice(page.headStart, page.bodyEnd)}${injectedUi}${page.html.slice(page.bodyEnd)}`,
    etag: `"${createHash("sha1").update(page.hash).update("\0").update(headUi).update("\0").update(injectedUi).digest("hex")}"`,
  };
}

/** True when the browser already holds exactly this page (If-None-Match). */
export function browserHasPage(ifNoneMatch: string | null, etag: string) {
  if (!ifNoneMatch) return false;
  return ifNoneMatch.split(",").some((tag) => {
    const value = tag.trim().replace(/^W\//, "");
    return value === etag || value === "*";
  });
}

/**
 * The page may now come from the browser's cache after a check with the
 * server (no-cache). A page restored by Back/Forward is reloaded at once, so it
 * is never shown without that check — after a sign-out it opens the login.
 */
export const BACK_FORWARD_RELOAD_HTML = `
    <script>
      window.addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });
    </script>
  `;
