import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Owner, 2026-12-17 (phone, voice): «Новый проект» → направления сразу → плёнка → «Замер» →
// «кто идёт: либо менеджер вносит замер, либо назначить консультацию».
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const intake = readFileSync('src/features/crm-shell/quick-project-button.tsx', 'utf8');

function fn(name: string): string {
  const start = stages.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} exists`);
  let depth = 0;
  for (let i = stages.indexOf('{', start); i < stages.length; i += 1) {
    if (stages[i] === '{') depth += 1;
    if (stages[i] === '}') { depth -= 1; if (depth === 0) return stages.slice(start, i + 1); }
  }
  throw new Error(`no end for ${name}`);
}

test('after «Создать» the new project opens straight on «Какое направление?»', () => {
  assert.match(intake, /router\.push\(`\/crm\/projects\/\$\{encodeURIComponent\(body\.data\.id\)\}\/services`\)/);
  assert.doesNotMatch(intake, /router\.push\(`\/crm\/projects\/\$\{encodeURIComponent\(body\.data\.id\)\}`\)/);
  assert.match(fn('openProjectDirectionPicker'), /projectDirectionPickerChoose\('\$\{o\.id\}','\$\{jsQuote\(direction\.id\)\}'\)/);
});

function pickerContext(offerings: Array<{ id: string; films: number; sized: boolean; name?: string }>) {
  const calls: Array<[string, string, string]> = [];
  const ctx: any = vm.createContext({
    state: { _directionWindow: null },
    closeModal: () => undefined,
    getOrder: (id: string) => ({ id }),
    projectDirectionAddableOfferings: () => offerings,
    serviceCashierFilms: (o: { films: number }) => Array.from({ length: o.films }, (_, i) => ({ id: `f${i}` })),
    serviceOfferingNeedsSizes: (o: { sized: boolean }) => o.sized,
    openProjectDirectionWindow: (oid: string, key: string, step: string) => calls.push([oid, key, step]),
    primaryServiceInfo: () => ({ title: 'Солнцезащитная плёнка' }),
  });
  vm.runInContext(fn('projectDirectionNameKey') + fn('projectDirectionMainOffering') + fn('projectDirectionPickerChoose'), ctx);
  return { ctx, calls };
}

test('a direction with one film service opens on «какая плёнка?»', () => {
  const { ctx, calls } = pickerContext([{ id: 'tint', films: 3, sized: true }]);
  ctx.projectDirectionPickerChoose('o1', 'residential');
  assert.deepEqual(calls, [['o1', 'residential', 'services']]);
  assert.equal(ctx.state._directionWindow.pick, 'tint');
});

test('a direction with several services shows the list, nothing is preselected', () => {
  const { ctx, calls } = pickerContext([{ id: 'a', films: 2, sized: true }, { id: 'b', films: 2, sized: true }]);
  ctx.projectDirectionPickerChoose('o1', 'residential');
  assert.deepEqual(calls, [['o1', 'residential', 'services']]);
  assert.equal(ctx.state._directionWindow, null);
});

test('several services: the one named like the direction opens on films, no «услуга» step twice', () => {
  const { ctx, calls } = pickerContext([
    { id: 'solar', name: 'Солнцезащитная пленка', films: 6, sized: true },
    { id: 'magnetron', name: 'Magnetron', films: 4, sized: true },
    { id: 'silicone', name: 'Силикон', films: 0, sized: false },
  ]);
  ctx.projectDirectionPickerChoose('o1', 'solar_film');
  assert.deepEqual(calls, [['o1', 'solar_film', 'services']]);
  assert.equal(ctx.state._directionWindow.pick, 'solar');
});

function whoMeasures(status: string, filmOnMeasure = false) {
  const ctx: any = vm.createContext({ jsQuote: (v: string) => v, projectFilmDecidedOnMeasure: () => filmOnMeasure });
  vm.runInContext(fn('projectDirectionWhoMeasuresHtml'), ctx);
  return String(ctx.projectDirectionWhoMeasuresHtml({ id: 'o1', status }, 'residential'));
}

// Owner, 2026-12-18 (voice): a project made by hand books the measurement, never a consultation.
test('«Кто делает замер?» offers the manager\'s own sizes or the measurer\'s visit, never a consultation', () => {
  for (const status of ['new', 'consultation_scheduled', 'consultation_done']) {
    const html = whoMeasures(status);
    assert.match(html, /Кто делает замер\?/);
    assert.match(html, /Внесу размеры сам[\s\S]*projectDirectionWindowMeasure\('o1','residential'\)|projectDirectionWindowMeasure\('o1','residential'\)[\s\S]*Внесу размеры сам/);
    assert.match(html, /scheduleMeasurementPrompt\('o1'\)/);
    assert.match(html, /Назначить замер/);
    assert.doesNotMatch(html, /scheduleConsultationPrompt|консультац/i);
  }
});

// Owner, 2026-12-26: «если менеджер выбирает тип плёнки „определить на замере“, то „внести замеры“ не нужна кнопка».
test('when the film is decided at the measurement, only the measurer\'s visit is offered', () => {
  const html = whoMeasures('new', true);
  assert.doesNotMatch(html, /Внесу размеры сам|projectDirectionWindowMeasure/);
  assert.match(html, /scheduleMeasurementPrompt\('o1'\)/);
});

test('the measure step asks «кто делает замер» only while the direction has no windows', () => {
  const body = fn('projectDirectionWindowHtml');
  assert.match(body, /windows\.length \|\| !edit \? [^\n]*'\+ Внести окна этого направления'[^\n]*: projectDirectionWhoMeasuresHtml\(o, directionKey\)/);
});

// Owner, 2026-12-17 (voice): «плёнку выберем на замере — сразу назначить дату замера… и такая же кнопка,
// что клиент выберет на месте — тогда открывать окно внести замеры».
function filmLaterContext(added: boolean) {
  const calls: string[] = [];
  const order = { id: 'o1', offeringIds: [] as string[], filmPickedOnSite: false };
  const ctx: any = vm.createContext({
    state: { _directionWindow: { oid: 'o1' } },
    getOrder: () => order,
    projectDirectionAddService: (_oid: string, _key: string, offeringId: string, film: string) => { calls.push(`add:${offeringId}:${film}`); if (added) order.offeringIds.push(offeringId); },
    projectLines: () => [],
    projectPendingSizedServices: (o: { offeringIds: string[] }) => o.offeringIds.map((id) => ({ id })),
    projectCardEdit: (edit: () => void) => edit(),
    save: () => undefined,
    projectDirectionWindowMeasure: (oid: string, key: string) => calls.push(`sizes:${oid}:${key}`),
    scheduleMeasurementPrompt: (oid: string) => calls.push(`visit:${oid}`),
  });
  vm.runInContext(fn('projectDirectionAddFilmLater'), ctx);
  return { ctx, calls, order };
}

test('«Уточним на замере» adds the service without a film and offers the measurement date at once', () => {
  const { ctx, calls } = filmLaterContext(true);
  ctx.projectDirectionAddFilmLater('o1', 'residential', 'tint', 'visit');
  assert.deepEqual(calls, ['add:tint:', 'visit:o1']);
  assert.equal(ctx.state._directionWindow, null);
});

test('«Клиент выберет на месте» adds the service and opens the sizes window at once', () => {
  const { ctx, calls, order } = filmLaterContext(true);
  ctx.projectDirectionAddFilmLater('o1', 'residential', 'tint', 'onsite');
  assert.deepEqual(calls, ['add:tint:', 'sizes:o1:residential']);
  assert.equal(order.filmPickedOnSite, true, 'the sizes are typed now, so the window keeps opening');
});

test('nothing opens when the service was not added', () => {
  const { ctx, calls } = filmLaterContext(false);
  ctx.projectDirectionAddFilmLater('o1', 'residential', 'tint', 'visit');
  assert.deepEqual(calls, ['add:tint:']);
});

test('the film list offers both buttons next to the films', () => {
  const body = fn('projectDirectionAddHtml');
  assert.match(body, /projectDirectionAddFilmLater\('\$\{o\.id\}','\$\{jsQuote\(directionKey\)\}','\$\{jsQuote\(picked\.id\)\}','visit'\)"><b>Уточним на замере<\/b>/);
  assert.match(body, /projectDirectionAddFilmLater\('\$\{o\.id\}','\$\{jsQuote\(directionKey\)\}','\$\{jsQuote\(picked\.id\)\}','onsite'\)"><b>Клиент выберет на месте<\/b>/);
});
