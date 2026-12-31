import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { composeEngineSource, runCrmEngine } from '../crm-shell/engine';

const source=composeEngineSource();
const owner={legacyUserIds:['u_o1'],role:'owner' as const,timeZone:'America/Los_Angeles'};
const seed:any=runCrmEngine(null,owner,{model:'overview'},new vm.Script(source+'\ncrmShellRun=function(){seedDemo();migrateSchema();return JSON.stringify(db)};'));
function fixture(extra:any={}) {
  const data=structuredClone(seed);
  data.settings.catalog=[{id:'film_a',category:'solar',brand:'Sample',model:'A',costPerSqft:1,wastePct:0},{id:'film_b',category:'solar',brand:'Sample',model:'B',costPerSqft:2,wastePct:0}];
  data.settings.serviceOfferings=[{id:'fixture-solar',direction:'solar',name:'Solar film',unit:'sqft',installerRatePerSqft:2.5,pricePerSqft:10}];
  data.inventory=[];
  data.orders=[{id:'audit',number:'TEST ONLY',clientId:data.clients[0].id,status:'completed',quickEntry:true,historyMode:true,quickProjectImportedCompleted:true,serviceType:'solar_film',complexity:'standard',measurements:{rooms:[{id:'r',windows:[{id:'a',measureScope:'solar_film',catalogId:'film_a',filmType:'Sample A',width:1219.2,height:2438.4,qty:1,actualQty:1,pricePerSqft:10},{id:'b',measureScope:'solar_film',catalogId:'film_b',filmType:'Sample B',width:1219.2,height:2438.4,qty:1,actualQty:1,pricePerSqft:10}]}]},extraServices:[],extraExpenses:[],installerIds:[],payments:[],timeline:[],installationDoneAt:'2026-12-21T23:00:00Z',actSignedAt:'2026-12-21T23:00:00Z',...extra}];
  return data;
}
const read=new vm.Script(source+`
crmShellRun=function(input){const {payload,viewer}=JSON.parse(input);db=payload;migrateSchema();state.currentUserId=viewer.legacyUserIds[0];state.lang='ru';const o=db.orders[0],hist=historyEconomics(o);return JSON.stringify({area:orderActualAreaSqft(o),historyRows:historyRows(o).map(r=>({catalogId:r.catalogId,mixedFilm:r.mixedFilm,qty:r.qty})),usage:Object.fromEntries(Object.entries(filmPlanUsageByCatalog(o)).map(([id,x])=>[id,x.consumedSqft])),canonical:orderFilmCost(o),history:hist.film,pss:orderPSS(o).film,basis:hist.filmBasis,notice:historyEconomicsHtml(o,true).includes('data-film-cost-review'),gaps:hist.filmGaps});}
`);
const calc=(data:any):any=>runCrmEngine(data,owner,{model:'overview'},read);
const cents=(n:number)=>Math.round(n*100)/100;
test('mixed film in one service: 64 sqft actual glass, 89.97 sqft rolls, $134.96 across history and canonical project cost',()=>{
  const data=fixture();const before=JSON.stringify(data);const r=calc(data);
  assert.equal(cents(r.area),64);assert.equal(r.historyRows[0].mixedFilm,true);
  assert.equal(cents(r.usage.film_a+r.usage.film_b),89.97);
  assert.equal(cents(r.canonical),134.96);
  assert.equal(r.history,r.canonical);assert.equal(r.pss,r.canonical);
  assert.equal(JSON.stringify(data),before,'read calculation never writes source records or inventory');
});
test('versioned frozen quick-only snapshot of zero cannot erase measured film consumption',()=>{
  const r=calc(fixture({_historicalMaterialCost:0,_historicalSmartFilmExcluded:true}));
  assert.equal(r.basis,'separate');assert.equal(cents(r.canonical),134.96);assert.equal(r.history,r.pss);assert.equal(r.notice,false);
});
test('distinct quick expense snapshot stays frozen, measured film cost is added once; ambiguous repeated scope is flagged',()=>{
  const other={id:'q',quickProjectLine:true,unit:'sqft',qty:10,catalogId:'film_a',serviceType:'privacy_film',price:100};
  const distinct=calc(fixture({_historicalMaterialCost:50,_historicalSmartFilmExcluded:true,extraServices:[other]}));
  assert.equal(distinct.basis,'separate');assert.equal(cents(distinct.history),184.96);
  const overlap=calc(fixture({_historicalMaterialCost:50,_historicalSmartFilmExcluded:true,extraServices:[{...other,serviceType:'solar_film'}]}));
  assert.equal(overlap.basis,'overlap');assert.equal(overlap.history,50,'ambiguous scope is not added a second time');
  assert.equal(overlap.notice,true);assert.equal(overlap.history,overlap.pss);
});
test('actual warehouse write-off remains the cost; current film price cannot rewrite it',()=>{
  const r=calc(fixture({_inventoryDeducted:true,_inventoryMaterialCost:88}));
  assert.equal(r.canonical,88);assert.equal(r.history,88);assert.equal(r.pss,88);
});

test('catalog planning price remains in unified economics but an ordinary completed project without a priced roll still holds commission',()=>{
  const data=fixture({quickEntry:false,quickProjectImportedCompleted:false});
  const inspect=new vm.Script(source+`
  crmShellRun=function(input){const {payload,viewer}=JSON.parse(input);db=payload;migrateSchema();state.currentUserId=viewer.legacyUserIds[0];state.lang='ru';const o=db.orders[0];const h=historyEconomics(o);return JSON.stringify({cost:h.film,expected:orderFilmCost(o),missing:projectMissingCosts(o),gaps:h.filmGaps,planningGaps:orderFilmPriceGaps(o)});};`);
  const r:any=runCrmEngine(data,owner,{model:'overview'},inspect);
  assert.equal(cents(r.cost),134.96);assert.equal(r.cost,r.expected);assert.equal(r.gaps.length,2);assert.equal(r.planningGaps.length,0);
  assert.ok(r.missing.includes('плёнка'),'catalog estimate is not a receipt; hold the missing-cost review');
});
