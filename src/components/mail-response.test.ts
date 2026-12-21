import { test } from "node:test";
import assert from "node:assert/strict";
import { elapsed, review, classify, reminders } from "./mail-response";
const mail = {sender_email:null, legacy_order_id:null,id:"a",thread_id:"t",direction:"inbound" as const,subject:"Quote",snippet:"",label_ids:["INBOX"],sent_at:"2026-03-06T16:00:00Z"};
const run = (...items: Parameters<typeof review>[0])=>review(items,new Map(),Date.parse("2026-03-06T18:00:00Z"),[15,30,60,120],[]);
test("weekend, DST shift and day off",()=>{
  const start=Date.parse("2026-03-07T01:50Z"), end=Date.parse("2026-03-09T15:10Z");
  assert.equal(elapsed(start,end,[]),20);
  assert.equal(elapsed(start,end,["2026-03-09"]),10);
});
test("read, follow-up and draft do not close or restart waiting",()=>{
  const second={...mail,id:"b",sent_at:"2026-03-06T17:50Z"};
  const reply={...second,id:"c",direction:"outbound" as const,label_ids:["SENT"]};
  assert.equal(run(second,mail,{...reply,label_ids:["DRAFT"]}).byId.get("b")?.level,4);
  assert.equal(run(reply,mail).queue.length,0);
  assert.deepEqual(run(reply,mail).replies,[110]);
});
test("labels and exclusions",()=>{
  assert.equal(classify(mail,new Map()),"Лид");
  assert.equal(classify(mail,new Map([["INBOX","Поставщик"]])),"Поставщик");
  assert.equal(run({...mail,label_ids:["SPAM","INBOX"]}).queue.length,0);
  assert.equal(run({...mail,sender_email:"no-reply@test.invalid"}).queue.length,0);
});
test("reminders respect hours, holidays, deduplication and escalation",()=>{
 const at=Date.parse("2026-03-06T18:00Z");
 const {queue}=run(mail);
 const first=reminders(queue,new Map(),at,[]);
 assert.equal(first.count,1);
 assert.equal(reminders(queue,first.next,at,[]).count,0);
 assert.equal(reminders(queue,new Map([["t",2]]),at,[]).highest,4);
 assert.equal(reminders(queue,new Map(),at,["2026-03-06"]).count,0);
 assert.equal(reminders(queue,new Map(),Date.parse("2026-03-07T02:00Z"),[]).count,0);
});
