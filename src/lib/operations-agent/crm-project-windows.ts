import { randomBytes } from "node:crypto";

import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";

import { teamOf, wallClock, type TaskScope } from "./crm-tasks";
import { readWorkspace } from "./legacy-workspace";
import { legacyProjectSummary } from "./legacy-read";

/**
 * Replaces a project's measured windows from the gateway (Claude, ChatGPT).
 *
 * Owner, 2026-12-18 (voice, on R-261218-477): «это точные размеры… CRM-система считает там 300 скорфит неправильно…
 * лишнее убери» and «Давай, сделай, пожалуйста» to letting the assistant put a project's window sizes in for him.
 * The rooms given become the project's rooms; a room that matches one the project has keeps its id and name, a
 * window that matches one already measured (same room, same size) keeps its film, glass and side. Sizes are in
 * inches (or mm), as the measurer writes them; each row is one glass size × how many. `dry_run` shows the project's
 * current windows and what would change, without writing. Never touches prices, money or payroll, never writes to
 * the client, and is refused once the proposal is accepted or the project is closed. The windows that were there are
 * kept in the project (`windowsReplaced`) and named in its history, so the change can be put back.
 */

type Row = Record<string, unknown>;

const WORKSPACE_ID = "primary";
const MAX_ATTEMPTS = 4;
export const MM_PER_INCH = 25.4;
const SQFT_PER_M2 = 10.7639104;
const MAX_ROOMS = 40;
const MAX_ROWS = 200;
const KEEP_REPLACED = 3;

/** Before the proposal is accepted the windows are still being worked out; after it, the price stands on them. */
export const LOCKED_STATUSES = [
  "proposal_accepted", "installation_scheduled", "installation_accepted", "installation_en_route", "installation_in_progress",
  "installation_done", "act_signed", "payment_received", "completed", "review_received",
];
export const SCOPES = ["solar_film", "protective_film", "decorative_film", "privacy_film", "smart_film"];
/** Window types whose glass is one piece; anything else the CRM splits into sashes or cells by its own rules. */
export const KNOWN_TYPES = [
  "single_hung", "double_hung", "casement_single", "casement_double", "casement_triple", "picture", "panoramic", "sliding_window",
  "french_window", "transom", "single_door", "double_door", "sliding_door", "french_door_single", "french_door_double", "panoramic_door",
];
/** What a measured window carries over when the same glass is given again. Size, count and ids are not carried. */
const CARRIED = ["filmType", "catalogId", "frameType", "glassType", "orientation", "side", "notes", "photo", "photos", "floor", "access", "complexity"];

const text = (value: unknown, max = 300) => (typeof value === "string" ? value.trim().slice(0, max) : typeof value === "number" ? String(value) : "");
const rows = (value: unknown): Row[] =>
  Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
const num = (value: unknown) => (typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value.trim().replace(",", ".")) : NaN);
const uid = () => randomBytes(6).toString("base64url").replace(/[-_]/g, "x").slice(0, 8).toLowerCase();
const round2 = (value: number) => Math.round(value * 100) / 100;
/** «2. Гостиная» and «гостиная» are the same room. */
export const roomKey = (name: unknown) => text(name, 160).replace(/^\d+\s*[.)]\s*/, "").toLowerCase();

export const sqftOf = (widthMm: number, heightMm: number, qty: number) => ((widthMm * heightMm) / 1_000_000) * SQFT_PER_M2 * qty;

type WindowRow = { width: number; height: number; qty: number };

/** Flat rows [{ room, width_in, height_in, qty, … }] grouped into rooms in the order rooms first appear. */
export const FLAT_DEFAULT_ROOM = "Окна";
export function roomsFromFlatWindows(value: unknown): Row[] {
  if (!Array.isArray(value)) return [];
  const rooms: Row[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const { room, ...windowRow } = raw as Row;
    const name = typeof room === "string" && room.trim() ? room.trim() : FLAT_DEFAULT_ROOM;
    let target = rooms.find((item) => item.name === name);
    if (!target) {
      target = { name, windows: [] as Row[] };
      rooms.push(target);
    }
    (target.windows as Row[]).push(windowRow);
  }
  return rooms;
}

