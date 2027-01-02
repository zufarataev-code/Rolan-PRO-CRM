import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { localMediaDir, localMediaPath } from "@/lib/storage/local";
import { buildStorageKey, getSpacesConfig, presignUrl } from "@/lib/storage/spaces";
import { readWorkspace } from "./legacy-workspace";
import { buildOperationsRequestFingerprint as fingerprint } from "./idempotency";
import { plainText } from "./crm-tasks";

type Row = Record<string, unknown>;
type Actor = { actorUserId: string; scope: readonly string[] | null; source: string; roles: string[] };
type Failure = { ok: false; code: string; message: string };
const fail = (code: string, message: string): Failure => ({ ok: false, code, message });
const rows = (v: unknown): Row[] => Array.isArray(v) ? v.filter((x): x is Row => !!x && typeof x === "object" && !Array.isArray(x)) : [];
const text = (v: unknown) => typeof v === "string" ? v.trim() : "";
const record = (v: unknown): Row => v && typeof v === "object" && !Array.isArray(v) ? v as Row : {};
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
export const MEDIA_CHUNK_BYTES = 256 * 1024;
export const MEDIA_MAX_BYTES = 20 * 1024 * 1024;
const categories = ["measurement", "before", "during", "after"];
const mimeTypes = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif", "video/mp4", "video/quicktime", "application/pdf"];
const isOwner = (actor: Actor) => actor.scope === null && (actor.roles.includes("OWNER") || actor.roles.includes("AI_SERVICE"));
const ownerId = (payload: Row, actor: Actor) => text(rows(payload.users).find(u => u.role === "owner")?.id) || actor.actorUserId;
const fileName = (name: unknown) => plainText(text(name)).replace(/[\\/\x00-\x1f\x7f]/g, "_").slice(0, 180);

function findProject(payload: Row, args: Row, actor: Actor, readOnly = false) {
  if (!isOwner(actor)) return fail("forbidden", "Use the owner's CRM agent.");
  const key = text(args.project);
  const orders = rows(payload.orders);
  const candidates = (readOnly ? [...orders, ...rows(payload.archivedOrders)] : orders)
    .filter(o => text(o.id) === key || text(o.number).toLowerCase() === key.toLowerCase());
  if (!key || candidates.length !== 1) return fail("not_found", "Give one exact existing CRM project ID or number.");
  return { ok: true as const, order: candidates[0], orders };
}
function location(order: Row, args: Row) {
  const roomId = text(args.room_id);
  const windowId = text(args.window_id);
  const category = text(args.category) || "measurement";
  if (!categories.includes(category)) return fail("invalid_category", "Choose measurement, before, during or after.");
  const rooms = rows(record(order.measurements).rooms);
  const room = rooms.find(r => text(r.id) === roomId);
  if (roomId && !room) return fail("not_found", "Room is not in this project.");
  if (windowId && (!room || !rows(room.windows).some(w => text(w.id) === windowId))) return fail("not_found", "Window is not in that project room.");
  return { ok: true as const, roomId, windowId, category };
}

export function parseMediaChunk(args: Row) {
  const name = fileName(args.file_name);
  const mime = text(args.content_type).toLowerCase();
  const sha256 = text(args.sha256).toLowerCase();
  const size = args.size_bytes;
  const index = args.chunk_index;
  const base64 = typeof args.file_base64 === "string" ? args.file_base64 : "";
  if (!name || !mimeTypes.includes(mime) || !/^[0-9a-f]{64}$/.test(sha256) ||
      typeof size !== "number" || !Number.isSafeInteger(size) || size < 1 || size > MEDIA_MAX_BYTES ||
      typeof index !== "number" || !Number.isSafeInteger(index) || index < 0 || index >= Math.ceil(size / MEDIA_CHUNK_BYTES) ||
      !base64 || base64.length > Math.ceil(MEDIA_CHUNK_BYTES / 3) * 4 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64))
    return fail("invalid_file", "Use the original bytes as base64, exact size and SHA-256; split into 256 KiB chunks.");
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length !== Math.min(MEDIA_CHUNK_BYTES, size - index * MEDIA_CHUNK_BYTES))
    return fail("invalid_chunk", "Chunk length does not match the declared original file size.");
  return { ok: true as const, name, mime, sha256, size, index, bytes, count: Math.ceil(size / MEDIA_CHUNK_BYTES) };
}

