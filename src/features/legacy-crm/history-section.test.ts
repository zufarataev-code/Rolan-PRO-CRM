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
  assert.match(page, /historyCreateProject\(\)">\+ Новый выполненный проект/);
  assert.match(page, /renderHistoryEntryCard\(open\)/);
  assert.match(page, /data-workspace="quick-project"/, "card edits refresh in place");
  assert.doesNotMatch(page, /Как вводим сумму клиенту|qe-form/);
});

test("a new project is a draft with an editable client, closed by the owner from the card", () => {
  const create = fn(stages, "historyCreateProject");
  assert.match(create, /quickEntryNewOrder\(/);
  assert.match(create, /s\.openId = o\.id/);
  const card = fn(stages, "renderHistoryEntryCard");
  assert.match(card, /historySetClient\('\$\{o\.id\}','name'/);
  assert.match(card, /historyCloseDraft\('\$\{o\.id\}'\)">✓ Сохранить как выполненный/);
  assert.doesNotMatch(card, /openQuickProjectEntry\('\$\{o\.id\}', true\)/);
  const close = fn(stages, "historyCloseDraft");
  assert.match(close, /projectQuickCompletionIssues\(o\)/);
  assert.match(close, /closeQuickProjectAsCompletedWith\(o,/);
});

test("only an empty draft is deleted outright; anything with services goes through archive", () => {
  const del = fn(stages, "historyDeleteEmptyDraft");
  assert.match(del, /projectHistoricalEntryLines\(o\)\.length \|\| orderRevenue\(o\) > 0\) \{ quickEntryRemove\(oid\)/);
});