export type WindowsTotals = { rooms: number; rows: number; panes: number; sqft: number };

/** Rooms, size rows, panes and square feet (glass size × count, no cutting allowance) of a list of rooms. */
export function windowsTotals(rooms: Row[]): WindowsTotals {
  let sizeRows = 0;
  let panes = 0;
  let sqft = 0;
  for (const room of rooms) {
    for (const win of rows(room.windows)) {
      const width = Number(win.width) || 0;
      const height = Number(win.height) || 0;
      const qty = Number(win.qty) || 1;
      sizeRows += 1;
      panes += qty;
      sqft += sqftOf(width, height, qty);
    }
  }
  return { rooms: rooms.length, rows: sizeRows, panes, sqft: round2(sqft) };
}

/** The windows as a person reads them: room, then W×H in inches × count. */
export function windowsListing(rooms: Row[]) {
  return rooms.map((room) => ({
    room: text(room.name, 160) || "—",
    windows: rows(room.windows).map((win) => ({
      name: text(win.name, 120),
      width_in: round2((Number(win.width) || 0) / MM_PER_INCH),
      height_in: round2((Number(win.height) || 0) / MM_PER_INCH),
      qty: Number(win.qty) || 1,
      type: text(win.winType, 40),
      film: text(win.filmType, 120) || text(win.catalogId, 120),
    })),
  }));
}

export function scopeOf(order: Row) {
  const own = text(order.measureScope, 40);
  if (SCOPES.includes(own)) return own;
  const measured = rows((order.measurements as Row | undefined)?.rooms).flatMap((room) => rows(room.windows)).map((win) => text(win.measureScope, 40));
  const fromWindow = measured.find((value) => SCOPES.includes(value));
  if (fromWindow) return fromWindow;
  const type = text(order.serviceType, 40);
  if (SCOPES.includes(type)) return type;
  const listed = (Array.isArray(order.serviceTypes) ? order.serviceTypes : []).map((value) => text(value, 40)).find((value) => SCOPES.includes(value));
  return listed || "solar_film";
}

/** One size row: inches (width_in/height_in, or width/height with unit «in») or millimetres (width_mm/height_mm). */
export function readRow(raw: Row, where: string): { row?: WindowRow & { name: string; type: string }; problem?: string } {
  const inches = num(raw.width_in) > 0 || num(raw.height_in) > 0 || (!(num(raw.width_mm) > 0) && text(raw.unit, 10).toLowerCase() !== "mm");
  const width = inches ? num(raw.width_in ?? raw.width) * MM_PER_INCH : num(raw.width_mm ?? raw.width);
  const height = inches ? num(raw.height_in ?? raw.height) * MM_PER_INCH : num(raw.height_mm ?? raw.height);
  const qty = raw.qty === undefined || raw.qty === null || raw.qty === "" ? 1 : num(raw.qty);
  if (!(width > 0) || !(height > 0)) return { problem: `${where}: give width_in and height_in (inches), e.g. 30 and 50.` };
  if (width < MM_PER_INCH || height < MM_PER_INCH || width > 400 * MM_PER_INCH || height > 400 * MM_PER_INCH) {
    return { problem: `${where}: a size from 1 to 400 inches.` };
  }
  if (!Number.isInteger(qty) || qty < 1 || qty > 999) return { problem: `${where}: qty is a whole number from 1 to 999.` };
  const type = text(raw.type, 40);
  if (type && !KNOWN_TYPES.includes(type)) return { problem: `${where}: type is one of ${KNOWN_TYPES.join(", ")}.` };
  return { row: { width: round2(width), height: round2(height), qty, name: text(raw.name, 120), type } };
}

/**
 * Windows or film changed: the cut check and an approved calculation are opened again, as the CRM's
 * invalidateProjectEstimate does. The gateway cannot count the CRM's price fingerprint, so it reopens whenever the
 * windows or film really changed; the manager confirms the calculation again in the CRM.
 */
