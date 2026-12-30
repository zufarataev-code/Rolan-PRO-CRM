import { randomBytes } from "node:crypto";

import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";

import { canonicalFilmCategory } from "@/features/legacy-crm/service-solutions";

import { teamOf, type TaskScope } from "./crm-tasks";
import { KNOWN_TYPES, LOCKED_STATUSES, MM_PER_INCH, readRow, reopenEstimate, roomKey, scopeOf, sqftOf, windowsListing, windowsTotals } from "./crm-project-windows";
import { readWorkspace } from "./legacy-workspace";
import { legacyProjectSummary } from "./legacy-read";

/**
 * A manager's day-to-day changes to a project, from the gateway (Claude, ChatGPT).
 *
 * Owner, 2026-12-18 (voice): «сказал, чтобы у тебя был доступ, чтобы ты могла вносить изменения, создавать проекты…
 * Опять ты сделала и все в ограниченном варианте». So the assistant can do what a manager does on a project card:
 *  - edit_crm_project_window: add one window, change its size, count, type, room, film or side, or remove it;
 *  - set_crm_project_film: put a catalog film on the whole project, a room or listed windows;
 *  - create_crm_proposal / update_crm_proposal: prepare the КП draft (which rooms and windows, film per window,
 *    payment and deposit, hidden sizes, expiry). Prices come from the CRM catalog as in the CRM; the client link
 *    appears when the КП is published (publish_crm_proposal, crm-proposal-publish.ts). Nothing here sends anything
 *    to the client.
 * Still closed: deleting projects, payments, messages to clients, prices by hand, payroll.
 */

type Row = Record<string, unknown>;
type Input = { actorUserId: string; scope: TaskScope; source: string };
type Fail = { ok: false; code: string; message: string };

const WORKSPACE_ID = "primary";
const MAX_ATTEMPTS = 4;
const KEEP_REMOVED = 20;
/** The КП the client has signed or paid on is never changed; a new version is made in the CRM. */
const LOCKED_PROPOSAL = ["Accepted", "Payment Pending", "Deposit Paid", "Paid in Full", "Financing Submitted", "Financing Approved"];
const PAYMENT_MODES: Record<string, string> = {
  deposit_10: "pct10",
  deposit_50: "pct50",
  full: "full",
  custom: "custom",
  after_completion: "after_completion",
  financing: "financing",
};
const PAYMENT_NAMES = Object.fromEntries(Object.entries(PAYMENT_MODES).map(([name, mode]) => [mode, name]));

const text = (value: unknown, max = 300) => (typeof value === "string" ? value.trim().slice(0, max) : typeof value === "number" ? String(value) : "");
const rows = (value: unknown): Row[] =>
  Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
const list = (value: unknown): string[] =>
  (Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : []).map((item) => text(item, 160)).filter(Boolean);
