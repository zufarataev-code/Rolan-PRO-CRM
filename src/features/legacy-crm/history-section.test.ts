import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const fn = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf("\n}\n", a) + 3); };

// Owner, 2026-12-01: «а где наша карточка ввода выполненных проектов… что-то это не то».
test("the «Выполненные проекты» section shows the approved entry card, not the old long form", () => {
  assert.match(html, /case 'quickEntry': return renderQuickEntry\(\);/);
  const page = fn(stages, "renderQuickEntry");
  // Owner, 2026-12-23: «вести новый проект задним числом… на случай если забыли» — and one search over CRM and TintWiz.
  assert.match(page, /historyCreateProject\(\)">\+ Новый проект задним числом/);
  assert.match(page, /historySearchPanelHtml\(\)/);
  assert.match(page, /renderHistoryEntryCard\(open\)/);
  assert.match(page, /data-workspace="quick-project"/, "card edits refresh in place");
  assert.doesNotMatch(page, /Как вводим сумму клиенту|qe-form/);
});

test("a new project is a draft with an editable client, closed by the owner from the card", () => {
  const create = fn(stages, "historyCreateProject");
  assert.match(create, /quickEntryNewOrder\(/);
  assert.match(create, /s\.openId = o\.id/);
  const card = fn(stages, "renderHistoryEntryCard");
  assert.match(card, /historyClientFieldsHtml\(o, client\)/);
  const fields = fn(stages, "historyClientFieldsHtml");
  assert.match(fields, /historySetClient\('\$\{o\.id\}','firstName'/);
  assert.match(fields, /historySetClient\('\$\{o\.id\}','phone'/);
  assert.match(card, /data-hist-add onclick="historyAddProject\('\$\{o\.id\}'\)">✓ Добавить проект/);
  assert.doesNotMatch(card, /openQuickProjectEntry\('\$\{o\.id\}', true\)/);
  const close = fn(stages, "historyCloseDraft");
  assert.match(close, /projectQuickCompletionIssues\(o\)/);
  assert.match(close, /closeQuickProjectAsCompletedWith\(current,/);
  assert.match(close, /await cloudPersistConfirmed\(\)/, "the close waits for the server and puts the draft back if it is refused");
});

test("only an empty draft is deleted outright; anything with services goes through archive", () => {
  const del = fn(stages, "historyDeleteEmptyDraft");
  assert.match(del, /projectHistoricalEntryLines\(o\)\.length \|\| orderRevenue\(o\) > 0\) \{ quickEntryRemove\(oid\)/);
});

// Owner, 2026-12-02: «ты снова убрал возможность удалять проект».
test("the owner deletes any completed project from the list row and from the entry card", () => {
  const page = fn(stages, "renderQuickEntry");
  assert.match(page, /currentUser\(\)\?\.role === 'owner' \? `<button[^`]*historyDeleteProject\('\$\{o\.id\}'\)/);
  assert.doesNotMatch(page, /\$\{empty \? `<button/, "the button is no longer limited to empty drafts");
  const card = fn(stages, "renderHistoryEntryCard");
  assert.match(card, /historyDeleteProject\('\$\{o\.id\}'\)">🗑 Удалить проект/);
  const del = fn(stages, "historyDeleteProject");
  assert.match(del, /currentUser\(\)\?\.role !== 'owner'\) return/);
  assert.match(del, /historyDeleteEmptyDraft\(oid\); return;/);
  assert.match(del, /openArchiveProjectModal\(o\.id\)/, "nothing is erased: the project goes to the archive");
});

// Owner, 2026-12-02: «отключи воронку. Если готово, я жму — значит, всё получилось: и монтаж состоялся, и клиент оплатил».
test("«Готово» in the entry card means installed and paid in full, with no questions", () => {
  const card = fn(stages, "renderHistoryEntryCard");
  assert.match(card, /data-hist-finish onclick="historyFinish\('\$\{o\.id\}'\)">✓ Готово: смонтировано и оплачено/);
  assert.match(card, /onclick="historyDone\(\)">Закрыть/);
  const finish = fn(stages, "historyFinish");
  assert.match(finish, /closeQuickProjectAsCompletedWith\(o, \{ requestedPaid: orderRevenue\(o\),/);
  assert.doesNotMatch(finish, /confirm\(|alert\(|projectQuickCompletionIssues/, "nothing blocks or asks");
});

test("the owner takes any project out of the funnel with one button; it then opens as the entry card", () => {
  assert.match(html, /data-out-of-funnel onclick="historyTakeOutOfFunnel\('\$\{o\.id\}'\)"/);
  const out = fn(stages, "historyTakeOutOfFunnel");
  assert.match(out, /currentUser\(\)\?\.role !== 'owner'\) return/);
  assert.match(out, /o\.historyMode = true/);
  assert.match(fn(stages, "projectIsHistory"), /o\.historyMode === true/);
});
