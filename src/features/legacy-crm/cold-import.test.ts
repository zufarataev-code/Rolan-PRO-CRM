import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import vm from "node:vm";

import { applyColdImportRows, type ColdProspect } from "./cold-import";

const html = readFileSync(join(process.cwd(), "private/legacy/rolanpro-crm-cloud.html"), "utf8");

/** Text of a top-level `function name(…) {…}` or `const NAME = {…};` from the CRM page. */
function topLevel(start: string) {
  const at = html.indexOf("\n" + start);
  assert.ok(at >= 0, `missing ${start}`);
  const end = html.indexOf("\n}", at + 1);
  return html.slice(at + 1, html.indexOf("\n", end + 2));
}

/** Runs the browser's own CSV import against a copy of the base. */
function browserImport(base: ColdProspect[], rows: Array<Record<string, unknown>>, assignedTo = "") {
  const source = [
    "const COLD_IMPORT_ALIASES", "const COLD_SERVICE_META", "function zadarmaPhoneKey", "function coldImportField",
    "function coldImportKey", "function coldImportRows",
  ].map(topLevel).join("\n");
  const context = vm.createContext({ db: { coldProspects: structuredClone(base) }, uid: () => "x", rows, assignedTo });
  const result = vm.runInContext(source + "\ncoldImportRows(rows, assignedTo)", context);
  return { result: JSON.parse(JSON.stringify(result)), prospects: JSON.parse(JSON.stringify(context.db.coldProspects)) as ColdProspect[] };
}

const comparable = (list: ColdProspect[]) =>
  list.map(({ id: _id, createdAt: _c, updatedAt: _u, ...rest }) => rest);

const base: ColdProspect[] = [
  { id: "cp_1", companyName: "Acme Offices", phone: "(818) 555-1234", city: "Burbank", status: "called", calls: [{ at: "2026-12-01" }], serviceInterest: "unknown", assignedTo: "u7", createdAt: "2026-12-01", updatedAt: "2026-12-01" },
  { id: "cp_2", companyName: "No Phone Cafe", phone: "", city: "Encino", status: "new", calls: [], email: "", createdAt: "2026-12-01", updatedAt: "2026-12-01" },
];

const rows = [
  // Header as in the cold-base CSV the assistant prepares.
  { companyName: "Office Evolution Westlake Village", contactName: "Ashlynne", contactTitle: "Owner", phone: "(818) 287-6754", website: "https://example.com", city: "Westlake Village", serviceInterest: "smart", priority: "top5", contactMethod: "phone", notes: "Переехали в марте", source: "claude" },
  { companyName: "Acme Offices", phone: "+1 818-555-1234", email: "INFO@ACME.COM", serviceInterest: "smart", city: "Burbank" },
  { companyName: "No Phone Cafe", city: "Encino", email: "hi@cafe.com", contactMethod: "email" },
  { companyName: "Walk-in Studio", city: "Van Nuys", contactMethod: "visit" },
  { companyName: "Missing Phone LLC", city: "Tarzana" },
  { companyName: "", phone: "8185550000" },
  { Компания: "Русская Компания", Телефон: "818 555 7777", Город: "Glendale", Приоритет: "ТОП" },
];

test("server cold import matches the browser's CSV upload row for row", () => {
  const browser = browserImport(base, rows, "u9");
  const server = structuredClone(base);
  const result = applyColdImportRows(server, rows, { assignedTo: "u9", newId: () => "cp_x", source: "csv" });

  assert.deepEqual(
    { added: result.added, updated: result.updated, skipped: result.skipped, problems: result.problems },
    browser.result,
  );
  assert.deepEqual(comparable(server), comparable(browser.prospects));
  assert.equal(result.added, 3);
  assert.equal(result.updated, 2);
});

test("an import never touches status, calls or the assignee of a known company", () => {
  const server = structuredClone(base);
  applyColdImportRows(server, [{ companyName: "Acme", phone: "818-555-1234", notes: "new note" }], { assignedTo: "u9" });
  assert.equal(server[0].status, "called");
  assert.equal(server[0].assignedTo, "u7");
  assert.equal((server[0].calls as unknown[]).length, 1);
  assert.equal(server[0].notes, "new note");
  assert.equal(server.length, 2);
});

test("importing the same rows twice adds nothing the second time", () => {
  const server = structuredClone(base);
  applyColdImportRows(server, rows, {});
  const again = applyColdImportRows(server, rows, {});
  assert.equal(again.added, 0);
  assert.equal(again.updated, 0);
});
