import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const cabinet = readFileSync("private/legacy/project-cabinet.js", "utf8");

test("the header contains client contacts: address, the phone number, SMS, WhatsApp, email and edit", () => {
  assert.match(html, /function projectCommandContactsHtml\(o, c, \{ compact = false \} = \{\}\)/);
  // UI stage 1 (a2): the hidden copy of the next-step button is gone from the header.
  assert.match(html, /\$\{projectCommandContactsHtml\(o, c, \{ compact: !showVisit \}\)\}<\/div>\$\{showVisit \? projectPassVisitHtml\(o\) : \'\'\}<\/div>/);
  assert.doesNotMatch(html.slice(html.indexOf('function renderProjectCommandHeader('), html.indexOf('function projectLineScopeRows(')), /project-command-hero-actions|renderOrderActionCard\(primary\)/);
  assert.match(html, /href="tel:/);
  assert.match(html, /<b>\$\{academyEsc\(formatClientPhoneDisplay\(phone\)\)\}<\/b>/, 'the number itself is written on the card');
  assert.match(html, /openClientConversation\('\$\{o\.id\}','sms'\)/);
  assert.match(html, /openClientConversation\('\$\{o\.id\}','whatsapp'\)/);
  assert.match(html, /href="mailto:/);
  assert.match(html, /openClientContactProfile\('\$\{jsQuote\(c\.id \|\| ''\)\}','\$\{o\.id\}'\)" data-project-client-card aria-label="Карточка клиента"/);
});

test("a collapsed office service shows compact material facts with price, «Изменить» and a visible 🗑", () => {
  assert.match(stages, /const edit = money && \(!CLOSED_PROJECT_STATUSES\.includes\(o\.status\) \|\| currentUser\(\)\?\.role === 'owner'\);/);
  assert.match(stages, /'✏️ Изменить' : 'Подробнее'/);
  assert.match(stages, /class="project-service-remove"[^`]*onclick="projectCardRemoveLine\('\$\{o\.id\}','\$\{jsQuote\(line\.key\)\}'\)">🗑<\/button>/);
  assert.match(stages, /\$\{manage \? \(referenceCompact \? referenceMaterial \+ officeFacts : officeFacts \+ officeDetails\) :/, "office summary shows materials and facts; other roles only when opened");
  assert.match(stages, /\$\{manage && referenceCompact \? referenceDetails : ''\}<button type="button" class="project-service-arrow"/, "details and edit stay in one action row");
  assert.match(cabinet, /function projectCardRemoveLine\(oid, key\) \{\s*projectEditorRemove\(oid, key\);/);
  assert.match(html, /\.project-service-row \{ grid-template-columns:minmax\(0,1fr\) auto auto; \}/);
});

test("in «Редактировать проект» a tap on the service opens that service in the working card", () => {
  assert.match(cabinet, /class="rpe-name rpe-open"[^>]*onclick="projectEditorOpenService\('\$\{oid\}','\$\{key\}'\)"/);
  assert.match(cabinet, /✏️ Изменить ›/);
  assert.match(cabinet, /📐 Окна и размеры/);
  assert.doesNotMatch(cabinet, />размеры в замере</);
  assert.match(cabinet, /function projectEditorOpenService\(oid, key\) \{[\s\S]*?state\.projectCabinetBypass = oid;[\s\S]*?state\.projectCardSelection = \{[\s\S]*?\[oid\]: key \};[\s\S]*?scrollIntoView/);
  assert.match(html, /projectCabinetEnabled\(u\) && state\.projectCabinetBypass !== o\.id\) return editBanner/);
  assert.match(stages, /data-service-row="\$\{academyEsc\(line\.key\)\}"/);
});
