import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareServiceSolutions } from './service-solutions';

// P0, 2026-12-06 (test run, item A): every PUT from a manager's first session was refused with
// «Только владелец может менять справочник услуг» — the browser sends the directory as its
// migrateSchema() normalised it. A manager's save now ignores the submitted directory and keeps
// the stored one; the projects are saved and validated against the stored directory.
type Row = Record<string, any>;
const offering = (): Row => ({ id: 'film', name: 'Защитная A1', direction: 'protective', unit: 'sqft', pricePerSqft: 14, minPricePerUnit: 10, maxPricePerUnit: 20, installerRatePerSqft: 3 });
function stored(): Row {
  return {
    settings: { catalog: [], serviceOfferings: [offering()], removalPricePerSqft: 3, complexityCoefs: { standard: 1 } },
    users: [{ id: 'm', role: 'manager' }],
    orders: [],
  };
}
function newProject(price = 14): Row {
  return { id: 'o1', number: 'R-261206-501', managerId: 'm', serviceType: 'protective_film', status: 'new', extraExpenses: [], extraServices: [],
    measurements: { rooms: [{ id: 'r', windows: [{ id: 'w', offeringId: 'film', pricePerSqft: price, width: 3048, height: 3048, qty: 1 }] }] } };
}
/** What a manager's browser sends: a redacted, normalised copy with defaults added. */
function managerSave(current: Row, project = newProject()): Row {
  const next = structuredClone(current);
  next.settings.serviceOfferings = [{ ...offering(), installerRatePerSqft: undefined, active: true, includes: [], sortOrder: 0, name: 'Защитная A1 ' }];
  delete next.settings.serviceOfferings[0].installerRatePerSqft;
  next.settings.serviceOfferings.push({ id: 'seeded', name: 'Default solar', direction: 'solar', unit: 'sqft', pricePerSqft: 1 });
  next.settings.removalPricePerSqft = 1;
  next.orders.push(project);
  return next;
}

test('A: a manager\'s save with a differently normalised directory succeeds; the stored directory stays', () => {
  const current = stored();
  const next = managerSave(current);
  assert.equal(prepareServiceSolutions(current, next, false, ['m']), null);
  assert.deepEqual(next.settings.serviceOfferings, current.settings.serviceOfferings, 'the stored directory wins');
  assert.equal(next.settings.serviceOfferings[0].installerRatePerSqft, 3, 'the owner\'s rate is kept');
  assert.equal(next.settings.removalPricePerSqft, 3, 'the stored removal price wins');
  assert.equal(next.orders.length, 1, 'the manager\'s new project is in the save');
  assert.equal(next.orders[0].measurements.rooms[0].windows[0].offeringInstallerRate, 3, 'the rate is stamped from the stored directory');
});

test('A: the manager\'s project lines are still checked against the stored directory', () => {
  const current = stored();
  // Above the owner's corridor of the stored service ($10–$20): refused as before.
  assert.match(prepareServiceSolutions(current, managerSave(current, newProject(25)), false, ['m'])!, /выше разрешённого максимума 20\.00/);
  // A service only the manager's browser knows is not in the stored directory.
  const unknown = newProject();
  unknown.measurements.rooms[0].windows[0].offeringId = 'seeded';
  unknown.serviceType = 'solar_film';
  assert.ok(prepareServiceSolutions(current, managerSave(current, unknown), false, ['m']), 'a service missing from the stored directory is not accepted');
});

test('A: with no stored directory a manager seeds nothing', () => {
  const current: Row = { settings: { catalog: [] }, users: [], orders: [] };
  const next = structuredClone(current);
  next.settings.serviceOfferings = [offering()];
  next.settings.removalPricePerSqft = 2;
  assert.equal(prepareServiceSolutions(current, next, false, ['m']), null);
  assert.equal('serviceOfferings' in next.settings, false);
  assert.equal('removalPricePerSqft' in next.settings, false);
});