export function matchesMediaType(bytes: Buffer, mime: string) {
  const starts = (prefix: number[]) => bytes.subarray(0, prefix.length).equals(Buffer.from(prefix));
  const ascii = (start: number, end: number) => bytes.subarray(start, end).toString("ascii");
  if (mime === "image/jpeg") return starts([255, 216, 255]);
  if (mime === "image/png") return starts([137, 80, 78, 71, 13, 10, 26, 10]);
  if (mime === "image/gif") return ["GIF87a", "GIF89a"].includes(ascii(0, 6));
  if (mime === "image/webp") return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
  if (mime === "application/pdf") return ascii(0, 5) === "%PDF-";
  if (mime === "image/heic" || mime === "image/heif") return ascii(4, 8) === "ftyp" && /^(heic|heix|hevc|hevx|mif1|msf1)$/.test(ascii(8, 12));
  return (mime === "video/mp4" || mime === "video/quicktime") && ascii(4, 8) === "ftyp";
}

export function planMediaAppend(payload: Row, args: Row, input: Actor, file: { name: string; mime: string; sha256: string; size: number; key: string }, now = new Date()) {
  const found = findProject(payload, args, input);
  if (!found.ok) return found;
  const loc = location(found.order, args);
  if (!loc.ok) return loc;
  const projectId = text(found.order.id);
  const photos = rows(found.order.photos);
  // A repeated original is one file within the project, even if a user re-sends it with a different filename.
  const duplicate = photos.find(p => text(p.sha256) === file.sha256);
  if (duplicate) return { ok: true as const, changed: false as const, projectId, file: duplicate, count: photos.length };
  const removed = rows(found.order.removedProjectFiles).find(p => text(p.sha256) === file.sha256);
  if (removed) return fail("removed_file", "This exact file was removed earlier. Restore its original record rather than duplicating it.");
  const url = "/api/v1/files/view?key=" + encodeURIComponent(file.key);
  const photo = { id: "media_" + file.sha256.slice(0, 32), name: file.name, category: loc.category, roomId: loc.roomId, windowId: loc.windowId,
    key: file.key, url, dataUrl: url, size: file.size, sha256: file.sha256, mime: file.mime,
    kind: file.mime === "application/pdf" ? "document" : file.mime.startsWith("video/") ? "video" : "image",
    uploadedAt: now.toISOString(), uploadedBy: ownerId(payload, input) };
  const next = { ...found.order, photos: [...photos, photo], updatedAt: now.toISOString(),
    timeline: [...rows(found.order.timeline), { at: now.toISOString(), key: "ai_gateway_edit", by: ownerId(payload, input), note: "Файл добавлен через CRM-агента: " + file.name }] };
  return { ok: true as const, changed: true as const, projectId, file: photo, count: photos.length + 1, payload: { ...payload, orders: found.orders.map(o => o === found.order ? next : o) } };
}

// Originals use the existing private CRM storage. No remote input URL is accepted.
export async function storeOriginal(key: string, mime: string, bytes: Buffer, sha256: string) {
  const config = getSpacesConfig();
  if (config) {
    const put = await fetch(presignUrl({ config, method: "PUT", key, expiresSeconds: 60 }), { method: "PUT", body: new Uint8Array(bytes), headers: { "content-type": mime }, signal: AbortSignal.timeout(30000) });
    if (!put.ok) throw new Error("Storage upload failed.");
    const get = await fetch(presignUrl({ config, method: "GET", key, expiresSeconds: 60 }), { signal: AbortSignal.timeout(30000) });
    if (!get.ok || Number(get.headers.get("content-length")) !== bytes.length || hash(Buffer.from(await get.arrayBuffer())) !== sha256)
      throw new Error("Stored original verification failed.");
  } else {
    const target = localMediaPath(key);
    await mkdir(path.dirname(target), { recursive: true });
    const temp = target + "." + randomUUID() + ".part";
    try { await writeFile(temp, bytes, { mode: 0o600, flag: "wx" }); await rename(temp, target); }
    finally { await rm(temp, { force: true }); }
    await writeFile(target + ".type", mime, { mode: 0o600 });
    if (hash(await readFile(target)) !== sha256) throw new Error("Stored original verification failed.");
  }
}

