import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFileSync } from "node:fs";
const html=readFileSync("private/legacy/rolanpro-crm-cloud.html","utf8");
const stages=readFileSync("private/legacy/production-stages.js","utf8");
const fn=(source:string, start:string, end:string)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));
test("file tab is available in working and historical cards and displays the same project gallery",()=>{
  assert.equal((stages.match(/\['files','Файлы',\(o.photos\|\|\[\]\).length\]/g)||[]).length,2);
  assert.match(stages,/\['documents','files','notes','calls','history'\]/);
  assert.match(html,/\$\{projectReferenceFilesHtml\(o,u\)\}/);
  const c=vm.createContext({academyEsc:(v:any)=>String(v??"").replace(/[&<>"]/g,"_"),jsQuote:(v:any)=>String(v),Object});
  vm.runInContext(fn(html,"function projectPhotoSource(","function workOrderPhotosHtml("),c);
  vm.runInContext(fn(stages,"function projectReferenceFilesHtml(","function projectReferenceDocs("),c);
  const project={id:"a",measurements:{rooms:[{id:"bd",name:"Bedroom"}]},photos:[
    {id:"p1",name:"original.jpg",category:"measurement",roomId:"bd",kind:"image",dataUrl:"/api/v1/files/view?key=x"},
    {id:"p2",name:"proof.pdf",category:"after",kind:"document",mime:"application/pdf",url:"/api/v1/files/view?key=y"},
    {id:"p3",name:"video.mp4",category:"during",kind:"video"},
  ],installerIds:["crew"]};
  const view=c.projectReferenceFilesHtml(project,{id:"owner",role:"owner"});
  for(const label of ["Добавить файлы","С замера · 1","До монтажа · 0","Во время монтажа · 1","После монтажа · 1","Bedroom","proof.pdf","PDF"]) assert.ok(view.includes(label),label);
  assert.ok(!c.projectReferenceFilesHtml(project,{id:"other",role:"installer"}).includes("Добавить файлы"));
  assert.ok(c.projectReferenceFilesHtml(project,{id:"crew",role:"installer"}).includes("Добавить файлы"));
});
test("upload uses the exact current canonical order after workspace refresh, preserves other files and selected room",async()=>{
  const old={id:"a",photos:[{id:"old"}]};
  let live:any=old;
  let input:any;
  let saves=0;
  const c=vm.createContext({state:{currentUserId:"owner",photoRoomId:"old-room"},document:{createElement:()=> (input={click(){}})},
    getOrder:(id:string)=>id==="a"?live:null,crmStorageReady:async()=>{live={id:"a",photos:[{id:"other"}]};return true},
    crmAddMediaFiles:async(files:any,_scope:string,create:any)=>files.map((f:any)=>create(f,{key:"file"})),
    uid:()=>"new",save:()=>saves++,render:()=>{},Date});
  vm.runInContext(fn(html,"function addOrderPhoto(","function setPhotoCategory("),c);
  c.addOrderPhoto("a","during","bd");
  input.files=[{name:"photo.jpg"}]; await input.onchange();
  assert.deepEqual(old.photos,[{id:"old"}]);
  assert.equal(live.photos.length,2);
  assert.equal(live.photos[0].id,"other"); assert.equal(live.photos[1].id,"new");
  assert.equal(live.photos[1].roomId,"bd"); assert.equal(live.photos[1].category,"during");
  assert.equal(saves,1);
});
