import assert from "node:assert/strict";
import test from "node:test";

import { mcpToolListing, MCP_TOOLS } from "@/lib/mcp/tools";
import { isHighRiskOperationsAction, isOperationsAgentWriteAction } from "@/lib/operations-agent/policy";

import { applyStockReceipt, parseStockReceipt, planStockReceiptCatalogCorrection, receivedBefore, rollCosts, seenRollMax } from "./stock-receipts";

type Row = Record<string, any>;

// Nexfil invoice NL261217-D, Dec 17 2026: the first one the owner wants entered through the gateway.
const nexfil = () => ({
  supplier: "Nexfil",
  invoice_number: "NL261217-D",
  date: "2026-12-17",
  lines: [
    { film: "Elegance 20%", category: "solar", width_in: 60, length_ft: 100, rolls: 1, unit_price: 295 },
    { film: "Elegance 35%", category: "solar", width_in: 60, length_ft: 100, rolls: 1, unit_price: 295 },
    { film: "Dyed Safety 4 mil 05%", category: "protective", width_in: 60, length_ft: 100, rolls: 1, unit_price: 200 },
  ],
  tax: 80.98,
  fee: 34.84,
  total: 905.81,
});

const workspace = (): Row => ({
  users: [{ id: "u_o1", name: "Zufar", role: "owner" }],
  vendors: [{ id: "v_madico", name: "Madico", active: true }],
  inventory: [{ id: "inv_old", rollCode: "RP-2612-0004" }],
  inventoryMovements: [],
  warehouseReceipts: [],
  settings: { catalog: [{ id: "film_e20", brand: "Nexfil", model: "Elegance 20%", productName: "Elegance 20%", category: "solar_film" }] },
});

test("stock receipt is a write tool the owner switches on, and not a blocked money action", () => {
  const tool = MCP_TOOLS.find((item) => item.name === "add_stock_receipt");
  assert.equal(tool?.write, true);
  assert.equal(isOperationsAgentWriteAction("add_stock_receipt"), true);
  assert.equal(isHighRiskOperationsAction("add_stock_receipt"), false);
  assert.equal(mcpToolListing(false).some((item) => item.name === "add_stock_receipt"), false);
  assert.equal(mcpToolListing(true).some((item) => item.name === "add_stock_receipt"), true);
});

test("the Nexfil invoice reads as three 60\" × 100 ft rolls and its paid total", () => {
  const parsed = parseStockReceipt(nexfil());
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const receipt = parsed.receipt;
  assert.equal(receipt.rollCount, 3);
  assert.equal(receipt.subtotal, 790);
  assert.equal(receipt.total, 905.81);
  assert.deepEqual(receipt.lines.map((line) => [line.brand, line.category, line.widthMm, line.lengthM]), [
    ["Nexfil", "solar", 1524, 30.48],
    ["Nexfil", "solar", 1524, 30.48],
    ["Nexfil", "protective", 1524, 30.48],
  ]);
  // Tax and fee spread by price; the rolls add up to exactly what was paid.
  const costs = rollCosts(receipt);
  assert.deepEqual(costs, [338.25, 338.25, 229.31]);
  assert.equal(Math.round(costs.reduce((sum, cost) => sum + cost, 0) * 100) / 100, 905.81);
});

test("an invoice that does not add up, or misses what the warehouse needs, is refused", () => {
  assert.equal(parseStockReceipt({ ...nexfil(), total: 950 }).ok, false);
  assert.equal(parseStockReceipt({ ...nexfil(), invoice_number: "" }).ok, false);
  assert.equal(parseStockReceipt({ ...nexfil(), lines: [{ film: "X", category: "solar", width_in: 60, length_ft: 100 }] }).ok, false);
  assert.equal(parseStockReceipt({ ...nexfil(), lines: [{ film: "X", category: "glass", width_in: 60, length_ft: 100, unit_price: 1 }] }).ok, false);
  assert.equal(parseStockReceipt({ ...nexfil(), date: "17.12.2026" }).ok, false);
});

