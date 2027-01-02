import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";

import { canonicalFilmCategory } from "@/features/legacy-crm/service-solutions";
import { reserveRollCode, rollCodePeriod } from "@/features/warehouse/roll-codes";
import { prisma } from "@/lib/db";

import { plainText, teamOf } from "./crm-tasks";
import { readWorkspace } from "./legacy-workspace";

/**
 * A supplier's invoice received into the working CRM's warehouse from the gateway (Claude, ChatGPT).
 *
 * Owner, 2026-12-17: «связка … должна по команде сама создавать проекты и вносить данные, включая склад».
 * Each roll of the invoice is taken in exactly as «Склад → Принять рулон» does it: the film is found in the
 * catalog (or added to it), the roll gets its own code from the same server counter, and three records are
 * written — the roll (`db.inventory`), its movement (`db.inventoryMovements`) and the warehouse receipt that
 * Finance shows as a purchase (`db.warehouseReceipts`). Owner, 2026-11-13: the purchase price lives in the
 * receipt, so tax and fees of the invoice are spread over its rolls by their price — the rolls carry what
 * was really paid. The same supplier invoice is never received twice. Nothing is paid, deleted or repriced.
 */

type Row = Record<string, unknown>;

const WORKSPACE_ID = "primary";
const MAX_ATTEMPTS = 4;
const SQFT_PER_M2 = 10.7639104;
const MAX_ROLLS = 50;
/** The invoice total may differ from the sum of its parts by a cent or two of the supplier's rounding. */
const TOTAL_TOLERANCE = 0.1;

const CATEGORY_TITLES: Record<string, string> = {
  solar: "Солнцезащитная",
  smart: "Смарт",
  protective: "Защитная",
  decorative: "Декоративная",
  privacy: "Приватная",
};

const text = (value: unknown, max = 200) => (typeof value === "string" ? value.trim().slice(0, max) : typeof value === "number" ? String(value) : "");
const num = (value: unknown) => {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value.replace(/[$,\s]/g, "")) : NaN;
  return Number.isFinite(parsed) ? parsed : NaN;
};
const rows = (value: unknown): Row[] =>
  Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
const same = (a: unknown, b: unknown) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
const cents = (value: number) => Math.round(value * 100) / 100;
const id = (prefix: string) => `${prefix}${Math.random().toString(36).slice(2, 10)}`;

export type ReceiptLine = {
  brand: string;
  film: string;
  shortName: string;
  category: string;
  widthMm: number;
  lengthM: number;
  rolls: number;
  unitPrice: number;
  lot: string;
};

export type ParsedReceipt = {
  supplier: string;
  invoice: string;
  date: string;
  lines: ReceiptLine[];
  subtotal: number;
  tax: number;
  fee: number;
  shipping: number;
  /** What was paid for the invoice, spread over its rolls. */
  total: number;
  rollCount: number;
};

/** «2026-12-17» or today. */
function receiptDate(value: string, now: Date) {
  if (!value) return now.toISOString().slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : value;
}

