import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { MEDIA_CHUNK_BYTES, matchesMediaType, parseMediaChunk, planMediaAppend, planMediaEdit, storeOriginal } from "./crm-project-media";
import { localMediaPath } from "@/lib/storage/local";
import { handleMcpBody } from "@/lib/mcp/server";

const sha = (buf: Buffer) => createHash("sha256").update(buf).digest("hex");
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aThkAAAAASUVORK5CYII=", "base64");
const owner = { actorUserId: "service", scope: null, source: "test", roles: ["AI_SERVICE"] };
const manager = { ...owner, roles: ["MANAGER"], scope: ["manager"] };
const payload = { users: [{ id: "owner", role: "owner" }], orders: [
  { id: "a", number: "R-A", paid: 100, measurements: { rooms: [{ id: "living", windows: [{ id: "w1" }] }] }, photos: [{ id: "old", name: "old.png" }], timeline: [{ key: "existing" }], notes: "do not change", status: "completed" },
  { id: "b", number: "R-B", paid: 200, measurements: { rooms: [{ id: "other", windows: [{ id: "w2" }] }] }, photos: [] },
], archivedOrders: [{ id: "archive", photos: [] }] };
const file = { name: "original.png", mime: "image/png", sha256: sha(png), size: png.length, key: "crm/order-a/2027-01/agent-" + sha(png) + "-original.png" };
const args = { project: "a", room_id: "living", window_id: "w1", category: "during" };

test("append original to canonical project and exact room without touching other project, money or dimensions", () => {
  const p = planMediaAppend(payload, args, owner, file);
  assert.ok(p.ok && p.changed);
  const next = p.payload.orders as any[];
  assert.equal(next[0].photos.length, 2);
  assert.equal(next[0].photos[0].id, "old");
  assert.equal(p.file.sha256, file.sha256);
  assert.equal(p.file.category, "during");
  assert.equal(p.file.roomId, "living");
  assert.equal(p.file.windowId, "w1");
  assert.equal(p.file.uploadedBy, "owner");
  assert.equal(p.file.dataUrl, p.file.url);
  assert.equal(next[0].paid, 100);
  assert.equal(next[0].status, "completed");
  assert.equal(next[0].notes, "do not change");
  assert.deepEqual(next[0].measurements, payload.orders[0].measurements);
  assert.deepEqual(next[1], payload.orders[1]);
  assert.equal(payload.orders[0].photos.length, 1);
  const dup = planMediaAppend(p.payload, args, owner, { ...file, name: "same-file-another-name.png" });
  assert.ok(dup.ok && !dup.changed);
  assert.equal(dup.count, 2);
});

test("wrong room or window, manager or archived-only project cannot attach", () => {
  for (const [a, actor] of [[{ ...args, room_id: "other" }, owner], [{ ...args, window_id: "w2" }, owner], [args, manager], [{ project: "archive" }, owner]] as const) {
    assert.equal(planMediaAppend(payload, a, actor, file).ok, false);
  }
});
test("parse exact chunk size and base64; reject active content or invalid type", () => {
  const valid = { file_name: "original.png", content_type: file.mime, size_bytes: png.length, sha256: file.sha256, chunk_index: 0, file_base64: png.toString("base64") };
  const parsed = parseMediaChunk(valid);
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.bytes, png);
  assert.equal(parseMediaChunk({ ...valid, size_bytes: png.length + 1 }).ok, false);
  assert.equal(parseMediaChunk({ ...valid, file_base64: "!!!" }).ok, false);
  assert.equal(parseMediaChunk({ ...valid, content_type: "image/svg+xml" }).ok, false);
  assert.equal(matchesMediaType(png, "image/png"), true);
  assert.equal(matchesMediaType(Buffer.from("<svg onload='alert(1)'>"), "image/png"), false);
  const large = Buffer.alloc(MEDIA_CHUNK_BYTES + 3, 42);
  assert.ok(parseMediaChunk({ ...valid, size_bytes: large.length, sha256: sha(large), chunk_index: 0, file_base64: large.subarray(0, MEDIA_CHUNK_BYTES).toString("base64") }).ok);
  assert.ok(parseMediaChunk({ ...valid, size_bytes: large.length, sha256: sha(large), chunk_index: 1, file_base64: large.subarray(MEDIA_CHUNK_BYTES).toString("base64") }).ok);
});

test("private local storage writes byte-identical original and verifies hash", async () => {
  const env = process.env.LOCAL_MEDIA_DIR;
  const key = process.env.SPACES_ACCESS_KEY;
  const secret = process.env.SPACES_SECRET_KEY;
  const dir = await mkdtemp(path.join(tmpdir(), "crm-agent-media-test-"));
  process.env.LOCAL_MEDIA_DIR = dir;
  delete process.env.SPACES_ACCESS_KEY; delete process.env.SPACES_SECRET_KEY;
  try {
    await storeOriginal(file.key, file.mime, png, file.sha256);
    assert.deepEqual(await readFile(localMediaPath(file.key)), png);
    assert.equal(await readFile(localMediaPath(file.key) + ".type", "utf8"), file.mime);
    await assert.rejects(storeOriginal(file.key, file.mime, png, "bad"), /verification failed/);
  } finally {
    if (env === undefined) delete process.env.LOCAL_MEDIA_DIR; else process.env.LOCAL_MEDIA_DIR = env;
    if (key !== undefined) process.env.SPACES_ACCESS_KEY = key;
    if (secret !== undefined) process.env.SPACES_SECRET_KEY = secret;
    await rm(dir, {recursive:true,force:true});
  }
});