test("receiving writes roll, movement and Finance receipt per roll, with the same codes and catalog as «Принять рулон»", () => {
  const parsed = parseStockReceipt(nexfil());
  assert.ok(parsed.ok);
  if (!parsed.ok) return;
  const payload = workspace();
  assert.equal(seenRollMax(payload, "2026-12-17"), 4);
  const codes = ["RP-2612-0005", "RP-2612-0006", "RP-2612-0007"];
  const result = applyStockReceipt(payload, parsed.receipt, codes, { createdBy: "u_o1", source: "claude" }, new Date("2026-12-18T01:00:00Z"));
  const next = result.next as Row;

  // The workspace it was given is left as it was.
  assert.equal(payload.inventory.length, 1);

  assert.equal(next.inventory.length, 4);
  assert.equal(next.inventoryMovements.length, 3);
  assert.equal(next.warehouseReceipts.length, 3);
  const rolls = next.inventory.slice(1);
  assert.deepEqual(rolls.map((roll: Row) => roll.rollCode), codes);
  assert.ok(rolls.every((roll: Row) => roll.status === "available" && roll.widthMm === 1524 && roll.remainingLengthM === 30.48 && roll.dateReceived === "2026-12-17"));
  // Elegance 20% is already in the catalog: the roll points to it; the other two films are added.
  assert.equal(rolls[0].catalogId, "film_e20");
  assert.equal(next.settings.catalog.length, 3);
  assert.deepEqual(result.filmsAdded, ["Nexfil Elegance 35%", "Nexfil Dyed Safety 4 mil 05%"]);
  assert.equal(next.settings.catalog[2].category, "protective");
  // Nexfil was not a supplier yet: added once, every roll points to it.
  assert.equal(result.vendor.added, true);
  assert.equal(next.vendors.length, 2);
  assert.ok(rolls.every((roll: Row) => roll.vendorId === result.vendor.id));
  // Finance sees the invoice as purchases that add up to the total paid.
  const total = next.warehouseReceipts.reduce((sum: number, row: Row) => sum + row.total, 0);
  assert.equal(Math.round(total * 100) / 100, 905.81);
  assert.ok(next.warehouseReceipts.every((row: Row) => row.reference === "NL261217-D" && row.accountId === "fin_unallocated" && row.unit === "рулон"));
  assert.ok(next.inventoryMovements.every((row: Row) => row.direction === "receipt" && row.unit === "м" && /^Приход рулона RP-2612-000\d$/.test(row.reason)));
  // Cost per sq ft from the real roll cost: $338.25 over 60" × 100 ft (500 sq ft).
  assert.equal(Math.round(rolls[0].costPerSqft * 1000) / 1000, 0.677);

  // The same invoice again is recognized, so nothing is received twice.
  assert.equal(receivedBefore(next, "Nexfil", "nl261217-d").length, 3);
  assert.equal(receivedBefore(next, "Madico", "NL261217-D").length, 0);
  // A hand-made receipt with no supplier and the same number is not this supplier's invoice.
  const handMade = { warehouseReceipts: [{ id: "r1", reference: "NL261217-D", vendorId: "" }], vendors: [] };
  assert.equal(receivedBefore(handMade, "Nexfil", "NL261217-D").length, 0);
});

test("a roll code is needed for every roll", () => {
  const parsed = parseStockReceipt(nexfil());
  assert.ok(parsed.ok);
  if (!parsed.ok) return;
  assert.throws(() => applyStockReceipt(workspace(), parsed.receipt, ["RP-2612-0005"], { createdBy: null, source: "claude" }));
});

test("shared family selects an exact short code instead of the first film, ambiguity refuses",()=>{
  const payload={settings:{catalog:[
    {id:"film_a",brand:"Demo",fullName:"Shared family",model:"Shared family A",shortName:"A 01",category:"solar"},
    {id:"film_b",brand:"Demo",fullName:"Shared family",model:"Shared family B",shortName:"B 02",category:"solar"}
  ]},inventory:[],inventoryMovements:[],warehouseReceipts:[]};
  const source={supplier:"Example Co",invoice_number:"DEMO-2030",date:"2030-12-01",lines:[{brand:"Demo",film:"Shared family",short_name:"B-02",category:"solar",width_mm:1500,length_m:25,unit_price:123}]};
  const p=parseStockReceipt(source);assert.ok(p.ok);
  const created=applyStockReceipt(payload,p.receipt,["RP-3012-0001"],{createdBy:"u",source:"test"});
  assert.equal((created.next.inventory as Row[])[0].catalogId,"film_b");
  const ambiguous=parseStockReceipt({...source,lines:[{...source.lines[0],short_name:""}]});assert.ok(ambiguous.ok);
  assert.throws(()=>applyStockReceipt(payload,ambiguous.receipt,["RP-3012-0001"],{createdBy:"u",source:"test"}),/Ambiguous/);
});
test("correction relabels one unused roll, receipt & movement without financial or quantity changes",()=>{
  const payload={settings:{catalog:[
    {id:"film_a",brand:"Demo",fullName:"Shared family",shortName:"A01",category:"solar"},
    {id:"film_b",brand:"Demo",fullName:"Shared family",shortName:"B02",category:"solar"}
  ]},inventory:[{id:"r",catalogId:"film_a",rollCode:"RP-DEMO",status:"available",costTotal:123,remainingLengthM:25,originalLengthM:25,_consumed:[]}],
  warehouseReceipts:[{id:"receipt",inventoryId:"r",kind:"film",reference:"DEMO",total:123,source:"ai_gateway_test",itemName:"Солнцезащитная · Shared family · A01"}],
  inventoryMovements:[{id:"movement",kind:"film",itemId:"r",itemName:"Солнцезащитная · Shared family · A01",direction:"receipt",qty:25,orderId:null}]};
  const args={roll_id:"r",invoice_number:"DEMO",expected_catalog_id:"film_a",target_catalog_id:"film_b",expected_total:123};
  const before=JSON.stringify(payload);
  const plan=planStockReceiptCatalogCorrection(payload,args);assert.ok(plan.ok);assert.equal(plan.changed,true);
  const next=plan.next as Row;assert.equal(next.inventory[0].catalogId,"film_b");assert.equal(next.inventory[0].costTotal,123);
  assert.equal(next.inventory[0].remainingLengthM,25);assert.equal(next.warehouseReceipts[0].total,123);assert.equal(next.warehouseReceipts[0].id,"receipt");
  assert.equal(next.warehouseReceipts[0].itemName,"Солнцезащитная · Shared family · B02");assert.equal(next.inventoryMovements[0].itemName,next.warehouseReceipts[0].itemName);
  assert.equal(JSON.stringify(payload),before);
  const repeat=planStockReceiptCatalogCorrection(next,args);assert.ok(repeat.ok);assert.equal(repeat.changed,false);
  assert.equal(planStockReceiptCatalogCorrection(payload,{...args,expected_total:124}).ok,false);
  const spent=structuredClone(payload);spent.inventory[0].remainingLengthM=24;
  assert.equal(planStockReceiptCatalogCorrection(spent,args).ok,false);
});