/** The invoice as the warehouse needs it, or what is wrong with it. */
export function parseStockReceipt(args: Row, now = new Date()): { ok: true; receipt: ParsedReceipt } | { ok: false; message: string } {
  const supplier = plainText(text(args.supplier, 120));
  if (!supplier) return { ok: false, message: "supplier is required." };
  const invoice = plainText(text(args.invoice_number, 80));
  if (!invoice) return { ok: false, message: "invoice_number is required: the same invoice is received only once." };
  const date = receiptDate(text(args.date, 20), now);
  if (!date) return { ok: false, message: "date must be YYYY-MM-DD." };
  const input = rows(args.lines);
  if (!input.length) return { ok: false, message: "lines are required: one per film of the invoice." };

  const lines: ReceiptLine[] = [];
  for (const [index, line] of input.entries()) {
    const where = `lines[${index}]`;
    const film = plainText(text(line.film, 160));
    if (!film) return { ok: false, message: `${where}.film is required (the film's full name).` };
    const category = canonicalFilmCategory(text(line.category, 40));
    if (!CATEGORY_TITLES[category]) return { ok: false, message: `${where}.category must be one of: ${Object.keys(CATEGORY_TITLES).join(", ")}.` };
    const widthMm = Number.isFinite(num(line.width_mm)) ? Math.round(num(line.width_mm)) : Math.round(num(line.width_in) * 25.4);
    if (!(widthMm >= 100 && widthMm <= 3000)) return { ok: false, message: `${where}: give width_in (e.g. 60) or width_mm (e.g. 1524).` };
    const lengthM = Number.isFinite(num(line.length_m)) ? cents(num(line.length_m)) : cents(num(line.length_ft) * 0.3048);
    if (!(lengthM > 0 && lengthM <= 1000)) return { ok: false, message: `${where}: give length_ft (e.g. 100) or length_m (e.g. 30.48).` };
    const rolls = Number.isFinite(num(line.rolls)) ? num(line.rolls) : 1;
    if (!Number.isInteger(rolls) || rolls < 1 || rolls > MAX_ROLLS) return { ok: false, message: `${where}.rolls must be a whole number from 1 to ${MAX_ROLLS}.` };
    const unitPrice = cents(num(line.unit_price));
    if (!(unitPrice > 0)) return { ok: false, message: `${where}.unit_price is required: the price of one roll.` };
    lines.push({
      brand: plainText(text(line.brand, 80)) || supplier,
      film,
      shortName: plainText(text(line.short_name, 40)),
      category,
      widthMm,
      lengthM,
      rolls,
      unitPrice,
      lot: plainText(text(line.lot, 60)),
    });
  }
  const rollCount = lines.reduce((sum, line) => sum + line.rolls, 0);
  if (rollCount > MAX_ROLLS) return { ok: false, message: `One invoice takes at most ${MAX_ROLLS} rolls.` };

  const extra = (key: string) => (args[key] === undefined || args[key] === null || args[key] === "" ? 0 : num(args[key]));
  const tax = extra("tax");
  const fee = extra("fee");
  const shipping = extra("shipping");
  if (![tax, fee, shipping].every((value) => value >= 0)) return { ok: false, message: "tax, fee and shipping must be zero or more." };
  const subtotal = cents(lines.reduce((sum, line) => sum + line.unitPrice * line.rolls, 0));
  const computed = cents(subtotal + tax + fee + shipping);
  const stated = args.total === undefined || args.total === null || args.total === "" ? computed : cents(num(args.total));
  if (!(stated > 0)) return { ok: false, message: "total must be the invoice total." };
  if (Math.abs(stated - computed) > TOTAL_TOLERANCE) {
    return { ok: false, message: `The invoice does not add up: rolls ${subtotal.toFixed(2)} + tax ${tax.toFixed(2)} + fee ${fee.toFixed(2)} + shipping ${shipping.toFixed(2)} = ${computed.toFixed(2)}, total says ${stated.toFixed(2)}.` };
  }
  return { ok: true, receipt: { supplier, invoice, date, lines, subtotal, tax: cents(tax), fee: cents(fee), shipping: cents(shipping), total: stated, rollCount } };
}

/** Each roll's real cost: its price plus its share of tax, fees and shipping. The costs add up to the total paid. */
export function rollCosts(receipt: Pick<ParsedReceipt, "lines" | "subtotal" | "total">) {
  const prices = receipt.lines.flatMap((line) => Array.from({ length: line.rolls }, () => line.unitPrice));
  const costs = prices.map((price) => cents(price * (receipt.total / receipt.subtotal)));
  const drift = cents(receipt.total - costs.reduce((sum, cost) => sum + cost, 0));
  if (costs.length) costs[costs.length - 1] = cents(costs[costs.length - 1] + drift);
  return costs;
}