export function listProjectFileRecords(payload: Row, args: Row, input: Actor) {
  const found = findProject(payload, args, input, true);
  if (!found.ok) return found;
  const items = [...rows(found.order.photos), ...(args.include_removed === true ? rows(found.order.removedProjectFiles) : [])].map(p => ({ removed_at: p.removedAt, id: p.id, name: p.name, category: p.category, room_id: p.roomId, window_id: p.windowId, mime: p.mime, size: p.size, sha256: p.sha256, uploaded_at: p.uploadedAt, kind: p.kind, view_url: p.url }));
  return { ok: true as const, projectId: text(found.order.id), items, count: items.length };
}
export async function listCrmProjectFiles(args: Row, input: Actor) {
  const ws = await readWorkspace();
  return ws ? listProjectFileRecords(ws.payload, args, input) : fail("workspace_not_initialized", "CRM workspace is not initialized.");
}
type MediaDependencies = {
  read: typeof readWorkspace;
  save: (revision: number, payload: Row, actor: Actor) => Promise<boolean>;
  store: typeof storeOriginal;
  verify: (key: string, hash: string, size: number) => Promise<boolean>;
  stagingRoot: () => string;
};
async function verifyOriginal(key: string, sha256: string, size: number) {
  try {
    const config = getSpacesConfig();
    if (config) {
      const response = await fetch(presignUrl({ config, method:"GET", key, expiresSeconds:60 }),{signal:AbortSignal.timeout(30000)});
      return response.ok && Number(response.headers.get("content-length")) === size && hash(Buffer.from(await response.arrayBuffer())) === sha256;
    }
    const bytes = await readFile(localMediaPath(key));
    return bytes.length === size && hash(bytes) === sha256;
  } catch { return false; }
}
const mediaDeps: MediaDependencies = {
  read: readWorkspace,
  save: async (revision,payload,actor) => (await prisma.legacyWorkspace.updateMany({where:{workspace_id:"primary",revision},data:{payload:payload as Prisma.InputJsonValue,revision:{increment:1},updated_by:actor.actorUserId}})).count === 1,
  store: storeOriginal,
  verify: verifyOriginal,
  stagingRoot: () => path.join(localMediaDir(), "agent-staging"),
};

