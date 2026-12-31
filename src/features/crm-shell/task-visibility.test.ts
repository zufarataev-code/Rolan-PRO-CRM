import assert from "node:assert/strict";
import test from "node:test";
import { planOfficeTask } from "./task-form";
import { taskAudience, taskVisibleTo, restrictTaskAudience, safeExplicitTaskLinks, preserveExplicitTasks } from "./task-visibility";
import { installerCalendarEvents } from "./calendar";
import { createFieldWorkspace, mergeFieldWorkspace } from "@/features/legacy-crm/field-workspace";
import { ROLE_CODES } from "@/lib/auth/constants";

const base = { users: [{id:"owner",role:"owner",name:"Owner"}, {id:"a",role:"installer"}, {id:"b",role:"manager"}, {id:"inactive",role:"installer",active:false}], orders:[{id:"project",clientId:"client",managerId:"owner",installerIds:[]}], clients:[{id:"client",name:"Private customer"}], settings:{} };
const task = {id:"task",title:"Buy tape",responsibleId:"owner",teamIds:["owner"],orderId:"project",clientId:"client",status:"open",source:"calendar"};
const owner = {id:"owner",role:"owner"};

test("owner can choose audience separately from responsible; defaults preserve old tasks", () => {
  const common = {title:"Buy tape",date:"2026-12-31",outsideProject:true};
  assert.equal(planOfficeTask(base,{...common,visibility:"selected",visibleToIds:["a"],responsibleId:"owner"},owner).ok,true);
  assert.equal(planOfficeTask(base,{...common,visibility:"owner",responsibleId:"a"},owner).ok,false);
  assert.equal(planOfficeTask(base,{...common,visibility:"selected",visibleToIds:["a"],responsibleId:"b"},owner).ok,false);
  assert.equal(planOfficeTask(base,{...common,visibility:"selected",visibleToIds:["inactive"]},owner).ok,false);
  assert.equal(planOfficeTask(base,{...common,visibility:"team"},{id:"b",role:"manager"}).ok,false);
  assert.equal(planOfficeTask(base,{...common},owner).ok,true);
  assert.equal(taskAudience(task),undefined);
});

test("explicit audience wins over team, assigned project and assignee; unknown scopes fail closed", () => {
  const privateTask = {...task, visibility:"owner",responsibleId:"a",teamIds:["a"]};
  assert.equal(taskVisibleTo(privateTask,true,[]),true);
  assert.equal(taskVisibleTo(privateTask,false,["a"]),false);
  assert.equal(taskVisibleTo({...task,visibility:"selected",visibleToIds:["a"]},false,["a"]),true);
  assert.equal(taskVisibleTo({...task,visibility:"selected",visibleToIds:["a"]},false,["b"]),false);
  assert.equal(taskVisibleTo({...task,visibility:"team"},false,["b"]),true);
  assert.equal(taskVisibleTo({...task,visibility:"team"},false,[]),false);
  assert.equal(taskVisibleTo({...task,visibility:"unknown"},false,["a"]),false);
});

test("selected employee can see task without receiving project or customer; an unrelated employee receives no private task", () => {
  const payload = {...base,tasks:[
    {...task,id:"private",visibility:"owner",orderId:"project",responsibleId:"a"},
    {...task,id:"selected",visibility:"selected",visibleToIds:["a"]},
    {...task,id:"team",visibility:"team"},
    {...task,id:"other",visibility:"selected",visibleToIds:["b"]},
  ]};
  const field = createFieldWorkspace(payload,[ROLE_CODES.INSTALLER],["a"]);
  const fieldTasks = field.tasks as Record<string,unknown>[];
  assert.deepEqual(fieldTasks.map(t=>t.id),["selected","team"]);
  assert.deepEqual(field.orders,[]);
  assert.deepEqual(field.clients,[]);
  assert.equal(fieldTasks[0].orderId,null);
  assert.equal(fieldTasks[0].clientId,null);
  assert.equal(fieldTasks[0].responsibleName,"Owner");
  assert.deepEqual((field.users as Record<string,unknown>[]).map(user=>user.id),["a"]);
  const manager = restrictTaskAudience(payload,["b"]);
  assert.deepEqual(manager.tasks.map(t=>t.id),["team","other"]);
  assert.equal(manager.tasks[0].orderId,null);
  assert.equal(manager.tasks[0].clientId,null);
  assert.equal(safeExplicitTaskLinks(task,new Set(),new Set()).orderId,"project");
});

test("manager cannot delete, reassign or expose explicit tasks with a whole-workspace save", () => {
  const current = {tasks:[{...task,id:"private",visibility:"owner"}, {...task,id:"selected",visibility:"selected",visibleToIds:["b"],responsibleId:"b"}]};
  const submitted = {tasks:[{...current.tasks[1],visibility:"team",responsibleId:"a",status:"done",doneAt:"now"}, {...task,id:"forged",visibility:"team"}]};
  preserveExplicitTasks(current,submitted,["b"]);
  assert.deepEqual(submitted.tasks.map(t=>t.id),["private","selected"]);
  assert.equal(submitted.tasks[1].visibility,"selected");
  assert.equal(submitted.tasks[1].responsibleId,"b");
  assert.equal(submitted.tasks[1].status,"done");
});

test("field save cannot forge audience or complete a task merely visible to it", () => {
  const payload = {...base,tasks:[{...task,visibility:"team"}]};
  const submitted = {...base,tasks:[{...task,visibility:"team",status:"done"}, {...task,id:"forged",visibility:"team",createdBy:"a",responsibleId:"a",teamIds:["a"]}]};
  const merged = mergeFieldWorkspace(payload,submitted,[ROLE_CODES.INSTALLER],["a"]);
  assert.deepEqual(merged.tasks,payload.tasks);
});

test("installer calendar keeps old visit filtering and includes only server-approved explicit shared task cards", () => {
  const events = [{kind:"install",id:"own"},{kind:"install",id:"other",mine:false},{kind:"task",id:"old"},{kind:"task",id:"shared",sharedTask:true}];
  assert.deepEqual(installerCalendarEvents(events).map(e=>e.id),["own","shared"]);
});
