import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("calendar and lead list do not advertise a second interface", () => {
  for (const key of ["calendar", "leads"]) {
    const page = readFileSync(`app/crm/${key}/page.tsx`, "utf8");
    assert.doesNotMatch(page, /Прежний экран/);
  }
  assert.match(readFileSync("app/crm/leads/page.tsx", "utf8"), /win\.convertLead\?\.\(lead\.id\)/);
});

test("tag fill is shared by board and list and keeps contrast for arbitrary tag hues", () => {
  const css = readFileSync("app/crm/crm.css", "utf8");
  const list = readFileSync("app/crm/projects/page.tsx", "utf8");
  assert.match(list, /rp-kanban-project-tag[^\n]+--rp-project-tag/);
  assert.match(css, /background-color: color-mix\(in srgb, var\(--rp-tag-tint\) 47%, #fff\)/);
  assert.match(css, /background-color: color-mix\(in srgb, var\(--rp-tag-tint\) 38%, #18201e\)/);
  const lum = (c: number[]) => c.map(n => n / 255).reduce((s, n, i) => s + [0.2126, 0.7152, 0.0722][i] * (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4), 0);
  const darkestLight = [255, 255, 255].map(n => n * .53);
  const brightestDark = [24, 32, 30].map(n => n * .62 + 255 * .38);
  assert.ok((lum(darkestLight) + .05) / (lum([16, 27, 24]) + .05) >= 4.5);
  assert.ok(1.05 / (lum(brightestDark) + .05) >= 4.5);
});

test("calendar uses the existing scheduler from the canonical project, not the previous calendar", () => {
  const calendar = readFileSync("app/crm/calendar/page.tsx", "utf8");
  const project = readFileSync("app/crm/projects/[projectId]/page.tsx", "utf8");
  assert.match(calendar, /Назначить работу/);
  assert.match(calendar, /\?schedule=/);
  assert.doesNotMatch(calendar, /\/crm\/section\/calendar/);
  assert.match(project, /data-rp-order-id/);
  for (const action of ["scheduleConsultationPrompt", "scheduleMeasurementPrompt", "scheduleInstallationPrompt"]) {
    assert.match(project, new RegExp(action));
  }
});