export function reopenEstimate(order: Row, reason: string, by: string, nowIso: string) {
  order.productionReadyAt = null;
  order.productionReadyBy = null;
  if (!order.projectEstimateApprovedAt) return;
  order.projectEstimateApprovedAt = null;
  order.projectEstimateApprovedBy = null;
  const snapshot = order.projectEstimateSnapshot as Row | null | undefined;
  if (snapshot && Array.isArray(snapshot.lines)) order.projectEstimateLastSnapshot = snapshot;
  order.projectEstimateSnapshot = null;
  order.projectEstimateFingerprint = null;
  const timeline = rows(order.timeline);
  timeline.push({ at: nowIso, key: "project_estimate_reopened", by, note: reason });
  order.timeline = timeline;
}

export type WindowsPlan =
  | { ok: true; changed: false; order: Row; client: Row | undefined; before: Row[]; after: Row[] }
  | { ok: true; changed: true; payload: Row; order: Row; client: Row | undefined; before: Row[]; after: Row[]; removedRooms: string[] }
  | { ok: false; code: string; message: string };

/** The project with these windows, or why not. Pure: reads the workspace and returns the new one. */
export function planCrmProjectWindows(payload: Row, args: Row, input: { scope: TaskScope; source: string }, now = new Date()): WindowsPlan {
  const wanted = text(args.project, 80);
  if (!wanted) return { ok: false, code: "invalid_payload", message: "project is required: the project id or its number R-… (see find_crm_projects)." };
  const same = (order: Row) => text(order.id, 80) === wanted || text(order.number, 40).toLowerCase() === wanted.toLowerCase();
  const orders = rows(payload.orders);
  const found = orders.find(same);
  if (!found) {
    if (rows(payload.archivedOrders).some(same)) return { ok: false, code: "forbidden", message: `Project ${wanted} is in the archive; its windows are changed only in the CRM.` };
    return { ok: false, code: "not_found", message: `No CRM project ${wanted} (see find_crm_projects).` };
  }
  if (input.scope && !input.scope.includes(text(found.managerId, 80))) {
    return { ok: false, code: "forbidden", message: "This key changes only its own manager's projects." };
  }
  const clients = rows(payload.clients);
  const client = clients.find((item) => text(item.id, 80) === text(found.clientId, 80));
  const before = rows((found.measurements as Row | undefined)?.rooms);

  const dryRun = args.dry_run === true || args.dry_run === "true";
  const asked = rows(args.rooms).length ? rows(args.rooms) : roomsFromFlatWindows(args.windows);
  if (!asked.length) {
    if (dryRun) return { ok: true, changed: false, order: found, client, before, after: before };
    return { ok: false, code: "invalid_payload", message: "windows is required: [{ room, width_in, height_in, qty }]. Use dry_run: true to see the project's windows first." };
  }
  if (asked.length > MAX_ROOMS) return { ok: false, code: "invalid_payload", message: `rooms: at most ${MAX_ROOMS}.` };

  const status = text(found.status, 40);
  if (LOCKED_STATUSES.includes(status)) {
    return { ok: false, code: "forbidden", message: `Project ${text(found.number, 40)} is at «${status}»: the price stands on its windows; they are changed only in the CRM.` };
  }
  if (found.quickEntryDraft === true && found.quickProjectImportedCompleted !== true) {
    return { ok: false, code: "forbidden", message: "This is a draft of an old project being entered after the fact; finish it in the CRM." };
  }

  const scope = scopeOf(found);
  const defaultType = "picture";
  const team = teamOf(payload);
  const by = input.scope?.[0] || team.find((user) => user.role === "owner")?.id || "";
  const nowIso = now.toISOString();
  const verified = args.verified !== false && args.verified !== "false";
  const used = new Set<Row>();
  const existingWindows = before.flatMap((room) => rows(room.windows).map((win) => ({ room: roomKey(room.name), win })));
  const close = (a: unknown, b: number) => Math.abs((Number(a) || 0) - b) <= MM_PER_INCH / 2;
  /** The measured window this size row stands for: same room first, then anywhere in the project. */
  const twinOf = (room: string, row: WindowRow) => {
    const fits = (item: { room: string; win: Row }) => !used.has(item.win) && close(item.win.width, row.width) && close(item.win.height, row.height);
    const twin = existingWindows.find((item) => item.room === room && fits(item)) || existingWindows.find(fits);
    if (twin) used.add(twin.win);
    return twin?.win;
  };

  const after: Row[] = [];
  const keptRooms = new Set<Row>();
  let rowCount = 0;
  for (const [roomIndex, rawRoom] of asked.entries()) {
    const name = text(rawRoom.name, 160);
    if (!name) return { ok: false, code: "invalid_payload", message: `rooms[${roomIndex}]: name is required (a room of the project, or a new one).` };
    if (after.some((room) => roomKey(room.name) === roomKey(name))) return { ok: false, code: "invalid_payload", message: `rooms: «${name}» is given twice; put its windows in one room.` };
    const rawWindows = rows(rawRoom.windows);
    if (!rawWindows.length) return { ok: false, code: "invalid_payload", message: `rooms[${roomIndex}] «${name}»: give at least one window.` };
    rowCount += rawWindows.length;
    if (rowCount > MAX_ROWS) return { ok: false, code: "invalid_payload", message: `At most ${MAX_ROWS} size rows in all.` };
    const existing = before.find((room) => !keptRooms.has(room) && roomKey(room.name) === roomKey(name));
    if (existing) keptRooms.add(existing);
    const room: Row = existing ? { ...structuredClone(existing), windows: [] } : { id: uid(), name, windows: [] };
    const windows: Row[] = [];
    for (const [rowIndex, rawWindow] of rawWindows.entries()) {
      const read = readRow(rawWindow, `rooms[${roomIndex}].windows[${rowIndex}]`);
      if (!read.row) return { ok: false, code: "invalid_payload", message: read.problem || "Invalid window." };
      const { width, height, qty, type } = read.row;
      const twin = twinOf(roomKey(name), read.row);
      const winType = type || (twin && KNOWN_TYPES.includes(text(twin.winType, 40)) ? text(twin.winType, 40) : defaultType);
      const win: Row = {
        // The same glass keeps its id: its photos and the proposal's choices for it point to it.
        id: text(twin?.id, 80) || uid(),
        name: read.row.name || text(twin?.name, 120) || `Окно ${windows.length + 1}`,
        width,
        height,
        qty,
        winType,
        measureScope: text(twin?.measureScope, 40) || scope,
        glassType: "",
        orientation: "",
        filmType: "",
        side: "in",
      };
      if (twin) for (const key of CARRIED) if (twin[key] !== undefined) win[key] = structuredClone(twin[key]);
      win.objectKind = winType.includes("door") ? "door" : "window";
      win.isSkylight = false;
      if (winType === "picture") {
        // One glass: the CRM's own default for «Picture / глухое».
        win.panelCount = 1;
        win.panelsAuto = true;
        win.panels = [{ id: uid(), label: "Glass", width, height, role: "single" }];
      } else {
        // The CRM splits other types into sashes, cells or lites from the size when it opens the window.
        win.panelsAuto = true;
        win.panels = [];
      }
      if (verified) {
        Object.assign(win, {
          actualWidth: width, actualHeight: height, actualQty: qty,
          measurementSource: "SURVEYOR_VERIFIED", measurement_source: "SURVEYOR_VERIFIED", verificationStatus: "VERIFIED",
          measurementVerifiedAt: nowIso, measurementVerifiedBy: by,
        });
      } else {
        Object.assign(win, { measurementSource: "CUSTOMER", measurement_source: "CUSTOMER", verificationStatus: "UNVERIFIED" });
      }
      windows.push(win);
    }
    room.windows = windows;
    after.push(room);
  }
  const removedRooms = before.filter((room) => !keptRooms.has(room)).map((room) => text(room.name, 160) || "—");

  const sizes = (list: Row[]) => JSON.stringify(list.map((room) => [roomKey(room.name), rows(room.windows).map((win) => [round2(Number(win.width) || 0), round2(Number(win.height) || 0), Number(win.qty) || 1, text(win.winType, 40)])]));
  if (sizes(before) === sizes(after) || dryRun) {
    return { ok: true, changed: false, order: found, client, before, after };
  }

  const order: Row = structuredClone(found);
  const measurements: Row = order.measurements && typeof order.measurements === "object" && !Array.isArray(order.measurements) ? (order.measurements as Row) : {};
  order.measurements = { ...measurements, rooms: after };
  if (!text(order.measureScope, 40) && SCOPES.includes(scope)) order.measureScope = scope;
  // The windows that were there, so a wrong replace can be put back (the last few only).
  const replaced = rows(order.windowsReplaced);
  order.windowsReplaced = [...replaced, { at: nowIso, by, rooms: before }].slice(-KEEP_REPLACED);
  reopenEstimate(order, "Окна проекта заменены через шлюз CRM — расчёт требует повторной проверки", by, nowIso);
  const was = windowsTotals(before);
  const now2 = windowsTotals(after);
  const who = input.source === "claude" ? "Claude" : input.source === "chatgpt" ? "ChatGPT" : "ИИ-ассистент";
  const timeline = rows(order.timeline);
  timeline.push({
    at: nowIso,
    key: "ai_gateway_edit",
    by,
    note:
      `Окна заменены: было ${was.panes} стёкол, ${was.sqft} кв. фт в ${was.rooms} комн.; стало ${now2.panes} стёкол, ${now2.sqft} кв. фт в ${now2.rooms} комн.` +
      (removedRooms.length ? ` Убраны комнаты: ${removedRooms.join(", ")}.` : "") +
      ` Прежние окна сохранены в проекте (${wallClock(now).slice(0, 16).replace("T", " ")}) — через шлюз CRM (${who}), клиенту ничего не отправлено`,
  });
  order.timeline = timeline;
  order.updatedAt = nowIso;
  const nextOrders = orders.map((item) => (item === found ? order : item));
  return { ok: true, changed: true, payload: { ...payload, orders: nextOrders }, order, client, before, after, removedRooms };
}

