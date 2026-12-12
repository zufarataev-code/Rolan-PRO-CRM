import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const cabinet = readFileSync("private/legacy/project-cabinet.js", "utf8");

test("the left column is the client card: phone, WhatsApp, email and edit under the address", () => {
  const contacts = html.slice(html.indexOf('function projectCommandContactsHtml('), html.indexOf('function renderProjectCommandHeader('));
  const header = html.slice(html.indexOf('function renderProjectCommandHeader('), html.indexOf('function projectLineScopeRows('));
  const leftColumn = header.slice(header.indexOf('class="project-command-hero-main"'), header.indexOf('class="project-command-facts"'));
  assert.match(leftColumn, /class="project-command-meta">\$\{addressHtml\}[^<]*<\/div>\s*\$\{projectCommandContactsHtml\(o, c\)\}/);
  // UI stage 1 (a2): the hidden copy of the next-step button is gone from the header.
  assert.doesNotMatch(header, /project-command-hero-actions|renderOrderActionCard\(primary\)/);
  assert.match(contacts, /href="tel:/);
  assert.match(contacts, /openClientConversation\('\$\{o\.id\}','whatsapp'\)/);
  assert.match(contacts, /href="mailto:/);
  assert.match(contacts, /openClientContactProfile\('\$\{jsQuote\(c\.id \|\| ''\)\}','\$\{o\.id\}'\)" data-project-client-card>👤 Карточка клиента<\/button>/);
});

test("a collapsed service is one line with price, «Изменить» and a visible 🗑", () => {
  assert.match(stages, /const edit = money && \(!CLOSED_PROJECT_STATUSES\.includes\(o\.status\) \|\| currentUser\(\)\?\.role === 'owner'\);/);
  assert.match(stages, /'✏️ Изменить' : 'Подробнее'/);
  assert.match(stages, /class="project-service-remove"[^`]*onclick="projectCardRemoveLine\('\$\{o\.id\}','\$\{jsQuote\(line\.key\)\}'\)">🗑<\/button>/);
  assert.match(stages, /\$\{selected \? `<div class="project-service-material">/, "material and facts only when the service is open");
  assert.match(cabinet, /function projectCardRemoveLine\(oid, key\) \{\s*projectEditorRemove\(oid, key\);/);
  assert.match(html, /\.project-service-row \{ grid-template-columns:minmax\(0,1fr\) auto auto; \}/);
});

test("in «Редактировать проект» a tap on the service opens that service in the working card", () => {
  assert.match(cabinet, /class="rpe-name rpe-open"[^>]*onclick="projectEditorOpenService\('\$\{oid\}','\$\{key\}'\)"/);
  assert.match(cabinet, /✏️ Изменить ›/);
  assert.match(cabinet, /📐 Окна и размеры/);
  assert.doesNotMatch(cabinet, />размеры в замере</);
  assert.match(cabinet, /function projectEditorOpenService\(oid, key\) \{[\s\S]*?state\.orderPhotoTourId = null;[\s\S]*?state\.projectCardSelection = \{[\s\S]*?\[oid\]: key \};[\s\S]*?scrollIntoView/);
  assert.match(html, /renderOrderCleanDetails\(o, c, u, cardContext\) \+ tour \+ advanced/);
  assert.match(stages, /data-service-row="\$\{academyEsc\(line\.key\)\}"/);
});
