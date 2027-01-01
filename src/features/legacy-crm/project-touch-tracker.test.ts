import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const html=readFileSync('private/legacy/rolanpro-crm-cloud.html','utf8');
const source=html.slice(html.indexOf('function projectContactTemperature('),html.indexOf('async function loadProjectLeadTouchTracker('));
test('tracker only renders for allowed office roles and only requests the exact linked lead',()=>{
 let allowed=true;
 const c:any=vm.createContext({orderUserCanAccess:()=>allowed,orderCommunicationFeed:(_o:unknown,_c:unknown,_n:unknown,opts:any)=>{assert.equal(opts.strictProject,true);return [];},academyEsc:(s:unknown)=>String(s).replaceAll('<','&lt;'),jsQuote:(s:unknown)=>s,fmtDateTime:(s:unknown)=>s,callbackWhenText:(s:unknown)=>s});
 vm.runInContext(source,c);
 for(const role of ['installer','measurer','client'])assert.equal(c.projectTouchTrackerHtml({id:'x',canonicalLeadId:'a'},{},{role}),'');
 assert.match(c.projectTouchTrackerHtml({id:'x',canonicalLeadId:'exact'},{},{role:'manager'}),/data-project-lead-touches="exact"/);
 const orphan=c.projectTouchTrackerHtml({id:'x'},{},{role:'owner'});assert.match(orphan,/Нет прямой связи/);assert.doesNotMatch(orphan,/data-project-lead-touches/);
 allowed=false;assert.equal(c.projectTouchTrackerHtml({id:'x',canonicalLeadId:'a'},{},{role:'owner'}),'');
 assert.match(html,/fetch\('\/api\/v1\/leads\/' \+ encodeURIComponent\(id\) \+ '\/touches', \{ credentials: 'same-origin', cache: 'no-store' \}\)/);
});
test('strict project communications do not join unlinked client messages',()=>{
 const start=html.indexOf('function orderCommunicationFeed(');const end=html.indexOf('/** Engagement, not a sales forecast',start);
 const code=html.slice(start,end).replace(/\/\*\*[\s\S]*?\*\/\s*$/,'');
 const messages=[{id:'own',orderId:'x',clientId:'c',at:'2026-01-01',body:'exact',channel:'sms'},{id:'ambiguous',clientId:'c',at:'2026-01-01',body:'unlinked',channel:'sms'},{id:'other',orderId:'y',clientId:'c',at:'2026-01-01',body:'other job',channel:'sms'}];
 const c:any=vm.createContext({communicationMessages:()=>messages,twilioRemoteMessages:[],db:{calls:[],smsLog:[]},communicationStatusLabel:()=>'',CALL_OUTCOMES:{},T:()=>''});
 vm.runInContext(code,c);
 const res=c.orderCommunicationFeed({id:'x'},{id:'c'},50,{strictProject:true});
 assert.deepEqual(Array.from(res,(x:any)=>x.body),['exact']);
});

test('temperature is evidence based; missing history and failed sends stay unknown',()=>{
 const c:any=vm.createContext({}); vm.runInContext(source,c);
 const now=Date.parse('2026-12-30T12:00:00Z');
 assert.equal(c.projectContactTemperature([],now).level,'unknown');
 assert.equal(c.projectContactTemperature([{at:'2026-12-29',direction:'out',channel:'sms',status:'failed'}],now).level,'unknown');
 assert.equal(c.projectContactTemperature([{at:'2026-12-29',direction:'in',channel:'sms'}],now).level,'hot');
 assert.equal(c.projectContactTemperature([{at:'2026-12-20',direction:'in',channel:'email'}],now).level,'warm');
 const attempts=['2026-12-02','2026-12-03','2026-12-04'].map(at=>({at,direction:'out',channel:'sms',status:'delivered'}));
 assert.equal(c.projectContactTemperature(attempts,now).level,'cold');
});