export type ProjectWindowsResult =
  | {
      ok: true;
      changed: boolean;
      dry_run: boolean;
      before: WindowsTotals;
      after: WindowsTotals;
      removed_rooms: string[];
      windows: ReturnType<typeof windowsListing>;
      windows_before: ReturnType<typeof windowsListing>;
      project: ReturnType<typeof legacyProjectSummary>;
    }
  | { ok: false; code: string; message: string };

export async function replaceCrmProjectWindows(args: Row, input: { actorUserId: string; scope: TaskScope; source: string }): Promise<ProjectWindowsResult> {
  const dryRun = args.dry_run === true || args.dry_run === "true";
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const workspace = await readWorkspace();
    if (!workspace) return { ok: false, code: "workspace_not_initialized", message: "CRM workspace is not initialized." };
    const plan = planCrmProjectWindows(workspace.payload, args, input);
    if (!plan.ok) return plan;
    const result = (changed: boolean, removed: string[]) => ({
      ok: true as const,
      changed,
      dry_run: dryRun,
      before: windowsTotals(plan.before),
      after: windowsTotals(plan.after),
      removed_rooms: removed,
      windows: windowsListing(plan.after),
      windows_before: windowsListing(plan.before),
      project: legacyProjectSummary(plan.order, plan.client, false),
    });
    if (!plan.changed) {
      const removed = plan.before.filter((room) => !plan.after.includes(room) && !plan.after.some((item) => text(item.id, 80) === text(room.id, 80))).map((room) => text(room.name, 160));
      return result(false, dryRun ? removed : []);
    }
    const updated = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id: WORKSPACE_ID, revision: workspace.revision },
      data: { payload: plan.payload as Prisma.InputJsonValue, revision: { increment: 1 }, updated_by: input.actorUserId },
    });
    if (updated.count === 1) return result(true, plan.removedRooms);
    // Someone saved in between: read again and plan again.
  }
  return { ok: false, code: "revision_conflict", message: "CRM data kept changing; try again." };
}
