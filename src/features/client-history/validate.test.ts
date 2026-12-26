import { strict as assert } from "node:assert";
import test from "node:test";
import { readFileSync } from "node:fs";
import { isHistory, clientSummary } from "./validate";
import type { History } from "./economics";
function fixture(): History {
  return {
    version: 1,
    asOf: "2026-12-01",
    clients: {
      "1": {
        id: "1",
        name: "A",
        company: "",
        crm: "abc",
        segment: "other",
        created: false,
        closed: 1,
        paidJobs: 1,
      },
    },
    rows: [
      {
        id: "4",
        c: "1",
        po: "1",
        status: "Paid in Full",
        inv: "Paid",
        bill: 70000,
        paid: 70000,
        price: null,
        date: "2026-10-01",
        day: "",
        area: 1200,
        panes: 2,
        lines: [{ k: "decor", a: 1200, n: 2, src: "", models: [] }],
        hint: "",
        flags: [],
        installers: "",
        loc: "",
        crm: "",
        crmPaid: 70000,
        internal: "",
        invoice: "7",
      },
    ],
    receipts: [{ channel: "Google Ads", cents: 12000, date: "2026-10-15" }],
    bank: [],
  };
}
test("only validated project areas, references, dates, cents and distinct invoices", () => {
  const h = fixture();
  assert(isHistory(h));
  const r = h.rows[0];
  for (const diff of [
    { area: 0 },
    { c: "9" },
    { price: 5.75 },
    { date: "2026-11-31" },
    { internal: "../" },
    { lines: [{ ...r.lines[0], k: "toString" }] },
    { rawNotes: "x" },
  ])
    assert.equal(isHistory({ ...h, rows: [{ ...r, ...diff }] }), false);
  assert(!isHistory({ ...h, rows: [r, { ...r, id: "11" }] }));
  assert(!isHistory({ ...h, receipts: [{ ...h.receipts[0], link: "https://example.org/" }] }));
});
test("do not add CRM payments twice or map multiple people to one card", () => {
  const h = fixture();
  assert.equal(clientSummary(h).abc.paid, 70000);
  h.clients["2"] = { ...h.clients["1"], id: "2" };
  assert.equal(clientSummary(h).abc, undefined);
});
test("owner report uses a separate revision, disallows API keys and preview, and never posts accounting data", () => {
  const source = readFileSync("app/api/v1/crm-ui/clients/history/route.ts", "utf8");
  assert.match(source, /\[ROLE_CODES\.OWNER\]/);
  assert.match(source, /viaApiKey/);
  assert.match(source, /session\.preview/);
  assert.match(source, /private, no-store/);
  assert.match(source, /!historySameOrigin\(request\)/);
  const archive = readFileSync("app/api/v1/legacy-crm/tintwiz-history-import/route.ts", "utf8");
  assert.match(archive, /!historySameOrigin\(request\)/);
  assert.match(source, /owner-client-history-v1/);
  assert.match(source, /revision:\s*input\.revision/);
  assert.doesNotMatch(source, /["']primary["']|\.payment\.|\.activityLog\.|\.project\./);
});

test("history link stays in the page, outside the narrow mobile toolbar", () => {
  const page = readFileSync("app/crm/clients/page.tsx", "utf8");
  assert.match(page, /<\/PageHeader>[\s\S]+href="\/crm\/clients\/history"/);
  assert.doesNotMatch(page.split("</PageHeader>")[0], /href="\/crm\/clients\/history"/);
});

test("reviewed work requires two distinct people, date, CRM evidence and consistent roll data", () => {
  const h = fixture();
  const o = h.rows[0];
  o.history = {
    day: "2026-01-01", state: "done", basis: [], team: ["A", "B"],
    posted: false, assigned: false, protectedPay: false, hold: false,
  };
  const l = o.lines[0];
  assert.equal(isHistory(h as unknown), false);
  Object.assign(l, { roll: null, widths: "", sizes: [] });
  assert(isHistory(h));
  l.roll = 2100;
  assert.equal(isHistory(h as unknown), false);
  Object.assign(l, { widths: "60", sizes: ["24×36 ×2"] });
  assert(isHistory(h));
  l.roll = 1100;
  assert.equal(isHistory(h as unknown), false);
  l.roll = 2100;
  for (const bad of [{team:["A","A"]},{state:"arbitrary"},{posted:true},{assigned:true},
    {day:""},{day:"2025-01-01"},{day:"2026-02-30"},{hold:0}]) {
    assert(!isHistory({ ...h, rows: [{ ...o, history: { ...o.history, ...bad } }] }));
  }
});

test("owner rate profile is bounded and rejects arbitrary fields", () => {
  const h = fixture();
  h.ownerRates = {effectiveDate:"2026-01-01",material:{solar:111},labor:{solar:222},dispatchMinimum:12345,managerPercent:4};
  assert(isHistory(h));
  for (const bad of [{effectiveDate:"2026-02-30"},{material:{not_a_film:1}},{labor:{solar:-1}},{dispatchMinimum:1.5},{managerPercent:101},{extra:"no"}]) {
    assert(!isHistory({...h,ownerRates:{...h.ownerRates,...bad}}));
  }
  const o=h.rows[0]; o.history={day:"2026-10-01",state:"done",basis:[],team:["A","B"],posted:false,assigned:false,protectedPay:false,hold:false,extrasCents:321};
  Object.assign(o.lines[0],{roll:null,widths:"",sizes:[]});
  assert(isHistory(h));
  assert(!isHistory({...h,rows:[{...o,history:{...o.history,extrasCents:-1}}]}));
});

test("payroll transfer evidence preserves uncertainty, rejects duplicated refs and invalid money", () => {
  const h = fixture();
  const t={id:"ref-1",date:"2026-01-04",recipient:"Example",method:"BMO_ZELLE" as const,cents:12345,classification:"unclassified" as const,verifiedBank:true,sourceNote:"Recipient transfer"};
  h.payrollTransfers=[t];assert(isHistory(h));
  assert(!isHistory({...h,payrollTransfers:[t,t]}));
  assert(!isHistory({...h,payrollTransfers:[{...t,classification:"paid_twice"}]}));
  assert(!isHistory({...h,payrollTransfers:[{...t,cents:-1}]}));
});
