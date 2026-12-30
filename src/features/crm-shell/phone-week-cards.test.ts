import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { CALENDAR_KIND_COLORS, CALENDAR_WORK_COLORS, contrastRatio, softHyphens, solidCardColors } from "./calendar";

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
  assert.match(page, /crm-cal-event crm-wk-card/);
  assert.match(page, /crm-wk-task/);
  assert.match(css, /\.crm-wk-task \{[^}]*max-height: 3\.4rem;/);
  assert.match(page, /crm-cal-event-kind crm-wk-kind/);
  assert.match(page, /crm-cal-day bg-muted\/60 crm-wk-col/);
  assert.match(page, /crm-cal-board hidden lg:grid lg:grid-cols-7/);
  assert.doesNotMatch(page, /weekGridLanes|HOUR_PX|snap-x|overflow-x-auto/);
  assert.match(css, /\.rp-crm \.crm-wk \{[^}]*grid-template-columns: repeat\(7, minmax\(0, 1fr\)\)/);
  assert.match(css, /:root \.rp-crm \.crm-wk \.crm-wk-card \{/);
});

test("a phone week card is filled with its kind's colour and its letters read at 5:1 or better", () => {
  for (const color of [...Object.values(CALENDAR_KIND_COLORS), ...Object.values(CALENDAR_WORK_COLORS), "#7c3aed", "not a colour"]) {
    const { bg, ink } = solidCardColors(color);
    assert.ok(contrastRatio(bg, ink) >= 5, `${color} -> ${bg} on ${ink}`);
  }
  // A kind keeps its own colour when dark letters already read on it.
  assert.equal(solidCardColors(CALENDAR_KIND_COLORS.measure).bg, CALENDAR_KIND_COLORS.measure);
  assert.equal(solidCardColors(CALENDAR_KIND_COLORS.install).bg, CALENDAR_KIND_COLORS.install);
});

test("the neon card's colours win over the page's card rules, and names keep whole words", () => {
  const page = readFileSync(new URL("../../../app/crm/calendar/page.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../../../app/crm/crm.css", import.meta.url), "utf8");
  assert.match(page, /solidCardColors\(calendarEventColor\(event\)\)/);
  assert.match(page, /solidCardColors\(color\)/);
  assert.match(page, /"--crm-wk-bg": bg, "--crm-wk-card-ink": ink/);
  assert.match(page, /"--crm-cal-bg": bg, "--crm-cal-ink": ink/);
  assert.match(css, /Owner, 2026-12-30: «карточки в календаре должны быть цветными»/);
  assert.match(css, /html body \.rp-crm \.crm-cal-event:not\(\.crm-wk-card\):not\(\.crm-cal-group\)/);
  assert.match(css, /html body \.rp-crm \.crm-cal-row \.crm-cal-row-crew i \{[^}]*background: #ffffff !important;[^}]*color: #002e32 !important;/);
  assert.match(css, /html body \.rp-crm \.crm-cal-event:not\(\.crm-wk-card\):not\(\.crm-cal-group\) \.crm-cal-chip \*/);
  assert.match(page, /className="crm-wk-word"/);
  assert.match(css, /@layer base \{\n  html body \.rp-crm \.crm-wk \.crm-wk-card \{\n    --crm-wk-halo: 0\.7;\n    background: linear-gradient\(170deg, [^;]*var\(--crm-wk-bg\) 62%\) !important;/);
  // Neon: a halo of the card's own colour, a little stronger on the pale light theme.
  assert.match(css, /0 0 7px color-mix\(in srgb, var\(--crm-wk-bg\) calc\(var\(--crm-wk-halo\) \* 100%\), transparent\)/);
  assert.match(css, /html:not\(\[data-rp-crm-theme="emerald"\]\) body \.rp-crm \.crm-wk \.crm-wk-card \{\n    --crm-wk-halo: 0\.95;/);
  assert.match(css, /\.crm-wk-word \{[^}]*white-space: nowrap;[^}]*text-overflow: ellipsis;/);
});