/** Roll width as millimetres. Inches (8–120) and metres (under 4) convert; millimetres stay. */
export function rollWidthToMm(value: number) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (n < 4) return Math.round(n * 1000);
  if (n >= 8 && n <= 120) return Math.round(n * 25.4);
  return Math.round(n);
}

/** Purchase price per sq ft of a roll: roll price / roll area (as the warehouse page counts it). */
export function rollCostPerSqft(costTotal: number, lengthM: number, widthMm: number) {
  const area = ((rollWidthToMm(widthMm) * lengthM * 1000) / 1_000_000) * SQFT_PER_M2;
  return area > 0 && costTotal > 0 ? costTotal / area : 0;
}

/** The highest roll number of the month already in the CRM, so the server counter never repeats one. */
export function seenRollMax(payload: Row, date: string) {
  const period = rollCodePeriod(date);
  return rows(payload.inventory).reduce((max, roll) => {
    const match = new RegExp(`^RP-${period}-(\\d+)$`).exec(text(roll.rollCode, 40));
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
}

export function findVendor(payload: Row, supplier: string) {
  const vendors = rows(payload.vendors).filter((vendor) => text(vendor.name, 120));
  const exact = vendors.find((vendor) => same(vendor.name, supplier));
  if (exact) return exact;
  const want = supplier.toLowerCase();
  const partial = vendors.filter((vendor) => {
    const name = text(vendor.name, 120).toLowerCase();
    return name.includes(want) || want.includes(name);
  });
  return partial.length === 1 ? partial[0] : null;
}

/** Rolls already received for this supplier invoice. */
export function receivedBefore(payload: Row, supplier: string, invoice: string) {
  // A supplier the CRM does not know yet has received nothing; a receipt with no supplier is someone else's.
  const vendor = findVendor(payload, supplier);
  if (!vendor) return [];
  return rows(payload.warehouseReceipts).filter((receipt) => same(receipt.reference, invoice) && text(receipt.vendorId, 80) === text(vendor.id, 80));
}

function catalogLabel(item: Row) {
  return [...new Set([text(item.filmCategory, 60) || CATEGORY_TITLES[canonicalFilmCategory(item.category)] || "", text(item.fullName, 160) || text(item.productName, 160) || text(item.model, 160), text(item.shortName, 40)].filter(Boolean))].join(" · ");
}

/** A shared family label is not a film model. Never choose the first tint in a range. */
export function stockReceiptCatalogMatches(catalog: Row[], line: ReceiptLine): Row[] {
  const family = catalog.filter(item => item.archived !== true &&
    canonicalFilmCategory(item.category) === line.category && same(item.brand, line.brand) &&
    [item.model, item.productName, item.fullName].some(value => same(value, line.film)));
  if (!line.shortName) return family;
  const normalizeCode = (v: unknown) => text(v, 100).toLowerCase().replace(/[\s-]+/g, "");
  const want = normalizeCode(line.shortName);
  return family.filter(item => [item.shortName, item.modelCode, item.model].some(v => normalizeCode(v) === want));
}

export type ReceivedRoll = { roll_code: string; film: string; width_mm: number; length_m: number; cost: number; cost_per_sqft: number };

/**
 * The workspace with the invoice received: one roll, movement and receipt per roll, the supplier and new
 * films added when the CRM did not have them. `codes` are reserved roll codes, one per roll, in order.
 */
export function applyStockReceipt(payload: Row, receipt: ParsedReceipt, codes: string[], meta: { createdBy: string | null; source: string }, now = new Date()) {
  if (codes.length !== receipt.rollCount) throw new Error("One roll code is needed for every roll.");
  const next = structuredClone(payload) as Row;
  const at = now.toISOString();
  const via = `ai_gateway_${meta.source}`;
  next.vendors = rows(next.vendors);
  next.inventory = rows(next.inventory);
  next.inventoryMovements = rows(next.inventoryMovements);
  next.warehouseReceipts = rows(next.warehouseReceipts);
  const settings = (next.settings && typeof next.settings === "object" ? next.settings : {}) as Row;
  next.settings = settings;
  settings.catalog = rows(settings.catalog);

  let vendor = findVendor(next, receipt.supplier);
  const vendorAdded = !vendor;
  if (!vendor) {
    vendor = { id: id("v_"), name: receipt.supplier, active: true, contact: "", requestHistory: [], categories: [...new Set(receipt.lines.map((line) => line.category))], addedVia: via, addedAt: at };
    (next.vendors as Row[]).push(vendor);
  }
  const vendorId = text(vendor.id, 80);

  const costs = rollCosts(receipt);
  const filmsAdded: string[] = [];
  const received: ReceivedRoll[] = [];
  let index = 0;
  for (const line of receipt.lines) {
    const catalog = settings.catalog as Row[];
    const matches = stockReceiptCatalogMatches(catalog, line);
    if (matches.length > 1) throw new Error("Ambiguous film model: supply its exact model or unique short code.");
    let film = matches[0];
    if (!film) {
      film = {
        id: id("film_"), brand: line.brand, model: [line.film, line.shortName].filter(Boolean).join(" "), fullName: line.film, shortName: line.shortName,
        productName: line.film, modelCode: line.shortName, filmCategory: "", category: line.category, retailPerSqft: 0, vendorId,
        addedManuallyBy: meta.createdBy, addedManuallyAt: at, addedVia: via,
      };
      catalog.push(film);
      filmsAdded.push(`${line.brand} ${line.film}`);
    } else if (film.pendingPurchase) {
      film.pendingPurchase = false;
    }
    const filmId = text(film.id, 80);
    const itemName = catalogLabel(film);
    for (let n = 0; n < line.rolls; n += 1, index += 1) {
      const rollCode = codes[index];
      const cost = costs[index];
      const perSqft = rollCostPerSqft(cost, line.lengthM, line.widthMm);
      const roll: Row = {
        id: id("inv_"), catalogId: filmId, lotNumber: line.lot, widthMm: line.widthMm, originalLengthM: line.lengthM, remainingLengthM: line.lengthM,
        costTotal: cost, vendorId, dateReceived: receipt.date, location: "Warehouse", rollCode, qrCode: rollCode, costPerSqft: perSqft,
        status: "available", _consumed: [], receivedVia: via,
      };
      (next.inventory as Row[]).push(roll);
      (next.inventoryMovements as Row[]).unshift({
        id: id("mov_"), at, createdBy: meta.createdBy, kind: "film", itemId: roll.id, itemName, direction: "receipt", qty: line.lengthM, unit: "м",
        vendorId, purchaseRequestId: null, orderId: null, reason: `Приход рулона ${rollCode}`,
      });
      (next.warehouseReceipts as Row[]).unshift({
        id: id("receipt_"), createdAt: at, createdBy: meta.createdBy, kind: "film", inventoryId: roll.id, itemId: roll.id, itemName, qty: 1, unit: "рулон",
        unitCost: cost, total: cost, vendorId, accountId: "fin_unallocated", date: receipt.date, reference: receipt.invoice,
        note: `Счёт ${receipt.invoice}: цена рулона ${line.unitPrice.toFixed(2)} + доля налога и сборов`, source: via,
      });
      received.push({ roll_code: rollCode, film: `${line.brand} ${line.film}`, width_mm: line.widthMm, length_m: line.lengthM, cost, cost_per_sqft: cents(perSqft) });
    }
  }
  return { next, received, vendor: { id: vendorId, name: text(vendor.name, 120), added: vendorAdded }, filmsAdded };
}

export type StockReceiptResult =
  | {
      ok: true;
      added: boolean;
      supplier: string;
      invoice_number: string;
      date: string;
      subtotal: number;
      tax: number;
      fee: number;
      shipping: number;
      total: number;
      rolls: ReceivedRoll[];
      supplier_added: boolean;
      films_added: string[];
    }
  | { ok: false; code: string; message: string };

/** Rolls of an invoice already in the warehouse, as the gateway reports them. */
function earlierRolls(payload: Row, receipts: Row[]): ReceivedRoll[] {
  const inventory = rows(payload.inventory);
  return receipts.map((receipt) => {
    const roll = inventory.find((item) => item.id === receipt.inventoryId);
    return {
      roll_code: text(roll?.rollCode, 40),
      film: text(receipt.itemName, 200),
      width_mm: Number(roll?.widthMm) || 0,
      length_m: Number(roll?.originalLengthM) || 0,
      cost: Number(receipt.total) || 0,
      cost_per_sqft: cents(Number(roll?.costPerSqft) || 0),
    };
  });
}

/**
 * Receive a supplier invoice. Owner, 2026-11-27: film is bought by the owner himself, so only the owner's key
 * does this (`scope` null); a manager's key gets «forbidden».
 */
export async function addStockReceipt(args: Row, input: { actorUserId: string; scope: string[] | null; source: string }): Promise<StockReceiptResult> {
  if (input.scope) return { ok: false, code: "forbidden", message: "Stock receipts are recorded by the owner's key only." };
  const parsed = parseStockReceipt(args);
  if (!parsed.ok) return { ok: false, code: "invalid_payload", message: parsed.message };
  const receipt = parsed.receipt;
  const codes: string[] = [];
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const workspace = await readWorkspace();
    if (!workspace) return { ok: false, code: "workspace_not_initialized", message: "CRM workspace is not initialized." };
    const payload = workspace.payload;
    const before = receivedBefore(payload, receipt.supplier, receipt.invoice);
    const summary = { supplier: receipt.supplier, invoice_number: receipt.invoice, date: receipt.date, subtotal: receipt.subtotal, tax: receipt.tax, fee: receipt.fee, shipping: receipt.shipping, total: receipt.total };
    if (before.length) {
      return { ok: true, added: false, ...summary, rolls: earlierRolls(payload, before), supplier_added: false, films_added: [] };
    }
    const catalog = rows((payload.settings as Row | undefined)?.catalog);
    for (const line of receipt.lines) {
      const matches = stockReceiptCatalogMatches(catalog, line);
      if (matches.length > 1) return {ok:false,code:"ambiguous_film",message:"Several films match this model; identify an exact short code."};
      if (!matches.length && line.shortName && stockReceiptCatalogMatches(catalog,{...line,shortName:""}).length) return {ok:false,code:"unknown_film_variant",message:"The family exists but the supplied model code does not match; verify the catalog before receiving."};
    }
    // Codes come from the same server counter as «Принять рулон»; reserved once and kept across retries.
    const seen = seenRollMax(payload, receipt.date);
    while (codes.length < receipt.rollCount) codes.push(await reserveRollCode(receipt.date, seen));
    const createdBy = teamOf(payload).find((user) => user.role === "owner")?.id ?? null;
    const applied = applyStockReceipt(payload, receipt, codes, { createdBy, source: input.source });
    const updated = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id: WORKSPACE_ID, revision: workspace.revision },
      data: { payload: applied.next as Prisma.InputJsonValue, revision: { increment: 1 }, updated_by: input.actorUserId },
    });
    if (updated.count === 1) {
      return { ok: true, added: true, ...summary, rolls: applied.received, supplier_added: applied.vendor.added, films_added: applied.filmsAdded };
    }
    // Someone saved in between: read again and plan again.
  }
  return { ok: false, code: "revision_conflict", message: "CRM data kept changing; try again." };
}

