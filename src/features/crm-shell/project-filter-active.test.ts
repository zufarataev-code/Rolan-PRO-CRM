import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { EMPTY_PROJECT_FILTER, projectFilterActiveParts, type ProjectBoardFilter } from "./project-filter";

// Owner, 2026-12-25 04:28 LA: «куда делись мои проекты» — «Проекты» and the calendar showed 5 of 347
// projects. A tag filter (Думает, VIP, Ждёт аванс, Горячий) was saved in this browser and came back
// with the «Теги» row folded, so nothing on screen said a filter was on.

// The CRM builds JSX with the classic runtime under tsx; the bar is loaded once React is global.
(globalThis as { React?: typeof React }).React = React;
const tags = [
  { id: "thinking", label: "Думает", color: "#888" },
  { id: "vip", label: "VIP", color: "#888" },
  { id: "deposit_wait", label: "Ждёт аванс", color: "#888" },
  { id: "hot", label: "Горячий", color: "#888" },
];
const tagged: ProjectBoardFilter = { ...EMPTY_PROJECT_FILTER, tags: ["thinking", "vip", "deposit_wait", "hot"] };

test("an active filter is told in words: period, stage, tags, closed without measure", () => {
  assert.deepEqual(projectFilterActiveParts(EMPTY_PROJECT_FILTER, tags), []);
  assert.deepEqual(projectFilterActiveParts(tagged, tags), ["Теги: Думает, VIP, Ждёт аванс, Горячий"]);
  assert.deepEqual(
    projectFilterActiveParts({ unit: "month", offset: 0, stages: ["proposal"], tags: ["hot"], withoutMeasure: true }, tags, "Декабрь 2026"),
    ["Период: Декабрь 2026", "Этап: КП", "Тег: Горячий", "Закрыт без замера"],
  );
  assert.deepEqual(projectFilterActiveParts({ ...EMPTY_PROJECT_FILTER, tags: ["gone"] }, tags), ["Тег: gone"], "a deleted tag still shows, so it can be cleared");
});

test("the bar shows «Включён фильтр» with one «Сбросить фильтр» button while a filter is on", async () => {
  const { ProjectFilterBar } = await import("./project-filter-bar");
  const html = renderToStaticMarkup(createElement(ProjectFilterBar, { filter: tagged, onChange: () => {}, tags }));
  assert.match(html, /data-project-filter-active/);
  assert.match(html, /Включён фильтр: <b>Теги: Думает, VIP, Ждёт аванс, Горячий<\/b>/);
  assert.equal(html.match(/data-project-filter-reset/g)?.length, 1);
  assert.match(html, /Сбросить фильтр/);
  const clean = renderToStaticMarkup(createElement(ProjectFilterBar, { filter: EMPTY_PROJECT_FILTER, onChange: () => {}, tags }));
  assert.doesNotMatch(clean, /data-project-filter-active/, "no line when nothing is filtered");
});

test("the reset clears everything in one press, and a saved tag opens the «Теги» row", () => {
  const bar = readFileSync("src/features/crm-shell/project-filter-bar.tsx", "utf8");
  assert.match(bar, /onClick=\{\(\) => onChange\(EMPTY_PROJECT_FILTER\)\}/);
  assert.match(bar, /if \(activeTagCount > 0\) setTagsOpen\(true\)/, "the saved filter arrives after the first render");
  assert.match(readFileSync("app/crm/projects/page.tsx", "utf8"), /<ProjectFilterBar /, "«Проекты» draws the bar with the reset");
  // The calendar either draws the same bar (and so the same reset) or no shared projects filter at all (PR 960).
  const calendar = readFileSync("app/crm/calendar/page.tsx", "utf8");
  assert.ok(/<ProjectFilterBar /.test(calendar) || !/useProjectFilter/.test(calendar), "the calendar never filters by a hidden saved filter");
  const css = readFileSync("app/crm/crm.css", "utf8");
  assert.match(css, /\.crm-project-filter-reset \{[^}]*background: #8fd0b4;[^}]*color: #0c362f !important;/, "dark letters on the mint button");
  assert.match(css, /\.crm-project-filter-active \{[^}]*color: #e7f6ef !important;/, "light letters on the dark card");
  // Light theme paints the filter card white; the line and the reset keep dark letters there.
  assert.match(css, /:not\(#rp-light-c\) body \.rp-crm \.crm-project-filter \.crm-project-filter-active :is\(span, b\) \{[^}]*color: #002e32 !important;/, "dark letters on the white card in the light theme");
  assert.match(css, /:not\(#rp-light-c\) body \.rp-crm \.crm-project-filter button\.crm-project-filter-reset \{[^}]*background: #8fd0b4 !important;[^}]*color: #0c362f !important;/, "the reset stays mint in the light theme");
});
