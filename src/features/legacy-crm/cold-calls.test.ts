import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const html = readFileSync(
  join(process.cwd(), "private/legacy/rolanpro-crm-cloud.html"),
  "utf8",
);

test("cold outreach is a first-class manager workspace", () => {
  assert.match(html, /\['coldcalls', 'Холодные звонки', '📞'\]/);
  assert.match(html, /case 'coldcalls': return renderColdCallsView\(\)/);
  assert.match(html, /function renderColdCallsView\(\)/);
});

test("cold companies remain separate from real clients until conversion", () => {
  assert.match(html, /if \(!Array\.isArray\(db\.coldProspects\)\) db\.coldProspects = \[\]/);
  assert.match(html, /function coldConvertToB2B\(id, openOrderAfter = false\)/);
  assert.match(html, /accountType:'b2b', relationshipType:'one_time'/);
  assert.match(html, /source:'cold_call'/);
});

test("call outcomes create follow-up tasks and respect do-not-call", () => {
  assert.match(html, /if \(p\.doNotCall \|\| p\.status === 'do_not_call'\)/);
  assert.match(html, /p\.doNotCall = status === 'do_not_call'/);
  assert.match(html, /if \(\['callback','thinking'\]\.includes\(status\) && !nextRaw\)/);
  assert.match(html, /prospectId:p\.id[\s\S]*?title:`Перезвонить:/);
});

test("converted prospect links to order, proposal and invoice workflow", () => {
  assert.match(html, /Компания → звонок → интерес → B2B-клиент → объект и замер → КП → согласование → счёт/);
  assert.match(html, /state\.pendingColdProspectId = p\.id/);
  assert.match(html, /prospect\.orderId = o\.id/);
  assert.match(html, /openProfessionalKP\('\$\{order\.id\}'\)/);
});

test("cold calls have База, Звонки and Статистика tabs", () => {
  assert.match(html, /\[\['base','📋 База'\],\['calls','📞 Звонки'\],\['stats','📊 Статистика'\]\]/);
  assert.match(html, /function renderColdBaseTab\(\)/);
  assert.match(html, /function renderColdCallsLogTab\(\)/);
  assert.match(html, /function renderColdStatsTab\(\)/);
});

test("call tags are an editable owner list and required for real conversations", () => {
  assert.match(html, /db\.settings\.coldCallTags = \[/);
  assert.match(html, /\{ id:'hot', label:'Горячий', color:'red', active:true \}/);
  assert.match(html, /function openColdTagsModal\(draft = null\)/);
  assert.match(html, /if \(!coldIsOwner\(\)\) \{ alert\('Теги меняет только владелец'\)/);
  assert.match(html, /const COLD_TAG_REQUIRED_OUTCOMES = \['callback','thinking','interested','appointment','not_interested'\]/);
  assert.match(html, /if \(COLD_TAG_REQUIRED_OUTCOMES\.includes\(status\) && !tagId\)/);
  assert.match(html, /tagId:tag\?\.id\|\|null, tagLabel:tag\?\.label\|\|null/);
});

test("CSV import merges by phone and never overwrites call history", () => {
  assert.match(html, /function coldImportRows\(rows, assignedTo = ''\)/);
  assert.match(html, /if \(phone\.length >= 7\) return 'p:' \+ phone/);
  assert.match(html, /Заполняем только пустые поля: статус, звонки, теги и ответственного не трогаем/);
  assert.match(html, /const rows = parseCsv\(text\.replace\(\/\^\\uFEFF\/, ''\)\)/);
  // A phone or city filled into an existing company changes its key, so it is registered again.
  assert.match(html, /byKey\.set\(coldImportKey\(existing\), existing\);/);
});

test("visit and email prospects do not need a phone; top-5 goes first", () => {
  assert.match(html, /if \(!phone && contactMethod === 'phone'\)/);
  assert.match(html, /function coldLogVisit\(id, channel = 'visit'\)/);
  assert.match(html, /const aTop = a\.priority === 'top5' \? 0 : 1/);
});

test("stats split by manager and by day, manager sees only own calls", () => {
  assert.match(html, /renderColdStatsTable\('По менеджерам', userGroups, 'Менеджер'\)/);
  assert.match(html, /renderColdStatsTable\('По дням', dayGroups, 'День'\)/);
  assert.match(html, /me\.role === 'owner' \? rows : rows\.filter\(c => c\.by === me\.id\)/);
  assert.match(html, /function exportColdCallsCsv\(\)/);
});