// Correct only an unused, exactly identified gateway receipt. A spent roll is not safe to relabel.
export function planStockReceiptCatalogCorrection(payload: Row, args: Row) {
  const rollId=text(args.roll_id,80), reference=text(args.invoice_number,80),
    fromId=text(args.expected_catalog_id,80), toId=text(args.target_catalog_id,80);
  const expectedTotal=num(args.expected_total);
  const fail=(message:string)=>({ok:false as const,message});
  if(!rollId||!reference||!fromId||!toId||fromId===toId||!Number.isFinite(expectedTotal)||expectedTotal<=0)
    return fail("Exact roll, invoice, source and target catalog IDs and receipt total are required.");
  const inv=rows(payload.inventory), rr=rows(payload.warehouseReceipts), mm=rows(payload.inventoryMovements);
  const matching=inv.filter(r=>r.id===rollId);
  const receipts=rr.filter(r=>r.inventoryId===rollId && r.kind==="film");
  const moves=mm.filter(r=>r.itemId===rollId && r.kind==="film");
  if(matching.length!==1||receipts.length!==1||moves.length!==1) return fail("Roll must have exactly one receipt and one stock movement.");
  const roll=matching[0],receipt=receipts[0],move=moves[0];
  if(!same(receipt.reference,reference)||!String(receipt.source??"").startsWith("ai_gateway_")||
    cents(num(receipt.total))!==cents(expectedTotal)||cents(num(roll.costTotal))!==cents(expectedTotal)||
    move.direction!=="receipt"||move.orderId||rows(roll._consumed).length||
    num(roll.remainingLengthM)!==num(roll.originalLengthM)||num(move.qty)!==num(roll.originalLengthM)||
    roll.status!=="available")
    return fail("Receipt, quantity, cost or stock usage changed; correction requires manual review.");
  const catalog=rows((payload.settings as Row | undefined)?.catalog);
  const target=catalog.find(c=>c.id===toId && c.archived!==true);
  const prior=catalog.find(c=>c.id===fromId && c.archived!==true);
  if(!target||!prior||canonicalFilmCategory(target.category)!==canonicalFilmCategory(prior.category)||!same(target.brand,prior.brand))
    return fail("Target and source must be existing active films of the same brand and direction.");
  const label=catalogLabel(target);
  if(roll.catalogId===toId&&receipt.itemName===label&&move.itemName===label)
    return {ok:true as const,changed:false,token:"already_corrected",next:payload,roll_code:roll.rollCode,from:catalogLabel(prior),to:label};
  if(roll.catalogId!==fromId||receipt.itemName!==catalogLabel(prior)||move.itemName!==catalogLabel(prior))
    return fail("Existing roll or linked labels do not match the expected source model.");
  const token=createHash("sha256").update(JSON.stringify({roll,receipt,move,fromId,toId,label})).digest("hex");
  const next=structuredClone(payload);
  const nextRoll=rows(next.inventory).find(r=>r.id===rollId)!;
  const nextReceipt=rows(next.warehouseReceipts).find(r=>r.id===receipt.id)!;
  const nextMove=rows(next.inventoryMovements).find(r=>r.id===move.id)!;
  nextRoll.catalogId=toId; nextReceipt.itemName=label; nextMove.itemName=label;
  return {ok:true as const,changed:true,token,next,roll_code:roll.rollCode,from:catalogLabel(prior),to:label};
}
export async function correctStockReceiptCatalog(args:Row,input:{actorUserId:string;scope:string[]|null}) {
  if(input.scope) return {ok:false as const,message:"Stock corrections require the owner's key."};
  const ws=await readWorkspace();
  if(!ws) return {ok:false as const,message:"CRM workspace unavailable."};
  const plan=planStockReceiptCatalogCorrection(ws.payload,args);
  if(!plan.ok)return plan;
  const {next, ...result}=plan;
  if(!plan.changed||args.dry_run!==false)return {...result,applied:false};
  if(text(args.review_token,128)!==plan.token)return {ok:false as const,message:"Preview token required; run dry_run first."};
  const revised=await prisma.legacyWorkspace.updateMany({where:{workspace_id:WORKSPACE_ID,revision:ws.revision},data:{payload:next as Prisma.InputJsonValue,revision:{increment:1},updated_by:input.actorUserId}});
  if(revised.count!==1)return {ok:false as const,message:"Workspace changed; preview again."};
  return {...result,applied:true};
}