export async function uploadCrmProjectFile(args: Row, input: Actor, deps: MediaDependencies = mediaDeps) {
  const parsed = parseMediaChunk(args);
  if (!parsed.ok) return parsed;
  const ws = await deps.read();
  if (!ws) return fail("workspace_not_initialized", "CRM workspace is not initialized.");
  const found = findProject(ws.payload, args, input);
  if (!found.ok) return found;
  const loc = location(found.order, args);
  if (!loc.ok) return loc;
  const projectId = text(found.order.id);
  const existing = rows(found.order.photos).find(p => p.sha256 === parsed.sha256);
  if (existing) {
    if (!(await deps.verify(text(existing.key), parsed.sha256, parsed.size))) return fail("storage_missing", "Existing file record does not have the verified original. Repair it rather than adding a duplicate.");
    return { ok: true as const, projectId, file: existing, complete: true, changed: false, count: rows(found.order.photos).length };
  }
  // Older UI files did not carry hashes. Verify exact name/size candidates from private storage.
  for (const photo of rows(found.order.photos).filter(p => p.name === parsed.name && p.size === parsed.size && p.key)) {
    if (await deps.verify(text(photo.key), parsed.sha256, parsed.size)) return {ok:true as const, projectId, file:{id:photo.id,name:photo.name,key:photo.key,sha256:parsed.sha256},complete:true,changed:false,count:rows(found.order.photos).length};
  }
  if (rows(found.order.removedProjectFiles).some(p => p.sha256 === parsed.sha256)) return fail("removed_file", "Restore the removed file instead.");
  // Stable project-scoped staging ID: retries cannot mix bytes, rooms or projects.
  const stage = fingerprint("crm_media_stage", { projectId, ...loc, name: parsed.name, mime: parsed.mime, sha256: parsed.sha256, size: parsed.size });
  const stagingRoot = deps.stagingRoot();
  const dir = path.join(stagingRoot, stage);
  // Clean only our own expired transfer directories, never project files.
  if (parsed.index === 0) {
    for (const entry of await readdir(stagingRoot, { withFileTypes: true }).catch(() => [])) {
      if (!entry.isDirectory() || !/^[a-f0-9]{64}$/.test(entry.name) || entry.name === stage) continue;
      const stale = path.join(stagingRoot, entry.name);
      const info = await stat(stale).catch(() => null);
      if (info && Date.now() - info.mtimeMs > 86400000) await rm(stale, { recursive: true, force: true }).catch(() => {});
    }
  }
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const part = path.join(dir, String(parsed.index));
  const temp = part + "." + randomUUID() + ".part";
  try {
    // Atomic publication means a concurrent reader never assembles a partially written chunk.
    await writeFile(temp, parsed.bytes, { flag: "wx", mode: 0o600 });
    try { await link(temp, part); }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      const old = await readFile(part);
      if (!old.equals(parsed.bytes)) return fail("chunk_conflict", "This chunk contains different bytes; do not overwrite the original transfer.");
    }
  } finally { await rm(temp, { force: true }); }
  const pieces = await Promise.all(Array.from({ length: parsed.count }, (_, i) => readFile(path.join(dir, String(i))).catch((e: NodeJS.ErrnoException) => e.code === "ENOENT" ? null : Promise.reject(e))));
  const missing = pieces.flatMap((p, i) => p === null ? [i] : []);
  if (missing.length) return { ok: true as const, projectId, complete: false, changed: false, missing, count: rows(found.order.photos).length };
  const bytes = Buffer.concat(pieces as Buffer[]);
  if (bytes.length !== parsed.size || hash(bytes) !== parsed.sha256 || !matchesMediaType(bytes, parsed.mime)) {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
    return fail("invalid_original", "The complete file does not match its SHA-256, size or supported type.");
  }
  const key = buildStorageKey({ scope: "order-" + projectId, fileName: parsed.name, id: "agent-" + parsed.sha256 });
  try { await deps.store(key, parsed.mime, bytes, parsed.sha256); }
  catch { return fail("storage_failed", "The original could not be stored and verified. No project file was attached."); }
  for (let i = 0; i < 4; i++) {
    const fresh = await deps.read();
    if (!fresh) return fail("workspace_not_initialized", "CRM workspace is not initialized.");
    const plan = planMediaAppend(fresh.payload, args, input, { ...parsed, key });
    if (!plan.ok) return plan;
    if (plan.changed) {
      if (!(await deps.save(fresh.revision, plan.payload, input))) continue;
    }
    const persisted = await deps.read();
    const check = persisted ? listProjectFileRecords(persisted.payload, {project:projectId}, input) : fail("readback_failed","No workspace.");
    if (!check.ok || !check.items.some(p => p.id === plan.file.id && p.sha256 === parsed.sha256))
      return fail("readback_failed", "File was not verified in the canonical project after saving.");
    await rm(dir, { recursive: true, force: true }).catch(() => {});
    return { ok: true as const, projectId, complete: true, changed: plan.changed, file: plan.file, count: check.count };
  }
  return fail("revision_conflict", "Project changed during the upload. Retry the final chunk.");
}

/** Owner may correct one file's label/location or remove it from the active gallery.
 * Removal is reversible and exact-ID reviewed; original bytes remain private. */