test('A: the owner still changes the directory', () => {
  const current = stored();
  const next = structuredClone(current);
  next.settings.serviceOfferings[0].pricePerSqft = 15;
  next.settings.serviceOfferings.push({ id: 'new', name: 'Новая', direction: 'solar', unit: 'sqft', pricePerSqft: 9 });
  next.settings.removalPricePerSqft = 4;
  assert.equal(prepareServiceSolutions(current, next, true), null);
  assert.equal(next.settings.serviceOfferings.length, 2);
  assert.equal(next.settings.serviceOfferings[0].pricePerSqft, 15);
  assert.equal(next.settings.removalPricePerSqft, 4);
});

// P0 round 8 (Codex review 7, blocker 5): the service's film links were recomputed from the
// catalog the manager's browser sent — a catalog without the linked film cleared filmIds and
// defaultFilmId of the stored service.
test('round 8: a manager\'s catalog without the linked film does not clear the stored film links', () => {
  const current = stored();
  current.settings.catalog = [{ id: 'f1', name: 'Safety 4 mil', category: 'protective' }, { id: 'f2', name: 'Safety 8 mil', category: 'protective' }];
  current.settings.serviceOfferings[0].filmIds = ['f1', 'f2'];
  current.settings.serviceOfferings[0].defaultFilmId = 'f1';
  const project = newProject();
  project.measurements.rooms[0].windows[0].catalogId = 'f2';
  const next = managerSave(current, project);
  next.settings.catalog = [{ id: 'f2', name: 'Safety 8 mil', category: 'protective' }]; // f1 dropped by the manager's copy
  assert.equal(prepareServiceSolutions(current, next, false, ['m']), null, 'the save still succeeds');
  assert.deepEqual(next.settings.serviceOfferings[0].filmIds, ['f1', 'f2'], 'the stored links stay');
  assert.equal(next.settings.serviceOfferings[0].defaultFilmId, 'f1');
  assert.deepEqual(current.settings.serviceOfferings[0].filmIds, ['f1', 'f2'], 'the stored copy is not touched');
});

test('round 8: a manager\'s catalog cannot move a film into a service\'s direction to pass the project check', () => {
  const current = stored();
  current.settings.catalog = [{ id: 's1', name: 'Solar 20', category: 'solar' }];
  const project = newProject();
  project.measurements.rooms[0].windows[0].catalogId = 's1';
  const next = managerSave(current, project);
  next.settings.catalog = [{ id: 's1', name: 'Solar 20', category: 'protective' }]; // re-labelled in the manager's copy
  assert.ok(prepareServiceSolutions(current, next, false, ['m']), 'checked against the stored film record');
  // The owner's save validates against the catalog it sends, as before.
  const owner = structuredClone(next);
  owner.settings.serviceOfferings = structuredClone(current.settings.serviceOfferings);
  owner.settings.removalPricePerSqft = 3;
  // Round 9: the manager's re-labelled record was not saved; the owner re-labels it.
  assert.equal(next.settings.catalog[0].category, 'solar');
  owner.settings.catalog = [{ id: 's1', name: 'Solar 20', category: 'protective' }];
  assert.equal(prepareServiceSolutions(current, owner, true, []), null);
});

// Round 9 (Codex review 8, blocker 6): the stored film records are kept on a manager's save.
test('round 9: a manager\'s catalog cannot drop or edit a stored film; the owner\'s next save keeps the links', () => {
  const current = stored();
  current.settings.catalog = [{ id: 'f1', name: 'Safety 4 mil', category: 'protective', retailPerSqft: 9 }, { id: 'f2', name: 'Safety 8 mil', category: 'protective' }];
  current.settings.serviceOfferings[0].filmIds = ['f1', 'f2'];
  current.settings.serviceOfferings[0].defaultFilmId = 'f1';
  const next = managerSave(current);
  next.settings.catalog = [{ id: 'f2', name: 'Renamed', category: 'solar' }, { id: 'n1', name: 'New from receipt', category: 'protective' }];
  assert.equal(prepareServiceSolutions(current, next, false, ['m']), null);
  // Round 10: a film the manager's browser added is not stored either (the owner adds films).
  assert.deepEqual(next.settings.catalog.map((film: Row) => [film.id, film.name, film.category]), [
    ['f1', 'Safety 4 mil', 'protective'], ['f2', 'Safety 8 mil', 'protective'],
  ], 'stored films kept as stored');
  // The owner's next save, from the state the server stored: the links are still valid.
  const saved = structuredClone(next);
  const owner = structuredClone(saved);
  assert.equal(prepareServiceSolutions(saved, owner, true, []), null);
  assert.deepEqual(owner.settings.serviceOfferings[0].filmIds, ['f1', 'f2']);
  assert.equal(owner.settings.serviceOfferings[0].defaultFilmId, 'f1');
});