const num = (value: unknown) => (typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value.trim().replace(",", ".")) : NaN);
const flag = (value: unknown) => value === true || value === "true";
const given = (args: Row, key: string) => Object.prototype.hasOwnProperty.call(args, key) && args[key] !== undefined && args[key] !== null;
const uid = () => randomBytes(6).toString("base64url").replace(/[-_]/g, "x").slice(0, 8).toLowerCase();
const round2 = (value: number) => Math.round(value * 100) / 100;
const fold = (value: unknown) => text(value, 300).toLowerCase().replace(/[«»"'`]/g, "").replace(/[\s·—–\-_/]+/g, " ").trim();
const who = (source: string) => (source === "claude" ? "Claude" : source === "chatgpt" ? "ChatGPT" : "ИИ-ассистент");

// ---------- the project ----------

type Found = { ok: true; payload: Row; orders: Row[]; found: Row; order: Row; client: Row | undefined; by: string };

/** The project to change, as a fresh copy, or why it cannot be changed from here. */
export function openProject(payload: Row, args: Row, input: { scope: TaskScope }, opts: { windows: boolean }): Found | Fail {
  const wanted = text(args.project, 80);
  if (!wanted) return { ok: false, code: "invalid_payload", message: "project is required: the project id or its number R-… (see find_crm_projects)." };
  const same = (order: Row) => text(order.id, 80) === wanted || text(order.number, 40).toLowerCase() === wanted.toLowerCase();
  const orders = rows(payload.orders);
  const found = orders.find(same);
  if (!found) {
    if (rows(payload.archivedOrders).some(same)) return { ok: false, code: "forbidden", message: `Project ${wanted} is in the archive; it is changed only in the CRM.` };
    return { ok: false, code: "not_found", message: `No CRM project ${wanted} (see find_crm_projects).` };
  }
  if (input.scope && !input.scope.includes(text(found.managerId, 80))) {
    return { ok: false, code: "forbidden", message: "This key changes only its own manager's projects." };
  }
  const status = text(found.status, 40);
  if (opts.windows && LOCKED_STATUSES.includes(status)) {
    return { ok: false, code: "forbidden", message: `Project ${text(found.number, 40)} is at «${status}»: the price stands on its windows; they are changed only in the CRM.` };
  }
  if (found.quickEntryDraft === true && found.quickProjectImportedCompleted !== true) {
    return { ok: false, code: "forbidden", message: "This is a draft of an old project being entered after the fact; finish it in the CRM." };
  }
  const client = rows(payload.clients).find((item) => text(item.id, 80) === text(found.clientId, 80));
  const team = teamOf(payload);
  const by = input.scope?.[0] || team.find((user) => user.role === "owner")?.id || "";
  const order = structuredClone(found);
  // Every room and window gets an id, as the CRM gives them when the КП opens: the КП's choices point to ids.
  const measurements: Row = order.measurements && typeof order.measurements === "object" && !Array.isArray(order.measurements) ? (order.measurements as Row) : {};
  measurements.rooms = rows(measurements.rooms);
  for (const [roomIndex, room] of (measurements.rooms as Row[]).entries()) {
    if (!text(room.id, 80)) room.id = "r" + uid();
    if (!text(room.name, 160)) room.name = `Room ${roomIndex + 1}`;
    room.windows = rows(room.windows);
    for (const [winIndex, win] of (room.windows as Row[]).entries()) {
      if (!text(win.id, 80)) win.id = "w" + uid();
      if (!text(win.name, 120)) win.name = `Window ${winIndex + 1}`;
    }
  }
  order.measurements = measurements;
  return { ok: true, payload, orders, found, order, client, by };
}

const roomsOf = (order: Row) => rows((order.measurements as Row).rooms);

function stamp(order: Row, by: string, source: string, note: string, now: Date) {
  const timeline = rows(order.timeline);
  timeline.push({ at: now.toISOString(), key: "ai_gateway_edit", by, note: `${note} — через шлюз CRM (${who(source)}), клиенту ничего не отправлено` });
  order.timeline = timeline;
  order.updatedAt = now.toISOString();
}

function withOrder(open: Found, extra: Row = {}): Row {
  return { ...open.payload, ...extra, orders: open.orders.map((item) => (item === open.found ? open.order : item)) };
}

type WindowHit = { room: Row; win: Row };

/** A window of the project by its id, or by its name (in the room given, when two rooms have the same name). */
function findWindow(order: Row, wanted: string, roomName = ""): { hit?: WindowHit; problem?: string } {
  const all = roomsOf(order).flatMap((room) => rows(room.windows).map((win) => ({ room, win })));
  const byId = all.find((item) => text(item.win.id, 80) === wanted);
  if (byId) return { hit: byId };
  const named = all.filter((item) => fold(item.win.name) === fold(wanted) && (!roomName || roomKey(item.room.name) === roomKey(roomName)));
  if (named.length === 1) return { hit: named[0] };
  const listing = all.slice(0, 40).map((item) => `${text(item.win.id, 80)} «${text(item.win.name, 120)}» (${text(item.room.name, 160)})`).join("; ");
  if (named.length > 1) return { problem: `Window «${wanted}» is in several rooms; give its id or the room. Windows: ${listing}.` };
  return { problem: `No window «${wanted}» in this project. Windows: ${listing || "none"}.` };
}

function findRoom(order: Row, wanted: string) {
  return roomsOf(order).find((room) => text(room.id, 80) === wanted || roomKey(room.name) === roomKey(wanted));
}

// ---------- the catalog ----------

/** The film as the CRM labels it: category · series · model. */
export function filmLabel(film: Row) {
  const category = text(film.filmCategory, 80) || text(film.appearance, 80) || text(film.appearanceCode, 80);
  const model = text(film.model, 160);
  const parts = model.match(/^(.*?)\s+([A-Z]{0,5}-?\d+[A-Z0-9%.-]*)$/i);
  const name = text(film.fullName, 160) || text(film.productName, 160) || text(film.series, 160) || (parts ? parts[1].trim() : model);
  const code = film.addedManuallyAt ? "" : text(film.shortName, 80) || text(film.modelCode, 80) || text(film.sku, 80) || text(film.code, 80) || (parts ? parts[2].trim() : "");
  return [...new Set([category, name, code].filter(Boolean))].join(" · ") || [text(film.brand, 80), model].filter(Boolean).join(" ") || "—";
}

const filmWords = (film: Row) =>
  fold([film.brand, film.model, film.fullName, film.productName, film.series, film.shortName, film.modelCode, film.sku, film.code, filmLabel(film)].map((part) => text(part, 160)).join(" "));

/** A film of the CRM catalog (not archived) by its id, or by words of its brand and model; never a guess between two. */
export function findFilm(payload: Row, wanted: string): { film?: Row; problem?: string } {
  const settings = payload.settings && typeof payload.settings === "object" ? (payload.settings as Row) : {};
  const catalog = rows(settings.catalog).filter((film) => film.archived !== true);
  const exact = catalog.find((film) => text(film.id, 80) === wanted);
  if (exact) return { film: exact };
  const words = fold(wanted).split(" ").filter(Boolean);
  if (!words.length) return { problem: "film is required: a catalog film id or its brand and model." };
  const matches = catalog.filter((film) => {
    const hay = filmWords(film);
    return words.every((word) => hay.includes(word));
  });
  const named = (film: Row) => `${text(film.id, 80)} «${[text(film.brand, 80), text(film.model, 160)].filter(Boolean).join(" ")}»`;
  if (matches.length === 1) return { film: matches[0] };
  const wholeModel = matches.filter((film) => fold(film.model) === fold(wanted) || fold(`${text(film.brand, 80)} ${text(film.model, 160)}`) === fold(wanted));
  if (wholeModel.length === 1) return { film: wholeModel[0] };
  if (matches.length > 1) return { problem: `Several catalog films match «${wanted}»: ${matches.slice(0, 12).map(named).join("; ")}. Give the film id.` };
  return { problem: `No film «${wanted}» in the CRM catalog (archived films are not offered).` };
}

function putFilm(win: Row, film: Row, from: "project" | "manual") {
  win.catalogId = text(film.id, 80);
  win.filmType = filmLabel(film);
  win.filmFrom = from;
  win.filmOnSite = false;
}

// ---------- a film of another direction moves the window, as the CRM card does ----------
//
// Owner's project R-261223-502, 2026-12-24: Madico SafetyShield 14 mil was put on the windows through the
// connector, but they stayed under «Смарт плёнка» at its $18/sq ft, because only the film changed. In the CRM
// card (projectSetWindowFilmSpecial) a film of another direction moves the window there, under a sized service
// of that direction that sells this film, with that service's price; with no such service the CRM refuses.

const SMART_BLOCKED_TYPES = ["french_window", "french_door_single", "french_door_double"];

/** The film's direction key as the CRM's measureScopeByCatalog gives it. */
function scopeOfFilm(film: Row) {
  const category = canonicalFilmCategory(film.category);
  return ["smart", "protective", "decorative", "privacy"].includes(category) ? `${category}_film` : "solar_film";
}

/** The film sits on this category's shelf, its own or «также в» (catalogItemInCategory). */
function filmInCategory(film: Row, category: string) {
  const extra = Array.isArray(film.extraCategories) ? film.extraCategories.map(canonicalFilmCategory) : [];
  return canonicalFilmCategory(film.category) === category || extra.includes(category);
}

const offeringUnit = (offering: Row) => {
  const general = canonicalFilmCategory(offering.direction) === "general";
  const unit = text(offering.unit, 20);
  const allowed = general ? ["piece", "zone", "fixed", "custom"] : ["sqft", "lft", "piece", "zone", "fixed", "custom"];
  return allowed.includes(unit) ? unit : general ? "piece" : "sqft";
};
const offeringIsDraft = (offering: Row) =>
  ["Новая услуга", "Новая опция"].includes(text(offering.name, 160)) && !(Number(offering.pricePerSqft) > 0) && !(Number(offering.minPricePerUnit) > 0);

/** Films a service is done with: its linked films; with none linked, the films of its direction (serviceOfferingAllowedFilmIds). */
function offeringFilmIds(payload: Row, offering: Row): string[] {
  const catalog = rows((payload.settings as Row | undefined)?.catalog).filter((film) => film.archived !== true);
  const linked = (Array.isArray(offering.filmIds) ? offering.filmIds : []).map((id) => text(id, 80)).filter((id) => catalog.some((film) => text(film.id, 80) === id));
  if (linked.length) return linked;
  const direction = canonicalFilmCategory(offering.direction);
  return catalog.filter((film) => filmInCategory(film, direction)).map((film) => text(film.id, 80));
}

/** A sized service of the direction that sells this film (projectOfferingForFilm); never an unrelated one. */
function offeringForFilm(payload: Row, scope: string, film: Row): Row | undefined {
  const direction = canonicalFilmCategory(scope.replace(/_film$/, ""));
  return rows((payload.settings as Row | undefined)?.serviceOfferings)
    .filter((item) => canonicalFilmCategory(item.direction) === direction && item.active !== false && !offeringIsDraft(item))
    .filter((item) => !(item.proposalOptional && !(Number(item.pricePerSqft) > 0)))
    .filter((item) => offeringUnit(item) === "sqft" && item.noFilm !== true)
    .sort((a, b) => (Number(a.sort) || 0) - (Number(b.sort) || 0) || text(a.name, 160).localeCompare(text(b.name, 160)))
    .find((item) => offeringFilmIds(payload, item).includes(text(film.id, 80)));
}

type FilmMove = { scope: string; offering: Row } | null;

/**
 * Where a window goes with this film: null when the film belongs to the window's own direction (only the film
 * changes), the direction and service when it moves, or a refusal when no service of that direction sells it.
 */
function filmMoveFor(payload: Row, order: Row, win: Row, film: Row): { move: FilmMove } | { problem: string } {
  const current = text(win.measureScope, 40) || text(order.serviceType, 40) || scopeOf(order);
  const category = canonicalFilmCategory(current.replace(/_film$/, "")) || "solar";
  const scope = filmInCategory(film, category) ? current : scopeOfFilm(film);
  if (scope === current) return { move: null };
  const offering = offeringForFilm(payload, scope, film);
  if (!offering) {
    return {
      problem: `Film ${filmLabel(film)} belongs to another direction (${scope}), and no service of that direction sells it, so the windows cannot move there. The owner links the film to a service in «Услуги и цены»; nothing was changed.`,
    };
  }
  return { move: { scope, offering } };
}

/** The window moves to the film's direction under its service, with the service's price and pay (applyWindowOffering). */
function moveWindow(order: Row, win: Row, move: NonNullable<FilmMove>) {
  const { scope, offering } = move;
  win.measureScope = scope;
  if (scope === "smart_film" && SMART_BLOCKED_TYPES.includes(text(win.winType, 40))) {
    win.winType = "picture";
    win.panelCount = 1;
    delete win.frenchCols;
    delete win.frenchRows;
    win.panelsAuto = true;
    win.panels = [{ id: uid(), label: "Glass", width: Number(win.width) || 0, height: Number(win.height) || 0, role: "single" }];
    win.objectKind = "window";
  }
  win.offeringId = text(offering.id, 80);
  win.offeringName = text(offering.name, 160);
  win.pricePerSqft = Number(offering.pricePerSqft) || 0;
  win.offeringInstallerRate = Number(offering.installerRatePerSqft) || 0;
  if (typeof offering.materialCostPerUnit === "number") win.offeringMaterialCost = offering.materialCostPerUnit;
  else delete win.offeringMaterialCost;
  const id = text(offering.id, 80);
  order.offeringIds = [...new Set([...(Array.isArray(order.offeringIds) ? order.offeringIds : []), id])];
  const units = order.offeringUnits && typeof order.offeringUnits === "object" ? (order.offeringUnits as Row) : {};
  order.offeringUnits = { ...units, [id]: units[id] || offeringUnit(offering) };
  order.serviceTypes = [...new Set([...(Array.isArray(order.serviceTypes) ? order.serviceTypes : []), scope])];
}

const scopeName = (scope: string) =>
  ({ solar_film: "Солнцезащитная плёнка", protective_film: "Защитная плёнка", decorative_film: "Декоративная плёнка", privacy_film: "Приватная плёнка", smart_film: "Смарт плёнка" })[scope] || scope;
const moveNote = (move: NonNullable<FilmMove>, count: number) =>
  `${count} окн. перенесено в «${scopeName(move.scope)}», услуга «${text(move.offering.name, 160)}» $${round2(Number(move.offering.pricePerSqft) || 0)}/кв. фт`;

// ---------- edit_crm_project_window ----------

export type PlanResult = { ok: true; changed: boolean; payload?: Row; order: Row; client: Row | undefined; detail: Row; summary: string } | Fail;

/** One window added, changed or removed. Pure. */
export function planEditWindow(payload: Row, args: Row, input: { scope: TaskScope; source: string }, now = new Date()): PlanResult {
  const op = text(args.op, 20).toLowerCase();
  if (!["add", "change", "remove"].includes(op)) return { ok: false, code: "invalid_payload", message: "op is one of add, change, remove." };
  const open = openProject(payload, args, input, { windows: true });
  if (!open.ok) return open;
  const { order } = open;
  const dryRun = flag(args.dry_run);
  const before = windowsTotals(roomsOf(order));
  const nowIso = now.toISOString();
  const scope = scopeOf(order);
  const roomName = text(args.room, 160);
  let film: Row | undefined;
  if (given(args, "film") && text(args.film, 160)) {
    const pick = findFilm(payload, text(args.film, 160));
    if (!pick.film) return { ok: false, code: "invalid_payload", message: pick.problem || "Unknown film." };
    film = pick.film;
  }
  const side = text(args.side, 10).toLowerCase();
  if (side && !["in", "out"].includes(side)) return { ok: false, code: "invalid_payload", message: "side is in (inside) or out (outside)." };

  const roomFor = (name: string) => {
    const existing = findRoom(order, name);
    if (existing) return existing;
    const room: Row = { id: "r" + uid(), name, windows: [] };
    (order.measurements as Row).rooms = [...roomsOf(order), room];
    return room;
  };
  const sizeOf = (win: Row) => `${round2((Number(win.width) || 0) / MM_PER_INCH)}×${round2((Number(win.height) || 0) / MM_PER_INCH)}″ × ${Number(win.qty) || 1}`;
  const setPanels = (win: Row) => {
    const width = Number(win.width) || 0;
    const height = Number(win.height) || 0;
    if (text(win.winType, 40) === "picture") {
      win.panelCount = 1;
      win.panelsAuto = true;
      win.panels = [{ id: uid(), label: "Glass", width, height, role: "single" }];
    } else {
      win.panelsAuto = true;
      win.panels = [];
    }
    win.objectKind = text(win.winType, 40).includes("door") ? "door" : "window";
  };
  const verify = (win: Row) =>
    Object.assign(win, {
      actualWidth: win.width, actualHeight: win.height, actualQty: win.qty,
      measurementSource: "SURVEYOR_VERIFIED", measurement_source: "SURVEYOR_VERIFIED", verificationStatus: "VERIFIED",
      measurementVerifiedAt: nowIso, measurementVerifiedBy: open.by,
    });

  let note = "";
  let target: WindowHit | undefined;
  let filmMove: FilmMove = null;
  if (op === "add") {
    if (!roomName) return { ok: false, code: "invalid_payload", message: "room is required to add a window (a room of the project, or a new one)." };
    const read = readRow(args, "window");
    if (!read.row) return { ok: false, code: "invalid_payload", message: read.problem || "Invalid window." };
    const room = roomFor(roomName);
    const win: Row = {
      id: "w" + uid(),
      name: read.row.name || `Окно ${rows(room.windows).length + 1}`,
      width: read.row.width,
      height: read.row.height,
      qty: read.row.qty,
      winType: read.row.type || "picture",
      measureScope: scope,
      glassType: "",
      orientation: "",
      filmType: "",
      side: side || "in",
      isSkylight: false,
    };
    setPanels(win);
    if (args.verified !== false && args.verified !== "false") verify(win);
    else Object.assign(win, { measurementSource: "CUSTOMER", measurement_source: "CUSTOMER", verificationStatus: "UNVERIFIED" });
    let moved = "";
    if (film) {
      const where = filmMoveFor(payload, order, win, film);
      if ("problem" in where) return { ok: false, code: "invalid_payload", message: where.problem };
      if (where.move) { moveWindow(order, win, where.move); moved = `; ${moveNote(where.move, 1)}`; filmMove = where.move; }
      putFilm(win, film, "manual");
    }
    room.windows = [...rows(room.windows), win];
    target = { room, win };
    note = `Добавлено окно «${text(win.name, 120)}» ${sizeOf(win)} в «${text(room.name, 160)}»${moved}`;
  } else {
    const wanted = text(args.window, 120);
    if (!wanted) return { ok: false, code: "invalid_payload", message: "window is required: its id or name (dry_run with op change shows nothing; use replace_crm_project_windows with dry_run to list them)." };
    const pick = findWindow(order, wanted, op === "change" ? "" : roomName);
    if (!pick.hit) return { ok: false, code: "not_found", message: pick.problem || "No such window." };
    target = pick.hit;
    const { room, win } = target;
    if (op === "remove") {
      room.windows = rows(room.windows).filter((item) => item !== win);
      const removed = rows(order.windowsRemoved);
      order.windowsRemoved = [...removed, { at: nowIso, by: open.by, room: text(room.name, 160), roomId: text(room.id, 80), window: structuredClone(win) }].slice(-KEEP_REMOVED);
      note = `Удалено окно «${text(win.name, 120)}» ${sizeOf(win)} из «${text(room.name, 160)}» (сохранено в проекте)`;
    } else {
      const was = sizeOf(win);
      const changes: string[] = [];
      const sizeGiven = ["width_in", "height_in", "width_mm", "height_mm", "qty"].some((key) => given(args, key));
      let dimsChanged = false;
      if (sizeGiven) {
        const read = readRow(
          {
            width_in: given(args, "width_in") ? args.width_in : given(args, "width_mm") ? undefined : (Number(win.width) || 0) / MM_PER_INCH,
            height_in: given(args, "height_in") ? args.height_in : given(args, "height_mm") ? undefined : (Number(win.height) || 0) / MM_PER_INCH,
            width_mm: args.width_mm,
            height_mm: args.height_mm,
            qty: given(args, "qty") ? args.qty : win.qty,
          },
          "window",
        );
        if (!read.row) return { ok: false, code: "invalid_payload", message: read.problem || "Invalid size." };
        dimsChanged = Math.abs((Number(win.width) || 0) - read.row.width) > 0.01 || Math.abs((Number(win.height) || 0) - read.row.height) > 0.01;
        win.width = read.row.width;
        win.height = read.row.height;
        win.qty = read.row.qty;
        // A size given here is a real size: the CRM stops showing the empty «enter size» fields.
        if (win.sizePlaceholder && typeof win.sizePlaceholder === "object") {
          const placeholder = win.sizePlaceholder as Row;
          if (["width_in", "width_mm"].some((key) => given(args, key))) delete placeholder.width;
          if (["height_in", "height_mm"].some((key) => given(args, key))) delete placeholder.height;
          if (!placeholder.width && !placeholder.height) delete win.sizePlaceholder;
        }
        changes.push(`размер ${was} → ${sizeOf(win)}`);
      }
      if (given(args, "type") && text(args.type, 40)) {
        const type = text(args.type, 40);
        if (!KNOWN_TYPES.includes(type)) return { ok: false, code: "invalid_payload", message: `type is one of ${KNOWN_TYPES.join(", ")}.` };
        if (type !== text(win.winType, 40)) dimsChanged = true;
        win.winType = type;
        changes.push(`тип ${type}`);
      }
      // A new count alone keeps the measured panels (the cut); a new size or type lays them out again.
      if (dimsChanged) setPanels(win);
      if (sizeGiven || dimsChanged) {
        if (win.verificationStatus === "VERIFIED" || args.verified === true || args.verified === "true") verify(win);
      }
      if (given(args, "name") && text(args.name, 120)) {
        changes.push(`название «${text(win.name, 120)}» → «${text(args.name, 120)}»`);
        win.name = text(args.name, 120);
      }
      if (side) {
        win.side = side;
        changes.push(side === "out" ? "снаружи" : "изнутри");
      }
      if (film) {
        const where = filmMoveFor(payload, order, win, film);
        if ("problem" in where) return { ok: false, code: "invalid_payload", message: where.problem };
        if (where.move) { moveWindow(order, win, where.move); filmMove = where.move; }
        putFilm(win, film, "manual");
        changes.push(`плёнка ${filmLabel(film)}${where.move ? ` (${moveNote(where.move, 1)})` : ""}`);
      }
      if (roomName && roomKey(roomName) !== roomKey(room.name)) {
        const to = roomFor(roomName);
        room.windows = rows(room.windows).filter((item) => item !== win);
        to.windows = [...rows(to.windows), win];
        changes.push(`перенесено «${text(room.name, 160)}» → «${text(to.name, 160)}»`);
        target = { room: to, win };
      }
      if (!changes.length) return { ok: false, code: "invalid_payload", message: "Nothing to change: give width_in, height_in, qty, type, name, room, film or side." };
      note = `Окно «${text(win.name, 120)}»: ${changes.join(", ")}`;
    }
  }

  const after = windowsTotals(roomsOf(order));
  const detail: Row = {
    op,
    dry_run: dryRun,
    window: target ? windowsListing([{ name: target.room.name, windows: [target.win] }])[0] : null,
    window_id: text(target?.win.id, 80),
    before,
    after,
    film_warning: film && !filmMove && text(film.category, 40) && !fold(scope).includes(fold(film.category).split(" ")[0]) ? `Film category «${text(film.category, 40)}» differs from the project's direction «${scope}».` : undefined,
    moved_to: filmMove ? { direction: filmMove.scope, service: text(filmMove.offering.name, 160), price_per_sqft: Number(filmMove.offering.pricePerSqft) || 0 } : undefined,
  };
  const summary = `${dryRun ? "Dry run, nothing written. " : ""}${note}. Project now ${after.panes} pane(s), ${after.sqft} sq ft.`;
  if (dryRun) return { ok: true, changed: false, order: open.found, client: open.client, detail, summary };
  stamp(order, open.by, input.source, note, now);
  reopenEstimate(order, "Окно изменено через шлюз CRM — расчёт требует повторной проверки", open.by, nowIso);
  return { ok: true, changed: true, payload: withOrder(open), order, client: open.client, detail, summary };
}

// ---------- set_crm_project_film ----------

/** A catalog film on the whole project, a room or listed windows. Pure. */
export function planSetFilm(payload: Row, args: Row, input: { scope: TaskScope; source: string }, now = new Date()): PlanResult {
  const open = openProject(payload, args, input, { windows: true });
  if (!open.ok) return open;
  const { order } = open;
  const pick = findFilm(payload, text(args.film, 160));
  if (!pick.film) return { ok: false, code: "invalid_payload", message: pick.problem || "Unknown film." };
  const film = pick.film;
  const roomName = text(args.room, 160);
  const wantedWindows = list(args.windows);
  let targets: WindowHit[] = [];
  let where = "";
  if (wantedWindows.length) {
    for (const wanted of wantedWindows) {
      const hit = findWindow(order, wanted, roomName);
      if (!hit.hit) return { ok: false, code: "not_found", message: hit.problem || "No such window." };
      if (!targets.some((item) => item.win === hit.hit!.win)) targets.push(hit.hit);
    }
    where = `${targets.length} окн.`;
  } else if (roomName) {
    const room = findRoom(order, roomName);
    if (!room) return { ok: false, code: "not_found", message: `No room «${roomName}» in this project. Rooms: ${roomsOf(order).map((item) => text(item.name, 160)).join(", ") || "none"}.` };
    targets = rows(room.windows).map((win) => ({ room, win }));
    where = `комната «${text(room.name, 160)}»`;
  } else {
    targets = roomsOf(order).flatMap((room) => rows(room.windows).map((win) => ({ room, win })));
    where = "весь проект";
  }
  if (!targets.length) return { ok: false, code: "invalid_payload", message: "There are no windows there yet; add them first." };
  const whole = !wantedWindows.length && !roomName;
  // Every window is checked before any is changed: a film no service of its direction sells changes nothing.
  const moves: FilmMove[] = [];
  for (const { win } of targets) {
    const where = filmMoveFor(payload, order, win, film);
    if ("problem" in where) return { ok: false, code: "invalid_payload", message: where.problem };
    moves.push(where.move);
  }
  const movedBy = new Map<string, { move: NonNullable<FilmMove>; count: number }>();
  targets.forEach(({ win }, index) => {
    const move = moves[index];
    if (move) {
      moveWindow(order, win, move);
      const key = `${move.scope}|${text(move.offering.id, 80)}`;
      movedBy.set(key, { move, count: (movedBy.get(key)?.count || 0) + 1 });
    }
    putFilm(win, film, whole ? "project" : "manual");
  });
  if (whole) {
    const scopes = [...new Set(targets.map(({ win }) => text(win.measureScope, 40) || scopeOf(order)))];
    order.projectFilmByScope = { ...((order.projectFilmByScope as Row | undefined) || {}), ...Object.fromEntries(scopes.map((scope) => [scope, text(film.id, 80)])) };
  }
  const sqft = round2(targets.reduce((sum, { win }) => sum + sqftOf(Number(win.width) || 0, Number(win.height) || 0, Number(win.qty) || 1), 0));
  const movedNotes = [...movedBy.values()].map(({ move, count }) => moveNote(move, count));
  const note = `Плёнка ${filmLabel(film)}: ${where} (${targets.length} размер(ов), ${sqft} кв. фт)${movedNotes.length ? "; " + movedNotes.join("; ") : ""}`;
  const detail: Row = {
    film: { id: text(film.id, 80), label: filmLabel(film) },
    windows: targets.length,
    sqft,
    moved: [...movedBy.values()].map(({ move, count }) => ({ windows: count, direction: move.scope, service: text(move.offering.name, 160), price_per_sqft: Number(move.offering.pricePerSqft) || 0 })),
    dry_run: flag(args.dry_run),
  };
  if (flag(args.dry_run)) return { ok: true, changed: false, order: open.found, client: open.client, detail, summary: `Dry run, nothing written. ${note}.` };
  stamp(order, open.by, input.source, note, now);
  reopenEstimate(order, "Плёнка изменена через шлюз CRM — расчёт требует повторной проверки", open.by, now.toISOString());
  return { ok: true, changed: true, payload: withOrder(open), order, client: open.client, detail, summary: `${note}.` };
}

// ---------- create_crm_proposal / update_crm_proposal ----------

const proposalLocked = (prop: Row) => Boolean(prop.lockedSnapshot) || LOCKED_PROPOSAL.includes(text(prop.status, 40));
const proposalShared = (prop: Row) => text(prop.status, 40) !== "Cancelled" && (proposalLocked(prop) || (Boolean(text(prop.status, 40)) && text(prop.status, 40) !== "Draft"));

function defaultSelections(order: Row): Row {
  const picked = Number(order.depositPercent);
  const selections: Row = {
    rooms: {},
    windows: {},
    products: {},
    services: {},
    paymentMode: text(order.paymentTerms, 40) === "after_completion" ? "after_completion" : `pct${[10, 50].includes(picked) ? picked : 50}`,
    customDeposit: null,
    signature: "",
    drawnSignature: "",
    agreements: { scope: false, payment: false, warranty: false, installation: false },
  };
  for (const room of roomsOf(order)) {
    (selections.rooms as Row)[text(room.id, 80)] = true;
    for (const win of rows(room.windows)) {
      (selections.windows as Row)[text(win.id, 80)] = true;
      (selections.products as Row)[text(win.id, 80)] = text(win.catalogId, 80);
    }
  }
  return selections;
}

/** A КП draft made or changed. Pure. */
export function planProposal(payload: Row, args: Row, input: { scope: TaskScope; source: string }, mode: "create" | "update", now = new Date()): PlanResult {
  const open = openProject(payload, args, input, { windows: false });
  if (!open.ok) return open;
  const { order } = open;
  if (!roomsOf(order).some((room) => rows(room.windows).length)) {
    return { ok: false, code: "invalid_payload", message: "The project has no windows yet; put them in first (replace_crm_project_windows or edit_crm_project_window)." };
  }
  const proposals = rows(payload.proposals);
  const mine = proposals
    .filter((prop) => text(prop.orderId, 80) === text(open.found.id, 80) && text(prop.status, 40) !== "Cancelled")
    .sort((a, b) => (Number(b.version) || 1) - (Number(a.version) || 1) || Date.parse(text(b.createdAt, 40) || "0") - Date.parse(text(a.createdAt, 40) || "0"));
  const latest = mine[0];
  let prop: Row;
  if (mode === "update") {
    if (!latest) return { ok: false, code: "not_found", message: "This project has no КП yet; create_crm_proposal makes one." };
    if (proposalLocked(latest)) return { ok: false, code: "forbidden", message: `КП v${Number(latest.version) || 1} is signed or paid («${text(latest.status, 40)}»); it is not changed. A new version is made in the CRM.` };
    if (proposalShared(latest)) return { ok: false, code: "forbidden", message: `The client already has КП v${Number(latest.version) || 1} («${text(latest.status, 40)}»); create_crm_proposal makes a new version instead.` };
    prop = structuredClone(latest);
  } else {
    if (latest && proposalLocked(latest)) {
      return { ok: false, code: "forbidden", message: `КП v${Number(latest.version) || 1} is already signed or paid («${text(latest.status, 40)}»); a new version after signing is made in the CRM.` };
    }
    prop = {
      id: "pp_" + uid(),
      token: "pp_" + uid() + uid(),
      orderId: text(open.found.id, 80),
      version: latest ? (Number(latest.version) || 1) + 1 : 1,
      previousProposalId: latest ? text(latest.id, 80) || null : null,
      status: "Draft",
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 14 * 86_400_000).toISOString(),
      taxPct: 0,
      discount: 0,
      selections: defaultSelections(order),
      createdVia: `ai_gateway:${input.source}`,
    };
  }
  const selections: Row = prop.selections && typeof prop.selections === "object" ? (prop.selections as Row) : defaultSelections(order);
  for (const key of ["rooms", "windows", "products", "services", "agreements"]) {
    if (!selections[key] || typeof selections[key] !== "object") selections[key] = {};
  }
  const defaults = defaultSelections(order);
  for (const key of ["rooms", "windows", "products"]) {
    for (const [id, value] of Object.entries(defaults[key] as Row)) if ((selections[key] as Row)[id] === undefined) (selections[key] as Row)[id] = value;
  }
  prop.selections = selections;
  const changes: string[] = [];

  const roomSet = (names: string[], value: boolean) => {
    for (const name of names) {
      const room = findRoom(order, name);
      if (!room) return `No room «${name}» in this project. Rooms: ${roomsOf(order).map((item) => text(item.name, 160)).join(", ")}.`;
      (selections.rooms as Row)[text(room.id, 80)] = value;
      changes.push(`${value ? "в КП" : "без"} комнаты «${text(room.name, 160)}»`);
    }
    return "";
  };
  const windowSet = (names: string[], value: boolean) => {
    for (const name of names) {
      const hit = findWindow(order, name);
      if (!hit.hit) return hit.problem || "No such window.";
      (selections.windows as Row)[text(hit.hit.win.id, 80)] = value;
      if (value) (selections.rooms as Row)[text(hit.hit.room.id, 80)] = true;
      changes.push(`${value ? "в КП" : "без"} окна «${text(hit.hit.win.name, 120)}»`);
    }
    return "";
  };
  const problem =
    roomSet(list(args.include_rooms), true) || roomSet(list(args.exclude_rooms), false) || windowSet(list(args.include_windows), true) || windowSet(list(args.exclude_windows), false);
  if (problem) return { ok: false, code: "invalid_payload", message: problem };

  if (given(args, "film") && text(args.film, 160)) {
    const pick = findFilm(payload, text(args.film, 160));
    if (!pick.film) return { ok: false, code: "invalid_payload", message: pick.problem || "Unknown film." };
    for (const room of roomsOf(order)) for (const win of rows(room.windows)) (selections.products as Row)[text(win.id, 80)] = text(pick.film.id, 80);
    changes.push(`плёнка в КП ${filmLabel(pick.film)}`);
  }
  for (const [index, raw] of rows(args.window_films).entries()) {
    const hit = findWindow(order, text(raw.window, 120));
    if (!hit.hit) return { ok: false, code: "not_found", message: `window_films[${index}]: ${hit.problem}` };
    const pick = findFilm(payload, text(raw.film, 160));
    if (!pick.film) return { ok: false, code: "invalid_payload", message: `window_films[${index}]: ${pick.problem}` };
    (selections.products as Row)[text(hit.hit.win.id, 80)] = text(pick.film.id, 80);
    changes.push(`«${text(hit.hit.win.name, 120)}»: ${filmLabel(pick.film)}`);
  }

  if (given(args, "payment") && text(args.payment, 40)) {
    const paymentMode = PAYMENT_MODES[text(args.payment, 40)];
    if (!paymentMode) return { ok: false, code: "invalid_payload", message: `payment is one of ${Object.keys(PAYMENT_MODES).join(", ")}.` };
    selections.paymentMode = paymentMode;
    changes.push(`оплата ${text(args.payment, 40)}`);
  }
  if (given(args, "custom_deposit")) {
    const amount = num(args.custom_deposit);
    if (!(amount >= 0) || amount > 1_000_000) return { ok: false, code: "invalid_payload", message: "custom_deposit is an amount in dollars, 0 or more." };
    selections.customDeposit = round2(amount);
    if (!given(args, "payment")) selections.paymentMode = "custom";
    changes.push(`аванс $${round2(amount)}`);
  }
  if (selections.paymentMode === "custom" && !(num(selections.customDeposit) >= 0)) {
    return { ok: false, code: "invalid_payload", message: "payment custom needs custom_deposit (dollars)." };
  }
  if (given(args, "expires_days")) {
    const days = num(args.expires_days);
    if (!Number.isInteger(days) || days < 1 || days > 90) return { ok: false, code: "invalid_payload", message: "expires_days is a whole number from 1 to 90." };
    prop.expiresAt = new Date(now.getTime() + days * 86_400_000).toISOString();
    changes.push(`действует ${days} дн.`);
  }
  if (given(args, "hide_sizes")) {
    const hide = flag(args.hide_sizes);
    order.kpHideSizes = hide;
    changes.push(hide ? "размеры скрыты" : "размеры показаны");
  }

  // What is in the КП: rooms and windows still included, and their glass.
  const included = roomsOf(order)
    .filter((room) => (selections.rooms as Row)[text(room.id, 80)] !== false)
    .map((room): Row => ({ ...room, windows: rows(room.windows).filter((win) => (selections.windows as Row)[text(win.id, 80)] !== false) }))
    .filter((room) => rows(room.windows).length);
  if (!included.length) return { ok: false, code: "invalid_payload", message: "Every window is left out; the КП needs at least one." };
  const settings = payload.settings && typeof payload.settings === "object" ? (payload.settings as Row) : {};
  const catalog = rows(settings.catalog);
  const filmName = (id: unknown) => {
    const film = catalog.find((item) => text(item.id, 80) === text(id, 80));
    return film ? filmLabel(film) : "";
  };
  const noFilm = included.flatMap((room) => rows(room.windows)).filter((win) => !text((selections.products as Row)[text(win.id, 80)], 80)).map((win) => text(win.name, 120));
  const totals = windowsTotals(included);
  const detail: Row = {
    proposal_id: text(prop.id, 80),
    version: Number(prop.version) || 1,
    status: text(prop.status, 40) || "Draft",
    expires_at: text(prop.expiresAt, 40),
    payment: PAYMENT_NAMES[text(selections.paymentMode, 40)] || text(selections.paymentMode, 40),
    custom_deposit: selections.paymentMode === "custom" ? selections.customDeposit : undefined,
    hide_sizes: order.kpHideSizes === true,
    included: totals,
    rooms: included.map((room) => ({
      room: text(room.name, 160),
      windows: rows(room.windows).map((win) => ({
        name: text(win.name, 120),
        width_in: round2((Number(win.width) || 0) / MM_PER_INCH),
        height_in: round2((Number(win.height) || 0) / MM_PER_INCH),
        qty: Number(win.qty) || 1,
        film: filmName((selections.products as Row)[text(win.id, 80)]),
      })),
    })),
    windows_without_film: noFilm,
    next: "Prices are counted in the CRM from the catalog. publish_crm_proposal publishes this КП and gives the client link; a calculation that is not confirmed yet is confirmed there by its total. Nothing was sent to the client.",
    estimate_confirmed: Boolean(order.projectEstimateApprovedAt),
    dry_run: flag(args.dry_run),
  };
  const head = mode === "create" ? `КП v${detail.version} (черновик) создано` : `КП v${detail.version} (черновик) изменено`;
  const note = `${head}: ${totals.panes} стёкол, ${totals.sqft} кв. фт${changes.length ? "; " + changes.join(", ") : ""}`;
  const summary = `${flag(args.dry_run) ? "Dry run, nothing written. " : ""}${note}.${noFilm.length ? ` No film yet on: ${noFilm.slice(0, 10).join(", ")}.` : ""}`;
  if (flag(args.dry_run)) return { ok: true, changed: false, order: open.found, client: open.client, detail, summary };
  if (mode === "update" && !changes.length) return { ok: false, code: "invalid_payload", message: "Nothing to change: give rooms or windows to include or exclude, film, window_films, payment, custom_deposit, hide_sizes or expires_days." };
  prop.updatedAt = now.toISOString();
  stamp(order, open.by, input.source, note, now);
  const nextProposals = mode === "create" ? [...proposals, prop] : proposals.map((item) => (item === latest ? prop : item));
  return { ok: true, changed: true, payload: withOrder(open, { proposals: nextProposals }), order, client: open.client, detail, summary };
}

// ---------- writing ----------

export type ManagerResult =
  | { ok: true; changed: boolean; summary: string; detail: Row; project: ReturnType<typeof legacyProjectSummary> }
  | Fail;

export async function commit(plan: (payload: Row) => PlanResult, input: Input): Promise<ManagerResult> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const workspace = await readWorkspace();
    if (!workspace) return { ok: false, code: "workspace_not_initialized", message: "CRM workspace is not initialized." };
    const result = plan(workspace.payload);
    if (!result.ok) return result;
    const done = { ok: true as const, changed: result.changed, summary: result.summary, detail: result.detail, project: legacyProjectSummary(result.order, result.client, false) };
    if (!result.changed || !result.payload) return done;
    const updated = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id: WORKSPACE_ID, revision: workspace.revision },
      data: { payload: result.payload as Prisma.InputJsonValue, revision: { increment: 1 }, updated_by: input.actorUserId },
    });
    if (updated.count === 1) return done;
    // Someone saved in between: read again and plan again.
  }
  return { ok: false, code: "revision_conflict", message: "CRM data kept changing; try again." };
}

export const editCrmProjectWindow = (args: Row, input: Input) => commit((payload) => planEditWindow(payload, args, input), input);
export const setCrmProjectFilm = (args: Row, input: Input) => commit((payload) => planSetFilm(payload, args, input), input);
export const createCrmProposal = (args: Row, input: Input) => commit((payload) => planProposal(payload, args, input, "create"), input);
export const updateCrmProposal = (args: Row, input: Input) => commit((payload) => planProposal(payload, args, input, "update"), input);
