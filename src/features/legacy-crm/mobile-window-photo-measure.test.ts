import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
function fn(name: string) {
  const start=legacy.indexOf("function "+name+"(");
  assert.ok(start>=0,name);
  return legacy.slice(start,legacy.indexOf("\n}\n",start)+3);
}
const photoFns = ["managerWindowPhotos","managerWindowPhotoCount","managerWindowPhotosHtml","addWindowMeasurementPhoto"].map(fn).join("\n");
test("each photo belongs to its original room and window; camera and gallery independent", async () => {
  const window = {id:"w1",width:1234,height:900,glassType:"verified"};
  const order = {id:"p", measurements:{rooms:[{id:"r1", windows:[window,{id:"w2"}]},{id:"r2",windows:[{id:"w1"}]}]}, photos:[{id:"p0",roomId:"r2",windowId:"w1",name:"other.jpg"},{id:"p1",roomId:"r1",windowId:"w2",name:"other2.jpg"}]};
  const inputs:any[]=[];
  let saves=0;
  const ctx:any={ order, state:{currentUserId:"me"}, getOrder:()=>order, uid:()=>"new", academyEsc:(x:unknown)=>String(x), save:()=>{saves++}, refreshManagerMeasureModal:()=>{}, crmStorageReady:async()=>false, crmPhotoEntriesWithoutStorage:async(files:any[], make:any)=>files.map(f=>make(f,"data:image/jpeg;base64,AA")), document:{createElement:()=>{const x:any={attrs:{},click(){},remove(){},setAttribute(k:string,v:string){this.attrs[k]=v;}};inputs.push(x);return x;},querySelector:()=>null,getElementById:()=>null,body:{appendChild(){}}}};
  vm.createContext(ctx);vm.runInContext(photoFns,ctx);
  vm.runInContext("addWindowMeasurementPhoto('p','r1','w1',true)",ctx);
  assert.equal(inputs[0].accept,"image/*");assert.equal(inputs[0].attrs.capture,"environment");assert.equal(inputs[0].multiple,false);
  vm.runInContext("addWindowMeasurementPhoto('p','r1','w2')",ctx);
  assert.equal(inputs[1].multiple,true);assert.equal(inputs[1].attrs.capture,undefined);
  inputs[0].files=[{name:"w1.jpg"}];await inputs[0].onchange();
  assert.equal(saves,1);assert.equal(order.photos.at(-1)?.roomId,"r1");assert.equal(order.photos.at(-1)?.windowId,"w1");
  assert.equal(window.width,1234);assert.equal(window.glassType,"verified");
  assert.equal(vm.runInContext("managerWindowPhotoCount(order,'r1','w1')",ctx),1);
  assert.equal(vm.runInContext("managerWindowPhotoCount(order,'r1','w2')",ctx),1);
  const html=vm.runInContext("managerWindowPhotosHtml(order,{id:'r1'},{id:'w1'})",ctx);
  assert.match(html,/w1.jpg/);assert.doesNotMatch(html,/other.jpg|other2.jpg/);
});
test("navigator selection is isolated by project, room and service and falls back after deletion", ()=>{
  const ctx:any = {state:{}, windows:[{id:"a"},{id:"b"}], refreshManagerMeasureModal:()=>{},requestAnimationFrame:()=>{}};
  vm.createContext(ctx);
  vm.runInContext(["managerMobileWindowKey","managerMobileActiveWindow","managerMobileSelectWindow"].map(fn).join("\n"),ctx);
  assert.equal(vm.runInContext("managerMobileActiveWindow('p','room','solar',windows).id",ctx),"a");
  vm.runInContext("managerMobileSelectWindow('p','room','solar','b')",ctx);
  assert.equal(vm.runInContext("managerMobileActiveWindow('p','room','solar',windows).id",ctx),"b");
  assert.equal(vm.runInContext("managerMobileActiveWindow('p','room','smart',windows).id",ctx),"a");
  assert.equal(vm.runInContext("managerMobileActiveWindow('p','room','solar',windows.slice(0,1)).id",ctx),"a");
});
test("phone shows one card, desktop retains the list; physical values are not derived from a photo",()=>{
  assert.match(legacy,/\@media\(max-width:768px\)[\s\S]*?\.manager-measure-modal\[data-measure-face="survey"\] \.manager-window-card:not\(\.mm-window-active\) \{ display:none!important; \}/);
  assert.match(legacy,/managerMobileWindowNavHtml\(oid, r, activeScopeKey, serviceWindows, activeMobileWindow\)/);
  assert.match(legacy,/managerWindowPhotosHtml\(o, r, w\)/);
  assert.match(legacy,/Фото окна или маркировки стекла\. Размеры и состав стекла внесите вручную/);
  assert.doesNotMatch(fn("addWindowMeasurementPhoto"),/managerApplyWindowPhotoAI|managerUpdateWinDim|glassType\s*=/);
});

test("measurer confirms measurements without client wording; manager gets compact per-room rows",()=>{
  assert.match(legacy, /'✓ Замер подтверждён' : 'Подтвердить замер'/);
  assert.doesNotMatch(legacy, /От клиента · подтвердить точные/);
  assert.match(legacy,/compactManager = clientSizes/);
  assert.match(legacy,/managerCompactRowsHtml\(oid,o,r,roomScopeKey,serviceWindows\)/);
  const rows=fn("managerCompactRowsHtml");
  for(const word of ['+ Строка','Ширина','Высота','Плёнка','Фото','Тип']) assert.ok(rows.includes(word),word);
  assert.doesNotMatch(rows,/managerCaptureCompass|managerConfirmWindowMeasurement|measureVisitBarHtml/);
});

test("a delayed storage upload stays associated with its original window after moving to the next", async ()=>{
  const order:any={id:"p",measurements:{rooms:[{id:"r",windows:[{id:"a",width:120,height:220},{id:"b",width:123,height:456}]}]},photos:[]};
  let complete:any;
  let selected="a";
  const inputs:any[]=[];
  const ctx:any={order,state:{currentUserId:"me"},getOrder:()=>order,uid:()=>"photo",save:()=>{},refreshManagerMeasureModal:()=>{},crmStorageReady:async()=>true,
    crmAddMediaFiles:(files:any[],scope:string,make:any)=>new Promise(resolve=>{assert.equal(scope,"order-p");complete=()=>resolve(files.map(f=>make(f,{url:"/api/v1/files/view?key=sample",dataUrl:"data:image/jpeg;base64,AA"})))}),
    document:{createElement:()=>{const input:any={click(){},remove(){},setAttribute(){}};inputs.push(input);return input;},getElementById:()=>null,body:{appendChild(){}},querySelector:()=>null}};
  vm.createContext(ctx);vm.runInContext(photoFns,ctx);
  vm.runInContext("addWindowMeasurementPhoto('p','r','a',true)",ctx);
  inputs[0].files=[{name:"a.jpg"}];const pending=inputs[0].onchange();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(typeof complete,"function");
  selected="b"; // navigation while storage is still pending
  complete();await pending;
  assert.equal(selected,"b");assert.equal(order.photos.length,1);assert.equal(order.photos[0].windowId,"a");
  assert.equal(order.measurements.rooms[0].windows[1].width,123);
  assert.equal(vm.runInContext("managerWindowPhotoCount(order,'r','b')",ctx),0);
});
