import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareServiceSolutions, serviceSolutionsForViewer } from './service-solutions';
const current = { settings: {catalog:[{id:'film',category:'solar'}],serviceOfferings:[{id:'solution',name:'Solution',direction:'solar',pricePerSqft:12,installerRatePerSqft:3,filmIds:['film']}]}, users:[{id:'installer',role:'installer'}],orders:[{id:'order',serviceType:'solar_film',extraServices:[]}] };
test('manager sees customer prices and cannot change solution definitions through workspace API',()=>{
  const next = serviceSolutionsForViewer(current,false);
  assert.equal(next.settings.serviceOfferings[0].installerRatePerSqft,undefined);
  assert.equal(next.settings.serviceOfferings[0].pricePerSqft,12);
  assert.equal(prepareServiceSolutions(current,next,false),null);
  next.settings.serviceOfferings[0].pricePerSqft=1;
  // P0, 2026-12-06 (A): a manager's directory change is ignored (the stored one is kept), not a refused save.
  assert.equal(prepareServiceSolutions(current,next,false),null);
  assert.equal(next.settings.serviceOfferings[0].pricePerSqft,12);
  assert.equal(next.settings.serviceOfferings[0].installerRatePerSqft,current.settings.serviceOfferings[0].installerRatePerSqft);
});
test('server owns the saved pay basis; unknown materials and directions are rejected',()=>{
  const next:any=serviceSolutionsForViewer(current,false);
  next.orders[0].extraServices=[{id:'line',quickProjectLine:true,serviceType:'solar_film',offeringId:'solution',catalogId:'film',offeringInstallerRate:999}];
  assert.equal(prepareServiceSolutions(current,next,false),null);
  assert.equal(next.orders[0].extraServices[0].offeringInstallerRate,3);
  next.orders[0].extraServices[0].catalogId='other';
  assert.match(prepareServiceSolutions(current,next,false)!,/Плёнка/);
});
test('old saved rate survives later changes to the solution; assignments validate crew and date',()=>{
  const old:any=structuredClone(current); old.orders[0].status='proposal_accepted'; old.orders[0].extraServices=[{id:'line',serviceType:'solar_film',offeringId:'solution',catalogId:'film',offeringInstallerRate:2}];
  const next:any=serviceSolutionsForViewer(old,false);
  assert.equal(prepareServiceSolutions(old,next,false),null); assert.equal(next.orders[0].extraServices[0].offeringInstallerRate,2);
  next.orders[0].serviceSchedules=[{id:'line:line',installationAt:'invalid',installerIds:['installer']}];
  assert.ok(prepareServiceSolutions(old,next,false));
  next.orders[0].serviceSchedules[0].installationAt='2026-10-10T16:00:00Z';
  assert.equal(prepareServiceSolutions(old,next,false),null);
  next.orders[0].serviceSchedules[0].installerIds=['unknown']; assert.ok(prepareServiceSolutions(old,next,false));
});

test('project intake material must belong to the exact selected service',()=>{
  const next:any=serviceSolutionsForViewer(current,false);
  next.orders[0].offeringIds=['solution'];
  next.orders[0].offeringCatalogIds={solution:'film'};
  assert.equal(prepareServiceSolutions(current,next,false),null);
  next.orders[0].offeringCatalogIds={solution:'missing'};
  assert.match(prepareServiceSolutions(current,next,false)!,/Материал проекта/);
  next.orders[0].offeringCatalogIds={unknown:'film'};
  assert.match(prepareServiceSolutions(current,next,false)!,/Материал проекта/);
  next.orders[0].offeringIds=[];
  next.orders[0].offeringCatalogIds={solution:'film'};
  assert.match(prepareServiceSolutions(current,next,false)!,/Материал проекта/);
});

test('an unchanged legacy project-level Privacy film remains writable but cannot be replaced cross-direction',()=>{
  const legacy:any=structuredClone(current);
  legacy.settings.catalog.push({id:'privacy-film',category:'privacy'});
  legacy.orders[0].offeringIds=['solution'];
  legacy.orders[0].offeringCatalogIds={solution:'privacy-film'};
  const unchanged:any=serviceSolutionsForViewer(legacy,false);
  assert.equal(prepareServiceSolutions(legacy,unchanged,false),null);

  unchanged.settings.catalog.push({id:'other-privacy-film',category:'privacy'});
  unchanged.orders[0].offeringCatalogIds.solution='other-privacy-film';
  assert.match(prepareServiceSolutions(legacy,unchanged,false)!,/Материал проекта/);
});

// Owner, 2026-11-05: a film the owner linked to a service is selectable in a project
// whatever its catalog category; an unlinked film of another category still is not.
test('a directory film link of another category is usable on a project',()=>{
  const legacy:any=structuredClone(current);
  legacy.settings.catalog.push({id:'privacy-film',category:'privacy'});
  legacy.settings.serviceOfferings[0].filmIds=['privacy-film'];
  const submitted:any=serviceSolutionsForViewer(legacy,false);
  submitted.orders[0].offeringIds=['solution'];
  submitted.orders[0].offeringCatalogIds={solution:'privacy-film'};
  assert.equal(prepareServiceSolutions(legacy,submitted,false),null);
  const unlinked:any=structuredClone(current);
  unlinked.settings.catalog.push({id:'privacy-film',category:'privacy'});
  const attempt:any=serviceSolutionsForViewer(unlinked,false);
  attempt.orders[0].offeringIds=['solution'];
  attempt.orders[0].offeringCatalogIds={solution:'privacy-film'};
  assert.match(prepareServiceSolutions(unlinked,attempt,false)!,/Материал проекта/);
});

test('installer receives the saved rate only for their own assigned service',()=>{
  const payload:any=structuredClone(current);
  payload.orders[0].installerIds=['installer','other'];
  payload.orders[0].measurements={rooms:[{windows:[{id:'a',offeringId:'one',offeringInstallerRate:3},{id:'b',offeringId:'two',offeringInstallerRate:8}]}]};
  payload.orders[0].serviceSchedules=[{id:'offering:one',installerIds:['installer']},{id:'offering:two',installerIds:['other']}];
  const result=serviceSolutionsForViewer(payload,false,['installer']);
  const windows=result.orders[0].measurements.rooms[0].windows;
  assert.equal(windows[0].offeringInstallerRate,3);
  assert.equal(windows[1].offeringInstallerRate,undefined);
  assert.equal(result.settings.serviceOfferings[0].installerRatePerSqft,undefined);
  assert.equal(serviceSolutionsForViewer(payload,false).orders[0].measurements.rooms[0].windows[0].offeringInstallerRate,undefined);
});
