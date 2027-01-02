import { projectCreationCheck } from "./quick-project-save";
import assert from "node:assert/strict";
import test from "node:test";
import { currentWork } from "./current-work";
import { calendarEventColor, calendarTitle, TENTATIVE_COLOR, isTentative } from "./calendar";
import { planOfficeTask } from "./task-form";
import type { CrmProjectsBoard, CrmCalendarEvent } from "./types";

test("tentative project task needs a date, permits no clock and never creates a booking", () => {
  const actor = {id:"owner",role:"owner"};
  const orders = [{id:"p",clientId:"c"}];
  const payload = { users:[actor], orders };
  const input = { title:"Электрика", projectId:"p", tentative:true };
  assert.equal(planOfficeTask(payload,input,actor).ok,false);
  const result = planOfficeTask(payload,{ ...input, date:"2027-01-04" },actor);
  assert.ok(result.ok);
  assert.equal(result.task.tentative,true);
  assert.deepEqual(orders,[{id:"p",clientId:"c"}]);
  const event = {...result.task, kind:"task"};
  assert.equal(calendarEventColor(event),TENTATIVE_COLOR);
  assert.equal(calendarTitle(event),"Предварительно · Электрика");
  assert.equal(calendarEventColor({kind:"install", tentative:true, markerWorkColor:"#444444"}),TENTATIVE_COLOR);
  assert.equal(calendarTitle({kind:"measure",title:"Замер"}),"Замер");
  const saved = {kind:"task",title:"Предварительно · Электрика"};
  assert.ok(isTentative(saved));
  assert.equal(calendarTitle(saved), saved.title);
  assert.ok(!isTentative({...saved,tentative:false}));
});

test("operational list separates pending, past appointments, completed work and duplicate receipts", () => {
  const board = {columns:[{cards:[
    {id:"a",paid:70, tagIds:["await_glass"]}, {id:"b",paid:40,workDone:true},
    {id:"c",paid:50,externalReview:true}, {id:"d",paid:200},
    {id:"e",measured:true,stageCode:"measurement_scheduled",measurementAt:"2027-01-02T04:30:00.000Z"},
  ]}]} as unknown as CrmProjectsBoard;
  const events = [
    {id:"1",kind:"task",tentative:true,projectId:"a",title:"Электрика"},
    {id:"2",kind:"task",projectId:"c"}, {id:"3",kind:"install",projectId:"d"},
    {id:"3",kind:"install",projectId:"d"}, {id:"4",kind:"measure",day:"2026-11-01"},
  ].map(e=>({ day:"2027-01-04",...e })) as CrmCalendarEvent[];
  const work = currentWork(board,{today:"2027-01-02", to:"2027-01-16",events},[{id:"c",number:"R",client:"C",reason:"Сверить платежи"}]);
  assert.deepEqual(work.visits.map(v=>v.id),["a","d"]);
  assert.deepEqual(work.waiting.map(v=>v.id),["a"]);
  assert.deepEqual(work.review.map(v=>v.id),["c","e"]);
  assert.match(work.review[0].reason,/платежи.*КП/);
  assert.match(work.review[1].reason,/факт замера/);
  assert.equal(work.review[1].day,"2027-01-01");
});

test("retries reuse a form and site warnings respect access, apartments and closed work", () => {
  const row = {id:"existing",managerId:"m",clientId:"c",address:"1 Oak St.",addressUnit:"A",creationFormId:"old"};
  const next = {...row,address:"1 oak st"};
  assert.equal(projectCreationCheck([row],next,"old",false).replay,row);
  assert.equal(projectCreationCheck([row],next,"new",false).other,row);
  assert.equal(projectCreationCheck([row],{...next,managerId:"n"},"new",false).other,undefined);
  assert.equal(projectCreationCheck([row],{...next,managerId:"n"},"new",true).other,row);
  assert.deepEqual(projectCreationCheck([row],{...next,addressUnit:"B"},"new",true),{});
  assert.deepEqual(projectCreationCheck([{...row,status:"completed"}],next,"new",true),{});
});
