import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { withOptionalDeviceWorkspace } from "./device-workspace";
import { ENTITY_TOKENS_HTML } from "./entity-tokens";
import { replaceLegacyBootstrapLogin } from "./html-shell";
import { composeProductionHtml } from "./production-ui";
import { workingLeadIntakeHtml } from "./working-lead-intake";
import { withContactFieldRules } from "./contact-field-rules-ui";
import { directWorkspacePresentation } from "./direct-workspace-presentation";
import { directCrmWorkspaceEnabled } from "./working-ui-address";
import { LEGACY_PAGE_FILES, browserHasPage, legacyPageForSession, loadLegacyPage } from "./page-cache";

const legacyDir = path.join(process.cwd(), "private", "legacy");
const route = readFileSync("app/legacy-crm/route.ts", "utf8");

test("the cached page includes the current CRM modules and bootstrap adaptations", async () => {
  const read = (file: string) => readFileSync(path.join(legacyDir, file), "utf8");
  const unstyled = workingLeadIntakeHtml(withOptionalDeviceWorkspace(replaceLegacyBootstrapLogin(
    composeProductionHtml(
      composeProductionHtml(
        composeProductionHtml(
          composeProductionHtml(
            composeProductionHtml(
              composeProductionHtml(read("rolanpro-crm-cloud.html"), read("production-stages.js")),
              read("project-cabinet.js"),
            ),
            read("owner-board.js"),
          ),
          read("project-claims.js"),
        ),
        read("measurer-window-entry.js"),
      ),
      read("manager-measure-desktop.js"),
    ),
  )));
  const configured = withContactFieldRules(unstyled);
  const cloudHtml = directCrmWorkspaceEnabled() ? directWorkspacePresentation(configured) : configured;
  if (directCrmWorkspaceEnabled()) assert.equal((cloudHtml.match(/class="crm-topbar-portrait"/g) ?? []).length, 1);
  const headIndex = cloudHtml.toLowerCase().indexOf("<head>");
  const withTokens = `${cloudHtml.slice(0, headIndex + 6)}${ENTITY_TOKENS_HTML}${cloudHtml.slice(headIndex + 6)}`;
  const bodyEnd = withTokens.toLowerCase().lastIndexOf("</body>");
  const expected = `${withTokens.slice(0, bodyEnd)}<!--session-->${withTokens.slice(bodyEnd)}`;

  const page = await loadLegacyPage(legacyDir);
  assert.equal(legacyPageForSession(page, "<!--session-->").html, expected);
  // The second open does not stitch again: the very same object comes back.
  assert.equal(await loadLegacyPage(legacyDir), page);
});

test("an edited file is stitched again; the ETag follows the page and the session additions", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "legacy-page-"));
  const shell = (label: string) => `<!doctype html><html><head></head><body>
<div id="app"><div>login</div></div>
<script>
function shown() {
  return '${label}';
}
// ---------- BOOT ----------
</script>
</body></html>`;
  writeFileSync(path.join(dir, "rolanpro-crm-cloud.html"), shell("one"));
  for (const file of LEGACY_PAGE_FILES.slice(1)) writeFileSync(path.join(dir, file), "");

  const first = await loadLegacyPage(dir);
  assert.match(first.html, /return 'one'/);
  const a = legacyPageForSession(first, "<i>owner</i>");
  const b = legacyPageForSession(first, "<i>manager</i>");
  assert.notEqual(a.etag, b.etag);
  assert.equal(legacyPageForSession(first, "<i>owner</i>").etag, a.etag);
  // The single-entry script (owner and managers) goes first in <head> and is part of the ETag.
  const moved = legacyPageForSession(first, "<i>owner</i>", "<!--entry-->");
  assert.notEqual(moved.etag, a.etag);
  assert.ok(moved.html.includes(`<head><!--entry-->${ENTITY_TOKENS_HTML}`));

  writeFileSync(path.join(dir, "rolanpro-crm-cloud.html"), shell("two"));
  const later = new Date(Date.now() + 5000);
  utimesSync(path.join(dir, "rolanpro-crm-cloud.html"), later, later);
  const second = await loadLegacyPage(dir);
  assert.match(second.html, /return 'two'/);
  assert.notEqual(legacyPageForSession(second, "<i>owner</i>").etag, a.etag);
});

test("every bundled copy of the module shares one cache, so the warm-up warms the route", async () => {
  const page = await loadLegacyPage(legacyDir);
  const store = (globalThis as Record<symbol, { cached: { page: unknown } | null }>)[Symbol.for("rolanpro.legacyPageCache")];
  assert.equal(store?.cached?.page, page);
  const source = readFileSync("src/features/legacy-crm/page-cache.ts", "utf8");
  assert.doesNotMatch(source, /^let (cached|pending)\b/m);
});

test("If-None-Match: only the same ETag means the browser already has the page", () => {
  assert.equal(browserHasPage(null, '"abc"'), false);
  assert.equal(browserHasPage('"abc"', '"abc"'), true);
  assert.equal(browserHasPage('W/"abc"', '"abc"'), true);
  assert.equal(browserHasPage('"old", "abc"', '"abc"'), true);
  assert.equal(browserHasPage('"old"', '"abc"'), false);
});

test("the route checks sign-in before it may answer «not modified», and the page asks the server each time", () => {
  assert.ok(route.indexOf("getRequestSession(request)") < route.indexOf("browserHasPage("));
  assert.ok(route.indexOf("must_change_password") < route.indexOf("browserHasPage("));
  assert.match(route, /"Cache-Control": "private, no-cache"/);
  assert.match(route, /status: 304/);
  assert.doesNotMatch(route, /readFile\(/);
  assert.match(route, /\$\{BACK_FORWARD_RELOAD_HTML\}\$\{INTERFACE_LAYER_HTML\}/);
  assert.ok(route.indexOf("${INTERFACE_LAYER_HTML}") < route.indexOf("${INSTALLER_CABINET_HTML}"));
});
