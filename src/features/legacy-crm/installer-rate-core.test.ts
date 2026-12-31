import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { actualGlassAreaSqft, resolveDirectoryMeasuredInstallerRate, splitInstallerCrewCents, measuredInstallerPayFactor } from '../../../private/legacy/installer-rate-core.js';
import { canonicalFilmCategory } from './service-solutions';
import { serviceLaborBudget, stagePayroll } from './production-stages';

const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const core = readFileSync('private/legacy/installer-rate-core.js', 'utf8');
const fn = (src:string, name:string) => { const start = src.indexOf(`function ${name}(`); assert.ok(start >= 0, name); return src.slice(start, src.indexOf('\n}\n', start) + 3); };
const film = { id:'f', category:'solar', brand:'Sample', model:'Reflective' };
const services = [
  { id:'a', name:'Magnetron', direction:'solar', unit:'sqft', installerRatePerSqft:2.5, filmIds:['f'] },
  { id:'b', name:'Silver', direction:'solar', unit:'sqft', installerRatePerSqft:2.5 },
  { id:'c', name:'Ceramic', direction:'solar', unit:'sqft', installerRatePerSqft:2.5 },
  { id:'d', name:'Силикон', direction:'solar', unit:'sqft', installerRatePerSqft:1 },
  { id:'e', name:'Removal', direction:'solar', unit:'sqft', installerRatePerSqft:2 },
];
const settings = { catalog:[film], serviceOfferings:services, installerRates:{ types:{'Sample Reflective':4.25}, serviceTypes:{SOLAR_FILM:4.25}, _defaults:{solar:4.25} }, complexityCoefs:{standard:1} };
const win = { id:'w', catalogId:'f', measureScope:'solar_film', width:3048, height:3048, qty:1, actualQty:1 };
const category = canonicalFilmCategory;
test('a legacy solar film without a service id uses the current directory not the stale $4.25 material rate', () => {
  assert.equal(resolveDirectoryMeasuredInstallerRate(services,'solar_film','f',category),2.5);
  assert.equal(resolveDirectoryMeasuredInstallerRate(services,'solar_film','unlinked',category),2.5);
  assert.equal(resolveDirectoryMeasuredInstallerRate([...services,{id:'x',direction:'solar',unit:'sqft',installerRatePerSqft:3}],'solar_film','unlinked',category),null);
  assert.equal(resolveDirectoryMeasuredInstallerRate([{direction:'solar',unit:'sqft',installerRatePerSqft:0}],'solar','',category),0);
});
test('explicit service or film association wins; ambiguous rates never choose an arbitrary offer', () => {
  const variants = [{direction:'protective',unit:'sqft',filmIds:['p1'],installerRatePerSqft:3},{direction:'protective',unit:'sqft',filmIds:['p2'],installerRatePerSqft:6}];
  assert.equal(resolveDirectoryMeasuredInstallerRate(variants,'protective','p2',category),6);
  assert.equal(resolveDirectoryMeasuredInstallerRate(variants,'protective','unknown',category),null);
  assert.equal(resolveDirectoryMeasuredInstallerRate(variants,'solar','p2',category),null);
});
test('measured standard job 425.11 sq ft, not 678 sq ft roll consumption, $1062.78 crew and $531.39 each', () => {
  const ctx:any = vm.createContext({ db:{settings}, canonicalCatalogCategory:category, windowCatalog:()=>film, windowActualAreaSqft:(w:any)=>w.sqft, getUser:(id:string)=>({id,role:'installer'}), projectLines:()=>[{name:'Solar',qty:425.11,unit:'sqft',windows:[{...win,sqft:425.11111045}],installerIds:['one','two']}], projectWindowsTypedPayGroups:()=>[], serviceOfferingInstallerRate:()=>0, filmRate:()=>4.25, installerServiceRateByCategory:()=>4.25, installerRateForQuickLine:()=>0, installerFrenchFactor:()=>1 });
  vm.runInContext(core + '\n' + ['windowServiceInstallerRate','windowInstallerPayout','installerRateForWindow'].map(n=>fn(html,n)).join('\n') + '\n' + ['payrollLineKind','installerStaffCrew','installerLineContractorOnly','installerLineCoefficient','installerLineRate','installerServiceShareLines','installerServiceShare'].map(n=>fn(stages,n)).join('\n'),ctx);
  const order = { complexity:'standard',installerIds:['one','two'],filmConsumptionSqft:678 };
  assert.equal(ctx.installerServiceShare(order,'one'),531.39);
  assert.equal(ctx.installerServiceShare(order,'two'),531.39);
  assert.equal(ctx.installerServiceShareLines(order,'one')[0].total,1062.78);
});
test('server stage budget uses actual quantity and the same directory rate; person rates cannot override crew rate',()=>{
  const order:any = {id:'o',serviceType:'solar_film',complexity:'standard',measurements:{rooms:[{windows:[{...win,qty:4,actualQty:2,panels:[{width:1524,height:3048},{width:1524,height:3048}]}]}]},extraServices:[],productionStages:[{id:'s',serviceId:'direction:solar_film',installerIds:['one','two'],laborSharePct:100}]};
  const users = ['one','two'].map(id=>({id,payConfig:{type:'per_sqft',ratePerSqft:99,ratesByCategory:{solar:99}}}));
  const payload = {settings,orders:[order],users};
  assert.equal(serviceLaborBudget(payload,order,'direction:solar_film'),500);
  assert.equal(serviceLaborBudget(payload,order,'direction:solar_film',users[0]),500);
  assert.deepEqual(stagePayroll(payload,order,order.productionStages[0]).map(x=>x.amount),[250,250]);
  order.measurements.rooms[0].windows[0].actualQty=0;
  assert.equal(serviceLaborBudget(payload,order,'direction:solar_film'),0);
  order.measurements.rooms[0].windows[0].panels=[];
  assert.equal(serviceLaborBudget(payload,order,'direction:solar_film'),0);
});

