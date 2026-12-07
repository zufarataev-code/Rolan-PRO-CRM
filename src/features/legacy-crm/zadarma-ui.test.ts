import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

test("legacy CRM uses server-side Zadarma instead of exposing secrets", () => {
  assert.match(html, /Zadarma — телефония CRM/);
  assert.match(html, /async function startManagedCall\(phone\)/);
  assert.match(html, /zadarmaApi\('\/callback'/);
  assert.doesNotMatch(html, /id="zadarma-api-secret"/);
});

test("Zadarma calls sync into CRM and missed calls become tasks", () => {
  assert.match(html, /async function syncZadarmaCalls\(\)/);
  assert.match(html, /provider:'zadarma'/);
  assert.match(html, /title:`Пропущенный звонок:/);
  assert.match(html, /zadarmaCallId:externalId/);
});

test("manual call result merges with the Zadarma call on the same number", () => {
  assert.match(html, /function coldLinkManualToZadarma\(p, record\)/);
  assert.match(html, /Math\.abs\(new Date\(c\.at\)\.getTime\(\) - at\) <= 30 \* 60000/);
  assert.match(html, /if \(manual\) \{ manual\.providerCallId = externalId;/);
});

test("recordings play from a temporary Zadarma link and owner can run a Russian review", () => {
  assert.match(html, /zadarmaApi\('\/recording\/' \+ encodeURIComponent\(pbxCallId\)\)/);
  assert.match(html, /zadarmaApi\('\/analyze\/' \+ encodeURIComponent\(pbxCallId\), \{/);
  assert.match(html, /if \(!coldIsOwner\(\)\) \{ alert\('Разбор звонков доступен владельцу'\)/);
  assert.match(html, /Zadarma не подключена: ключи на сервере/);
});

test("call reviews stay owner-only and never enter the shared workspace", () => {
  assert.match(html, /const coldAnalysisCache = \{\};/);
  assert.match(html, /coldAnalysisCache\[pbxCallId\] = analysis;/);
  assert.doesNotMatch(html, /z\.analysis = analysis/);
  assert.doesNotMatch(html, /c\.analysis = analysis/);
  assert.doesNotMatch(html, /ai_summary/);
  const service = readFileSync("src/features/zadarma/service.ts", "utf8");
  assert.match(service, /omit: \{ transcript: true, analysis: true \}/);
});
