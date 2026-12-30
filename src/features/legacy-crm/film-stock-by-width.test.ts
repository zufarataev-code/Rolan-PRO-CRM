import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const fn = (name: string) => { const start = html.indexOf(`function ${name}(`); return html.slice(start, html.indexOf("\n}\n", start) + 3); };

/** Owner, 2026-11-29, Zakaz #900: «нужно пополнить, хотя нужного количества хватало на складе». */
test("a cut planned on 72\" but only 60\" wide may take a free 60\" roll; a truly wide cut still needs 72\"", () => {
  const rolls: Record<string, any[]> = {
    gs70: [{ widthMm: 1829, remainingLengthM: 30 }, { widthMm: 1524, remainingLengthM: 30 }],
    sp70: [{ widthMm: 1524, remainingLengthM: 120 }],
  };
  const ctx: any = vm.createContext({
    inventoryByCatalogId: (id: string) => rolls[id],
    mm2_to_sqft: (mm2: number) => mm2 / 92903.04,
    MM_PER_INCH: 25.4,
  });
  vm.runInContext([fn("rollWidthToMm"), fn("filmCutCanonicalRollWidthMm"), fn("filmCutRollFits"), fn("filmPlanUsageByCatalog"), fn("filmPlanInventoryStatus")].join("\n"), ctx);
  const plan = { combinations: [
    { catalogId: "gs70", rollWidth: 1829, cutLengthMm: 25000, usedWidthMm: 1778, items: [{}] },
    { catalogId: "gs70", rollWidth: 1829, cutLengthMm: 5548, usedWidthMm: 1117, items: [{}] },
    { catalogId: "sp70", rollWidth: 1829, cutLengthMm: 10565, usedWidthMm: 1676, items: [{}] },
  ] };
  const usage = ctx.filmPlanUsageByCatalog({}, plan);
  assert.equal(ctx.filmPlanInventoryStatus("gs70", usage.gs70).enough, true, "30.5 m planned on 72\" fits: 25 m wide + 5.5 m narrow on the 60\" roll");
  const sp = ctx.filmPlanInventoryStatus("sp70", usage.sp70);
  assert.equal(sp.enough, false, "a 66\" glass needs a 72\" roll");
  assert.equal(sp.shortages[0].width, 1829);
  assert.match(html, /не хватает: \$\{stock\.shortages\.map/);
});
