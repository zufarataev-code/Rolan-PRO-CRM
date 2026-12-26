import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Owner, 2026-10-26: «замерщик вносит замеры через модуль замера, а менеджер —
// только базовые, чтобы можно было закрыть сделку … более детально на замере,
// и это не должно блокировать КП и назначение монтажа. Смарт: сначала электрик,
// потом монтаж.»
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const fn = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf('\n}\n', a) + 3); };


test('client sizes do not block production or scheduling: one explicit «по размерам клиента»', () => {
  assert.match(fn(html, 'ensureVerifiedMeasurementsForStatus'), /const issues = orderMeasurementBlockingIssues\(o\);\n  if \(!issues\.length\) return true;/);
  assert.match(fn(html, 'ensureVerifiedMeasurementsForStatus'), /return projectAcceptClientSizes\(o\.id, 'none'\)/);
  assert.match(fn(html, 'projectProductionReadiness'), /issues\.push\(\.\.\.orderMeasurementBlockingIssues\(o\)\);/);
  assert.match(fn(html, 'openProjectProductionWorkspace'), /orderMeasurementBlockingIssues\(o\)\.length \? renderOrderActionCard\(\{ icon: '✅', title: 'Продолжить по размерам клиента'/);
  assert.match(fn(stages, 'projectAcceptClientSizes'), /o\.clientSizesAcceptedAt = new Date\(\)\.toISOString\(\);/);
});

// Owner, 2026-12-20: «если менеджер уже внёс замеры по клиентским данным в КП, на стадии производства
// просит уточнения — это ответственность менеджера». A KP accepted on client sizes settles them.
test('an accepted KP on client sizes: production and installation no longer ask to confirm them', () => {
  const ctx: any = {
    measureAllWindows: (o: any) => o.windows,
    orderNeedsMeasurements: () => true,
    windowMeasurementIsVerified: (w: any) => !!w.ok,
    projectProposalAccepted: (o: any) => o.status === 'proposal_accepted',
  };
  vm.createContext(ctx);
  for (const name of ['orderMeasurementVerificationIssues', 'orderClientSizesSettled', 'orderMeasurementBlockingIssues']) vm.runInContext(fn(html, name), ctx);
  const win = { room: { name: 'Зал' }, win: { name: 'Окно 1' } };
  ctx.draft = { status: 'proposal_sent', windows: [win] };
  ctx.accepted = { status: 'proposal_accepted', windows: [win] };
  ctx.pressed = { status: 'proposal_sent', clientSizesAcceptedAt: '2026-12-20', windows: [win] };
  assert.equal(vm.runInContext('orderMeasurementBlockingIssues(draft).length', ctx), 1, 'before the KP is accepted the sizes are still preliminary');
  assert.equal(vm.runInContext('orderMeasurementBlockingIssues(accepted).length', ctx), 0, 'accepted KP: no ask');
  assert.equal(vm.runInContext('orderMeasurementBlockingIssues(pressed).length', ctx), 0);
  assert.equal(vm.runInContext('orderMeasurementVerificationIssues(accepted).length', ctx), 1, 'the window is still marked as a client size');
  // The measurer is not sent to re-measure, the checklist counts the step as done, the texts ask nothing.
  assert.match(fn(html, 'orderPrimaryNextAction'), /currentUser\(\)\?\.role === 'measurer' && orderMeasurementBlockingIssues\(o\)\.length\) return \{ icon: '📐', title: 'Внести точные размеры'/);
  assert.match(fn(stages, 'projectInstallGateSteps'), /const sizesOk = !orderMeasurementBlockingIssues\(o\)\.length;/);
  assert.match(fn(stages, 'projectInstallGateSteps'), /Размеры клиента приняты в КП/);
  assert.match(fn(html, 'openProjectProductionWorkspace'), /\$\{orderClientSizesSettledNoteHtml\(o\)\}/);
  assert.match(fn(html, 'orderClientSizesSettledNoteHtml'), /data-client-sizes-settled/);
  assert.doesNotMatch(html, /Перед назначением монтажа потребуется внести и подтвердить точные размеры|назначить монтаж можно только после подтверждения точных размеров/);
});

test('Smart: the electrician comes first in «Назначить монтаж»', () => {
  const rows = fn(stages, 'installWindowRows');
  assert.match(rows, /const rank = row => \(smart && row\.kind === 'electric' \? 0 : 1\);/);
  const ctx: any = {
    projectPlannedSchedules: () => [], projectServiceProgress: () => ({ status: 'planned' }), installPlanComplete: () => false,
    installWorkKindMeta: (k: string) => ({ label: k }), installWorkKind: (g: any) => g.kind,
    projectServiceGroups: () => [{ id: 'film', kind: 'film' }, { id: 'el', kind: 'electric' }, { id: 'sil', kind: 'silicone' }],
    measureAllWindows: () => [{ win: { measureScope: 'smart_film' } }],
  };
  vm.createContext(ctx);
  vm.runInContext(rows, ctx);
  const order = vm.runInContext('installWindowRows({}).map(r => r.group.id + r.index).join(",")', ctx);
  assert.equal(order, 'el0,film1,sil2');
});

test('renders never call serviceOfferingCanEdit (it alerts the manager)', () => {
  assert.doesNotMatch(fn(stages, 'managerSmartRoomFieldsHtml'), /serviceOfferingCanEdit\(\)/);
});

test('the warehouse receives several equal rolls at once', () => {
  assert.match(html, /<label for="ar-count">Количество рулонов \*<\/label>/);
  const confirm = fn(html, 'confirmAddRoll');
  assert.match(confirm, /const count = Math\.max\(1, Math\.min\(50, parseInt\(read\('ar-count'\), 10\) \|\| 1\)\);/);
  assert.match(confirm, /for \(let n = 0; n < count; n \+= 1\) \{/);
  assert.match(confirm, /rollCode = await reserveRollCode\(dateReceived\);/);
});

test('one measurement window: no separate quick window; the measurer picks the extra fields', () => {
  assert.doesNotMatch(stages, /function quickMeasureHtml\(|function measureEntryMode\(/);
  assert.doesNotMatch(fn(html, 'openManagerMeasureModal'), /quickRefresh|measureChooserHtml/);
  const bar = fn(stages, 'measureFieldsBarHtml');
  assert.match(bar, /✓ Размеры и количество/);
  for (const label of ['Направление плёнки', 'Стекло и доступ', 'Примечания и фото', 'Smart: зона и подключение']) assert.ok(fn(stages, 'measureFieldGroups').includes(label), label);
  assert.match(fn(stages, 'measureFieldPrefs'), /currentUser\(\)\?\.role === 'measurer' \? measureFieldGroups\(\)\.map/);
  assert.match(html, /\.mm-hide-tech \.manager-window-technical/);
  assert.match(html, /manager-measure-modal \$\{wide \? 'mm-full' : ''\} \$\{wide \? 'mm-client-sizes' : ''\} \$\{typeof measureHiddenClasses === 'function' && \(!wide \|\| clientSizes\) \? measureHiddenClasses\(\) : ''\}/);
});

test('import mode: old projects go to any stage without checks; only a project entered after the fact stays silent', () => {
  const cs = fn(html, 'changeStatus');
  assert.match(cs, /if \(importing\) opts = \{ \.\.\.opts, skipWorkflowGuard: true, skipPaymentGuard: true, skipScheduleGuard: true, importing: true \};/);
  // Owner, 2026-12-18: «задним числом» belongs to the completed-projects card, not to every project in the mode.
  assert.match(cs, /const backfill = typeof projectEnteredRetroactively === 'function' && projectEnteredRetroactively\(o\);/);
  assert.match(cs, /if \(importing && backfill\) opts = \{ \.\.\.opts, skipClientAuto: true \};/);
  assert.match(cs, /if \(!opts\.importing && \(entersInstallation \|\| closesInstallation\) && !ensureProjectServicesPlanned/);
  assert.match(cs, /if \(!opts\.importing && !ensureVerifiedMeasurementsForStatus/);
  assert.match(cs, /if \(!\(opts\.importing && skipStock\) && \(closesInstallation \|\| newStatus === 'installation_done'\)/, 'no stock deduction only for old projects or the explicit switch');
  assert.match(cs, /if \(!\(opts\.importing && backfill\) && /, 'a funnel project still notifies in the mode');
  assert.doesNotMatch(fn(html, 'notifyClientEventScheduled'), /crmImportMode\(\)\) return;/);
  assert.doesNotMatch(fn(html, 'autoNotifyClient'), /crmImportMode\(\)\) return;/);
  assert.match(fn(html, 'projectEstimateReadiness'), /crmImportMode\(\)\) return footage \? \[footage\] : \[\];/, 'the footage taboo holds in every mode');
  assert.match(fn(stages, 'setCrmImportMode'), /if \(currentUser\(\)\?\.role !== 'owner'\) return;/);
  assert.match(html, /key: 'import-mode', icon: '🗂', title: 'Режим внедрения'/);
});