export function planMediaEdit(payload: Row, args: Row, actor: Actor, now = new Date()) {
  const found = findProject(payload, args, actor);
  if (!found.ok) return found;
  const op = text(args.operation);
  const mode = text(args.mode);
  const id = text(args.file_id);
  if (!["update", "remove", "restore"].includes(op) || !["preview", "apply"].includes(mode) || !id)
    return fail("invalid_payload", "Exact file_id, operation update/remove/restore and preview/apply are required.");
  const active = rows(found.order.photos);
  const removed = rows(found.order.removedProjectFiles);
  const source = op === "restore" ? removed : active;
  const old = source.find(p => text(p.id) === id);
  if (!old) return fail("not_found", "The selected file is not in the expected project file list.");
  let nextFile: Row = { ...old };
  if (op === "update") {
    if (args.file_name !== undefined) {
      const name = fileName(args.file_name);
      if (!name) return fail("invalid_payload", "file_name is empty.");
      nextFile.name = name;
    }
    const loc = location(found.order, { room_id: args.room_id ?? old.roomId, window_id: args.window_id ?? old.windowId, category: args.category ?? old.category });
    if (!loc.ok) return loc;
    Object.assign(nextFile, { roomId: loc.roomId, windowId: loc.windowId, category: loc.category });
  }
  if (op === "restore") {
    if (active.some(p => p.id === old.id || (old.sha256 && p.sha256 === old.sha256))) return fail("duplicate_file", "An active original is already present.");
    const loc = location(found.order, { room_id: old.roomId, window_id: old.windowId, category: old.category });
    if (!loc.ok) return loc;
    delete nextFile.removedAt; delete nextFile.removedBy;
  }
  // Bind the review to the exact record and requested destination, not unrelated concurrent project edits.
  const projectId = text(found.order.id);
  const token = fingerprint("review_media_edit", { projectId, op, old, nextFile, actor: actor.actorUserId });
  const summary = (p: Row) => ({ id: p.id, name:p.name, mime:p.mime, size:p.size, sha256:p.sha256, roomId:p.roomId, windowId:p.windowId, category:p.category });
  if (mode === "preview") return { ok: true as const, changed: false as const, projectId, file: summary(old), after: op === "remove" ? null : summary(nextFile), token, count: active.length };
  if (args.confirm !== true || text(args.review_token) !== token) return fail("review_required", "Fresh exact preview and owner confirmation required.");
  if (op === "remove") Object.assign(nextFile, { removedAt: now.toISOString(), removedBy: ownerId(payload, actor) });
  const nextPhotos = op === "restore" ? [...active, nextFile] : op === "remove" ? active.filter(p => p !== old) : active.map(p => p === old ? nextFile : p);
  const nextRemoved = op === "restore" ? removed.filter(p => p !== old) : op === "remove" ? [...removed, nextFile] : removed;
  const next = { ...found.order, photos: nextPhotos, removedProjectFiles: nextRemoved, updatedAt: now.toISOString(),
    timeline: [...rows(found.order.timeline), { at: now.toISOString(), key: "ai_gateway_edit", by: ownerId(payload, actor), note: "Файл " + (op === "remove" ? "убран" : op === "restore" ? "восстановлен" : "исправлен") + " через CRM-агента: " + fileName(old.name) }] };
  return { ok: true as const, changed: true as const, projectId, file: summary(nextFile), after: op === "remove" ? null : summary(nextFile), token, count: nextPhotos.length,
    payload: { ...payload, orders: found.orders.map(o => o === found.order ? next : o) } };
}

export async function editCrmProjectFile(args: Row, input: Actor) {
  for (let i = 0; i < 4; i++) {
    const ws = await readWorkspace();
    if (!ws) return fail("workspace_not_initialized", "CRM workspace is not initialized.");
    const plan = planMediaEdit(ws.payload, args, input);
    if (!plan.ok || !plan.changed) return plan;
    const saved = await prisma.legacyWorkspace.updateMany({ where: { workspace_id: "primary", revision: ws.revision }, data: { payload: plan.payload as Prisma.InputJsonValue, revision: { increment: 1 }, updated_by: input.actorUserId } });
    if (saved.count !== 1) continue;
    const {payload: _payload, ...result} = plan;
    const check = await listCrmProjectFiles({ project: plan.projectId }, input);
    if (!check.ok || check.items.some(p => p.id === plan.file.id) !== (args.operation !== "remove")) return fail("readback_failed", "The file change did not survive a fresh project read.");
    return result;
  }
  return fail("revision_conflict", "Project changed; preview again.");
}
