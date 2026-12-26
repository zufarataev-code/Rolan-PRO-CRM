import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { softHyphens } from "./calendar";

const page = readFileSync(new URL("../../../app/crm/calendar/page.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../../../app/crm/crm.css", import.meta.url), "utf8");

test("long Russian kind words get soft hyphens at syllables, short words and Latin names stay whole", () => {
  assert.equal(softHyphens("Консультация").replace(/\u00ad/g, "-"), "Кон-суль-та-ция");
  assert.equal(softHyphens("Рекламация").replace(/\u00ad/g, "-"), "Рек-ла-ма-ция");
  assert.equal(softHyphens("Монтаж"), "Монтаж");
  assert.equal(softHyphens("Замер"), "Замер");
  assert.equal(softHyphens("Bartholomew Montgomery"), "Bartholomew Montgomery");
  assert.equal(softHyphens("Консультация").replace(/\u00ad/g, ""), "Консультация");
});

test("the phone week is seven day columns of the same glowing cards as the computer week (owner, Dec 20 and 26)", () => {
  assert.match(page, /<PhoneWeek\b/);
  assert.match(page, /className="crm-wk lg:hidden"/);
  assert.match(page, /const className = "bg-card crm-cal-event crm-wk-card";/);
  assert.match(page, /crm-cal-event-kind crm-wk-kind/);
  assert.match(page, /crm-cal-day bg-muted\/60 crm-wk-col/);
  assert.match(page, /crm-cal-board hidden lg:grid lg:grid-cols-7/);
  assert.doesNotMatch(page, /weekGridLanes|HOUR_PX|snap-x|overflow-x-auto/);
  assert.match(css, /\.rp-crm \.crm-wk \{[^}]*grid-template-columns: repeat\(7, minmax\(0, 1fr\)\)/);
  assert.match(css, /:root \.rp-crm \.crm-wk \.crm-wk-card \{/);
});
