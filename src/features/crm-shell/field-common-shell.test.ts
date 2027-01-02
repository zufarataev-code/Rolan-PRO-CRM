import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fieldCabinet } from './field-cabinet';
import { FIELD_SECTIONS, fieldMayOpen, fieldFrame, fieldPathFor, fieldHashPaths } from './field-sections';
import { fieldEntryHtml } from '../legacy-crm/single-entry';
import { getRolesForPath } from '../../lib/auth/rbac';

test('the selected field card never grants a role that is not assigned',()=>{
  assert.equal(fieldCabinet(['INSTALLER'],'measurer'),'installer');
  assert.equal(fieldCabinet(['CONSULTANT'],'installer'),'measurer');
  assert.equal(fieldCabinet(['MANAGER'],'installer'),null);
  assert.equal(fieldCabinet(['INSTALLER','CONSULTANT'],'measurer'),'measurer');
  assert.equal(fieldCabinet(['INSTALLER','CONSULTANT'],'installer'),'installer');
});

test('one field section registry maps every page to exactly one existing frame; office routes remain closed',()=>{
  for(const role of ['installer','measurer'] as const){
    const sections=FIELD_SECTIONS[role];
    assert.equal(new Set(sections.map(s=>s.href)).size,sections.length);
    for(const section of sections){
      assert.equal(fieldMayOpen(role,section.href),true);
      if(section.hash){assert.equal(fieldFrame(role,section.href)?.src,`/legacy-crm${section.hash}`);assert.equal(fieldPathFor(role,section.hash),section.href);}
      else assert.equal(fieldFrame(role,section.href),null);
    }
    for(const path of ['/crm/money','/crm/team','/crm/analytics','/crm/clients','/crm/section/settings','/crm/section/inbox','/crm/section/newProject']) assert.equal(fieldMayOpen(role,path),false,path);
    assert.equal(fieldFrame(role,'/crm/projects/p1')?.src,'/legacy-crm#/order/p1/card');
    assert.equal(fieldFrame(role,'/crm/visits/v1')?.src,'/legacy-crm#/consultation/v1');
  }
  for(const api of ['/api/v1/crm-ui/overview','/api/v1/crm-ui/money','/api/v1/crm-ui/projects']){
    assert.ok(!(getRolesForPath(api)||[]).includes('INSTALLER'));
    assert.ok(!(getRolesForPath(api)||[]).includes('CONSULTANT'));
  }
});

test('legacy bookmarks redirect once to the canonical field page, but the actual embedded workflow stays in place',()=>{
  function go(hash:string,search='',embedded=false){
    const moved:string[]=[];
    const location={hash,search,replace:(next:string)=>moved.push(next)};
    const window:any={location};window.top=embedded?{}:window;window.self=window;
    const source=fieldEntryHtml(fieldHashPaths('installer')).replace(/<\/?script[^>]*>/g,'');
    vm.runInNewContext(source,{window,location,URLSearchParams,encodeURIComponent});
    return moved;
  }
  assert.deepEqual(go('#/payroll'),['/crm/section/payroll']);
  assert.deepEqual(go('#/section/payroll'),['/crm/section/payroll']);
  assert.deepEqual(go('#/calendar'),['/crm/calendar']);
  assert.deepEqual(go('#/order/p1/card','?returnTo=%2Fcrm%2Fcalendar%3Fmode%3Dweek'),['/crm/projects/p1?returnTo=%2Fcrm%2Fcalendar%3Fmode%3Dweek']);
  assert.deepEqual(go('#/order/p1/card','?returnTo=https://evil.test'),['/crm/projects/p1']);
  assert.deepEqual(go('#/order/p1/card','',true),[]);
});

test('the embedded cabinet reuses actual document, Gena, and profile views',()=>{
  const html=readFileSync('private/legacy/rolanpro-crm-cloud.html','utf8');
  const start=html.indexOf('function parseHash() {');
  const source=html.slice(start,html.indexOf('\n}\n',start)+3);
  function run(hash:string,role:string){const state:any={};const box:any={};const ctx:any={state,window:{__RP_FIELD_ROLE__:role},location:{hash},currentUser:()=>({role}),installerDayBox:()=>box,crmSectionOpenAllowed:()=>false,markAllRead:()=>{},decodeURIComponent,console};vm.createContext(ctx);vm.runInContext(source+'\nparseHash();',ctx);return {view:state.view,sub:box.sub};}
  assert.deepEqual(run('#/documents','installer'),{view:'installerMore',sub:'docs'});
  assert.deepEqual(run('#/gena','installer'),{view:'installerMore',sub:'gena'});
  assert.deepEqual(run('#/profile','installer'),{view:'installerProfile',sub:undefined});
  assert.deepEqual(run('#/payroll','measurer'),{view:'payroll',sub:undefined});
  assert.notEqual(run('#/documents','measurer').view,'installerMore');
});