test("MCP read-only key cannot upload; write tool payload fits existing 512 KiB limit", async () => {
  const calls: unknown[] = [];
  const ctx = { integration: "synthetic", allowWrites: false, run: async (p: unknown) => { calls.push(p); return {ok:true, action:"upload_crm_project_file",summary:"test"}; } };
  const raw = JSON.stringify({ jsonrpc:"2.0", id:1, method:"tools/call", params:{name:"upload_crm_project_file",arguments:{...args, file_name:file.name, content_type:file.mime, size_bytes:MEDIA_CHUNK_BYTES, sha256:file.sha256, chunk_index:0, file_base64:Buffer.alloc(MEDIA_CHUNK_BYTES).toString("base64")}}});
  assert.ok(Buffer.byteLength(raw) < 512*1024);
  const response = await handleMcpBody(raw,ctx) as any;
  assert.equal(response.error.code,-32602);
  assert.equal(calls.length,0);
  await handleMcpBody(raw,{...ctx,allowWrites:true});
  assert.equal(calls.length,1);
});

test("remove requires exact approved preview; original record can be restored without a duplicate", () => {
  const appended = planMediaAppend(payload, args, owner, file);
  assert.ok(appended.ok && appended.changed);
  const request = { project:"a", file_id:appended.file.id, operation:"remove" };
  const preview = planMediaEdit(appended.payload, {...request, mode:"preview"}, owner);
  assert.ok(preview.ok && !preview.changed);
  assert.equal(planMediaEdit(appended.payload, {...request, mode:"apply", confirm:true}, owner).ok, false);
  const removed = planMediaEdit(appended.payload, {...request, mode:"apply", confirm:true, review_token:preview.token}, owner);
  assert.ok(removed.ok && removed.changed);
  assert.equal(removed.count,1);
  assert.equal((removed.payload.orders as any[])[0].removedProjectFiles[0].key, file.key);
  assert.equal(planMediaAppend(removed.payload,args,owner,file).ok,false);
  const restore = {...request, operation:"restore"};
  const restoreReview = planMediaEdit(removed.payload,{...restore,mode:"preview"},owner);
  assert.ok(restoreReview.ok && !restoreReview.changed);
  const restored=planMediaEdit(removed.payload,{...restore,mode:"apply",confirm:true,review_token:restoreReview.token},owner);
  assert.ok(restored.ok && restored.changed);
  assert.equal(restored.count,2);
  assert.equal((restored.payload.orders as any[])[0].photos[1].key,file.key);
});

test("two real chunks persist original, re-read canonical card, retry CAS and do not duplicate", async()=>{
  const {uploadCrmProjectFile}=await import("./crm-project-media");
  const root=await mkdtemp(path.join(tmpdir(),"crm-agent-stage-test-"));
  try {
    const data=Buffer.concat([png, Buffer.alloc(MEDIA_CHUNK_BYTES,123)]);
    const sha256=sha(data);
    let workspace:any={payload:structuredClone(payload),revision:1};
    let saves=0;
    const storage=new Map<string,Buffer>();
    const deps={
      read:async()=>structuredClone(workspace),
      save:async(revision:number,next:any)=>{
        saves++;
        if(saves===1){workspace.payload.orders[0].notes="concurrent update";workspace.revision++;return false;}
        if(revision!==workspace.revision)return false;
        workspace={payload:structuredClone(next),revision:revision+1};return true;
      },
      store:async(key:string,_mime:string,bytes:Buffer,expected:string)=>{assert.equal(sha(bytes),expected);storage.set(key,Buffer.from(bytes));},
      verify:async(key:string,expected:string,size:number)=>{const b=storage.get(key);return !!b&&b.length===size&&sha(b)===expected;},
      stagingRoot:()=>root,
    };
    const req={...args,file_name:"original.png",content_type:"image/png",size_bytes:data.length,sha256};
    const call=(index:number)=>uploadCrmProjectFile({...req,chunk_index:index,file_base64:data.subarray(index*MEDIA_CHUNK_BYTES,(index+1)*MEDIA_CHUNK_BYTES).toString("base64")},owner,deps);
    const first=await call(0);assert.ok(first.ok&&!first.complete); assert.equal(workspace.payload.orders[0].photos.length,1);
    const final=await call(1);assert.ok(final.ok&&final.complete&&final.changed); assert.equal(saves,2);
    assert.equal(workspace.payload.orders[0].notes,"concurrent update"); assert.equal(workspace.payload.orders[0].photos.length,2);
    assert.deepEqual([...storage.values()][0],data);
    const dup=await call(0);assert.ok(dup.ok&&dup.complete&&!dup.changed);assert.equal(workspace.payload.orders[0].photos.length,2);
    storage.clear();
    assert.equal((await call(0)).ok,false);
  }finally{await rm(root,{recursive:true,force:true});}
});