test('actual glass panes, count and corrected automatic geometry are independent of cut allowances', () => {
  const exact = (v:number) => Math.round(v * 100) / 100;
  assert.equal(exact(actualGlassAreaSqft({width:3048,height:3048,qty:4,actualQty:2,actualPanels:[{width:1524,height:1524}]})),50);
  assert.equal(actualGlassAreaSqft({width:3048,height:3048,qty:4,actualQty:0,actualPanels:[{width:1524,height:1524}]}),0);
  assert.equal(exact(actualGlassAreaSqft({width:3048,height:3048,actualWidth:1524,actualHeight:3048,panelsAuto:true,panels:[{width:1524,height:3048},{width:1524,height:3048}],qty:1})),50);
  assert.equal(exact(actualGlassAreaSqft({width:3048,height:3048,actualWidth:1524,actualHeight:3048,panelsAuto:false,panels:[{width:1524,height:3048},{width:1524,height:3048}],qty:1})),100,'manual measured panes stay unchanged');
});

test('owner and assigned installer receive identical rate basis without revealing the directory or another crew’s rates', async () => {
  const { createFieldWorkspace, mergeFieldWorkspace } = await import('./field-workspace');
  const { serviceSolutionsForViewer } = await import('./service-solutions');
  const { ROLE_CODES } = await import('@/lib/auth/constants');
  const order = {id:'o',serviceType:'solar_film',installerIds:['one','two'],measurements:{rooms:[{windows:[{...win},{id:'p',measureScope:'protective_film',catalogId:'p'}]}]},serviceSchedules:[{id:'direction:solar_film',installerIds:['one']},{id:'direction:protective_film',installerIds:['two']}]};
  const payload = {users:[{id:'one',role:'installer'},{id:'two',role:'installer'}],orders:[order],settings:{...settings,serviceOfferings:[...services,{id:'p',direction:'protective',unit:'sqft',installerRatePerSqft:6}]}};
  const raw = createFieldWorkspace(payload,[ROLE_CODES.INSTALLER],['one']);
  const visible = serviceSolutionsForViewer(raw,false,['one'],['one']);
  const windows = visible.orders[0].measurements.rooms[0].windows;
  assert.equal(windows[0].resolvedInstallerRatePerSqft,2.5);
  assert.equal(windows[1].resolvedInstallerRatePerSqft,undefined);
  assert.equal(visible.settings.serviceOfferings,undefined);
  assert.equal((payload.orders[0].measurements.rooms[0].windows[0] as any).resolvedInstallerRatePerSqft,undefined);
  windows[0].resolvedInstallerRatePerSqft=999;
  const merged:any=mergeFieldWorkspace(payload,visible,[ROLE_CODES.INSTALLER],['one']);
  assert.equal(merged.orders[0].measurements.rooms[0].windows[0].resolvedInstallerRatePerSqft,undefined,'field save cannot persist a forged projected rate');
  const surveyor = createFieldWorkspace({...payload,orders:[{...order,measurerId:'one'}]},[ROLE_CODES.CONSULTANT],['one']);
  assert.ok(!(surveyor.orders[0] as any)?.measurements.rooms[0].windows[0].resolvedInstallerRatePerSqft);
});

test('monthly pay and project economics allocate one precise crew amount; 3 shares sum to the cent', () => {
  assert.deepEqual(['a','b','c'].map(id=>splitInstallerCrewCents(10000,['c','a','b','a'],id)),[3334,3333,3333]);
  const line = {name:'Mixed measured glass',qty:150,unit:'sqft',windows:[{...win,sqft:100},{...win,sqft:50}],installerPay:400,installerIds:['one','two'],direction:'solar_film'};
  const ctx:any = vm.createContext({db:{settings},getUser:(id:string)=>({id,role:'installer'}),projectLines:()=>[line],projectWindowsTypedPayGroups:()=>[],installerFrenchFactor:()=>1,installerRateForWindow:()=>2.5});
  vm.runInContext(core+'\n'+['payrollLineKind','installerStaffCrew','installerLineContractorOnly','installerLineCoefficient','installerLineRate','installerServiceShareLines','installerServiceShare'].map(n=>fn(stages,n)).join('\n'),ctx);
  const project = {complexity:'tower',installerIds:['one','two']};
  assert.equal(ctx.installerServiceShare(project,'one'),200,'must not take first window rate times a hard-coded complexity');
  assert.equal(ctx.installerServiceShare(project,'two'),200);
  line.installerPay=0;
  assert.equal(ctx.installerServiceShare(project,'one'),0,'zero rate is real zero');
});
test('measured work uses configured complexity or the explicitly enabled French-window piece rule', () => {
  assert.equal(measuredInstallerPayFactor({complexityCoefs:{tower:1.4,alpine:2}},{complexity:'tower'},{}),1.4);
  assert.equal(measuredInstallerPayFactor({complexityCoefs:{tower:1.4,alpine:2}},{complexity:'alpine'},{}),2);
  assert.equal(measuredInstallerPayFactor({automations:{payrollPieceRate:true}},{complexity:'tower'},{winType:'single_hung'}),1);
  assert.equal(measuredInstallerPayFactor({automations:{payrollPieceRate:true}},{complexity:'tower'},{winType:'french_window'}),1.2);
});