// Round 10 (Codex review 9, blocker 6): the owner alone adds films; the installers' rates are the
// owner's payroll settings.
test('round 10: a film added by a manager is not stored, and a project row with it is refused like any unknown film', () => {
  const current = stored();
  current.settings.catalog = [{ id: 'f1', name: 'Safety 4 mil', category: 'protective' }];
  // 1) The manager's catalog with a new film, no project uses it: the save goes on, the film is not stored.
  const next = managerSave(current);
  next.settings.catalog = [...structuredClone(current.settings.catalog), { id: 'n1', name: 'New film', category: 'protective' }];
  assert.equal(prepareServiceSolutions(current, next, false, ['m']), null);
  assert.deepEqual(next.settings.catalog.map((film: Row) => film.id), ['f1']);
  // 2) A project row with the new film: refused (the stored catalog does not know it).
  const project = newProject();
  project.measurements.rooms[0].windows[0].catalogId = 'n1';
  const withRow = managerSave(current, project);
  withRow.settings.catalog = [...structuredClone(current.settings.catalog), { id: 'n1', name: 'New film', category: 'protective' }];
  assert.ok(prepareServiceSolutions(current, withRow, false, ['m']), 'an unknown film');
  // A stored film passes as before.
  const known = newProject();
  known.measurements.rooms[0].windows[0].catalogId = 'f1';
  assert.equal(prepareServiceSolutions(current, managerSave(current, known), false, ['m']), null);
  // 3) The owner adds the film: stored, and the row passes.
  const owner = structuredClone(withRow);
  owner.settings.serviceOfferings = structuredClone(current.settings.serviceOfferings);
  owner.settings.removalPricePerSqft = 3;
  owner.settings.catalog = [...structuredClone(current.settings.catalog), { id: 'n1', name: 'New film', category: 'protective' }];
  assert.equal(prepareServiceSolutions(current, owner, true, []), null);
  assert.deepEqual(owner.settings.catalog.map((film: Row) => film.id), ['f1', 'n1']);
  // No catalog stored: a manager seeds none.
  const empty = stored(); delete empty.settings.catalog;
  const seeded = managerSave(empty); seeded.settings.catalog = [{ id: 'n1', name: 'New film', category: 'protective' }];
  assert.equal(prepareServiceSolutions(empty, seeded, false, ['m']), null);
  assert.equal('catalog' in seeded.settings, false);
});

test('round 10: a manager\'s change of settings.installerRates is restored from the stored copy; the owner\'s is saved', () => {
  const current = stored();
  current.settings.installerRates = { serviceTypes: { solar_film: 2.5 }, _defaults: { solar: 2.5 }, workTypes: { removal: 1 } };
  const next = managerSave(current);
  next.settings.installerRates = { serviceTypes: { solar_film: 9 }, _defaults: { solar: 9 }, workTypes: { removal: 5 } };
  assert.equal(prepareServiceSolutions(current, next, false, ['m']), null);
  assert.deepEqual(next.settings.installerRates, current.settings.installerRates);
  assert.notEqual(next.settings.installerRates, current.settings.installerRates, 'a copy, not the stored object');
  // None stored: a manager seeds none (the browser's migrateSchema defaults are not saved).
  const empty = stored();
  const seeded = managerSave(empty); seeded.settings.installerRates = { serviceTypes: { solar_film: 9 } };
  assert.equal(prepareServiceSolutions(empty, seeded, false, ['m']), null);
  assert.equal('installerRates' in seeded.settings, false);
  // The owner changes them as before.
  const owner = structuredClone(current);
  owner.settings.installerRates = { serviceTypes: { solar_film: 3 } };
  assert.equal(prepareServiceSolutions(current, owner, true, []), null);
  assert.deepEqual(owner.settings.installerRates, { serviceTypes: { solar_film: 3 } });
});
