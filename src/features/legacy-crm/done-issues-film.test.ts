import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-04: «я жму готово, карточка должна сразу учитывать все параметры расхода… расход
// материала по данной плёнке… Если этой плёнки нету на складе, должно в склад приходить информация,
// чтобы я это приход делал… исходя даты монтажа».
const stages = readFileSync(join(process.cwd(), "private/legacy/production-stages.js"), "utf8");
const html = readFileSync(join(process.cwd(), "private/legacy/rolanpro-crm-cloud.html"), "utf8");

function fn(src: string, name: string) {
  const start = src.indexOf(`function ${name}(`);
  const end = src.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start, name);
  return src.slice(start, end + 3);
}

function world(rolls: any[], rows: any[]) {
  const movements: any[] = [];
  const requests: any[] = [];
  const catalog: Record<string, any> = { f1: { id: "f1", costPerSqft: 2 }, f2: { id: "f2", costPerSqft: 3 } };
  const ctx: any = {
    state: { currentUserId: "owner" },
    db: { users: [{ id: "owner", role: "owner" }, { id: "owner2", role: "owner" }, { id: "m1", role: "manager" }], notifications: [] as any[] },
    uid: (() => { let n = 0; return () => `n${++n}`; })(),
    movements, requests,
    getCatalogItem: (id: string) => catalog[id] || null,
    inventoryByCatalogId: (id: string) => rolls.filter((roll) => roll.catalogId === id),
    mm2_to_sqft: (mm2: number) => (mm2 / 1_000_000) * 10.7639,
    rollWidthToMm: (value: unknown) => {
      const n = Number(value);
      if (!Number.isFinite(n) || n <= 0) return 0;
      if (n < 4) return Math.round(n * 1000);
      if (n >= 8 && n <= 120) return Math.round(n * 25.4);
      return Math.round(n);
    },
    catalogLabel: (item: any) => item?.id || "",
    recordInventoryMovement: (data: any) => movements.push({ at: "now", ...data }),
    historyRows: () => rows,
    historyFilmUse: () => Object.fromEntries(rows.map((row) => [row.key, { sqft: row.sqft }])),
    activeProjectFilmPurchaseRequest: (orderId: string, catId: string) => requests.find((r) => r.orderId === orderId && r.itemId === catId && r.status !== "received") || null,
    createManualFilmDraft: (o: any, item: any, sqft: number, opts: any) => {
      const request = { id: `pr${requests.length + 1}`, number: `PUR-${requests.length + 1}`, orderId: o.id, itemId: item.id, sqft, note: opts.note, status: "draft", neededBy: "" };
      requests.push(request);
      return request;
    },
  };
  vm.createContext(ctx);
  for (const name of ["historyDateValue", "historyTakeFilmFromRolls", "historyFilmMaterialCost", "historyFilmName", "historyNotifyFilmShortage", "historyIssueFilm", "historyIssueFilmShortage"]) vm.runInContext(fn(stages, name), ctx);
  return ctx;
}

test("«Готово» writes the film off the warehouse on the installation date, once", () => {
  // 1524 mm roll: 16.40 sq ft per metre; 30 m bought for $600.
  const roll = { id: "r1", catalogId: "f1", widthMm: 1524, remainingLengthM: 30, originalLengthM: 30, costTotal: 600, dateReceived: "2026-10-01" };
  const ctx = world([roll], [{ key: "l1", catalogId: "f1", sqft: 164 }]);
  const o: any = { id: "o1" };
  const result = ctx.historyIssueFilm(o, "2026-11-20");
  assert.equal(result.shortages.length, 0);
  assert.equal(ctx.movements.length, 1);
  assert.equal(ctx.movements[0].direction, "issue");
  assert.equal(ctx.movements[0].at, "2026-11-20T12:00:00.000Z");
  assert.ok(Math.abs(roll.remainingLengthM - 20) < 0.01, `left ${roll.remainingLengthM}`);
  assert.ok(Math.abs(o._inventoryMaterialCost - 200) < 0.5, `cost ${o._inventoryMaterialCost}`);
  assert.equal(o._inventoryDeducted, true);
  assert.equal(ctx.historyIssueFilm(o, "2026-11-20"), null, "a second press takes nothing");
  assert.equal(ctx.movements.length, 1);
});

test("film the warehouse lacks becomes a purchase draft for the project, needed by the install date", () => {
  const ctx = world([], [{ key: "l1", catalogId: "f2", sqft: 100 }]);
  const o: any = { id: "o1" };
  const result = ctx.historyIssueFilm(o, "2026-11-20");
  assert.equal(result.shortages.length, 1);
  assert.equal(ctx.requests.length, 1);
  assert.equal(ctx.requests[0].neededBy, "2026-11-20");
  assert.match(ctx.requests[0].note, /Монтаж 2026-11-20/);
  // Until the purchase arrives, the profit counts the film at its purchase price.
  assert.equal(o._inventoryMaterialCost, 300);
  // Owner, 2026-12-18: «если на складе нет плёнки, только мне приходит уведомление». The one who pressed is not told.
  const notices = ctx.db.notifications;
  assert.equal(notices.length, 1);
  assert.equal(notices[0].userId, "owner2");
  assert.equal(notices[0].kind, "film_shortage");
  assert.match(notices[0].body, /f2 — 100 sq ft/);
});

test("an owner already told at the manager's handover is not told again at the write-off", () => {
  const ctx = world([], [{ key: "l1", catalogId: "f2", sqft: 100 }]);
  const o: any = { id: "o1", _historyShortageNotifiedAt: "2026-12-18T10:00:00.000Z" };
  assert.equal(ctx.historyIssueFilm(o, "2026-11-20").shortages.length, 1);
  assert.equal(ctx.db.notifications.length, 0);
});

test("when that purchase is received, its film is written off the project on the install date", () => {
  const rolls: any[] = [];
  const ctx = world(rolls, [{ key: "l1", catalogId: "f2", sqft: 82 }]);
  const o: any = { id: "o1" };
  ctx.historyIssueFilm(o, "2026-11-20");
  rolls.push({ id: "r9", catalogId: "f2", widthMm: 1524, remainingLengthM: 30, originalLengthM: 30, costTotal: 900, dateReceived: "2026-12-04" });
  ctx.historyIssueFilmShortage(o, ctx.requests[0]);
  assert.equal(ctx.movements.length, 1);
  assert.equal(ctx.movements[0].at, "2026-11-20T12:00:00.000Z");
  assert.ok(o._historyFilmShortages[0].issuedAt);
  assert.ok(Math.abs(rolls[0].remainingLengthM - 25) < 0.01);
  assert.ok(Math.abs(o._inventoryMaterialCost - 150) < 0.5, `cost ${o._inventoryMaterialCost}`);
});

test("every way of closing a finished project takes its film; a received purchase finishes the write-off", () => {
  assert.match(fn(stages, "historyFinish"), /historyIssueFilm\(o, range\.endDate\);/);
  assert.match(fn(stages, "historyCloseDraft"), /const closed = getOrder\(oid\);\n    if \(closed && historyIssueFilm\(closed, range\.endDate\)\) save\(\);/);
  assert.match(fn(stages, "historyMarkDone"), /historyIssueFilm\(o, projectQuickDateRange\(o\)\.endDate\);/);
  assert.match(stages, /if \(historyIssueFilm\(current, lastDate\)\) save\(\);/);
  assert.match(html, /historyIssueFilm\(o, range\.endDate\)\) save\(\);\n  closeModal\(\); openOrder\(oid\);/);
  assert.match(html, /historyIssueFilmShortage\(getOrder\(request\.orderId\), request\);/);
});
