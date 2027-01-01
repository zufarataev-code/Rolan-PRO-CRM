import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { installerAdjustmentChangeAllowed } from "./installer-adjustment-gate";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const notes = readFileSync("private/legacy/staff-notes.js", "utf8");
const route = readFileSync("app/api/v1/legacy-crm/state/route.ts", "utf8");
function fn(src: string, name: string) {
  const start = src.indexOf(`function ${name}(`);
  const end = src.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start, name);
  return src.slice(start, end + 3);
}

test("notes have their own normal-flow block below the stage line, not in the compact hero", () => {
  assert.doesNotMatch(fn(html, "renderProjectCommandHeader"), /staffNotesHtml/);
  const feed = fn(stages, "projectFeedHtml");
  assert.match(feed, /staffNotesHtml\(o\)/);
  assert.match(notes, /\.crm-notes-bar\{[^}]+flex-wrap:wrap/);
  assert.doesNotMatch(notes, /\.crm-notes-bar\{height:26px\}/);
  assert.match(notes, /\.project-feed>\.crm-notes/);
  assert.match(html, /\.order-clean-stage-btn \{ padding:\.3rem \.35rem; gap:\.2rem; min-height:38px; max-height:none;/);
});

test("the project history shows real full text, separated from editable notes and protected financial events", () => {
  const timeline = Array.from({length: 7}, (_, i) => ({key: "event", at: String(i), by: "owner", note: `A complete event ${i} <script>`}));
  const events = [...timeline, {key:"notes",note:"private note"}, {key:"installer_adjustment_added",note:"bonus"}];
  const esc = (text: unknown) => String(text ?? "").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const ctx: any = vm.createContext({orderTimelineForUser: () => events, academyEsc: esc, T: (key: string) => key,
    fmtDateTime: (key: string) => key, getUser: () => ({name:"Owner"})});
  vm.runInContext(fn(stages, "projectFeedHistoryHtml"), ctx);
  const manager = ctx.projectFeedHistoryHtml({}, {role:"manager"});
  assert.match(manager, /История проекта/);
  assert.match(manager, /Все события \(7\)/);
  assert.match(manager, /A complete event 6 &lt;script&gt;/);
  assert.match(manager, /A complete event 0/);
  assert.doesNotMatch(manager, /private note|bonus|<script>/);
  assert.match(ctx.projectFeedHistoryHtml({}, {role:"owner"}), /bonus/);
});

test("extra payment is owner-only, and only when installation finished; panel and write handlers share guard", () => {
  let role = "owner";
  const ctx: any = vm.createContext({currentUser: () => ({role}), installerAdjustmentRows: () => []});
  vm.runInContext([fn(stages,"installerAdjustmentAllowed"),fn(stages,"installerAdjustmentPanelHtml")].join("\n"), ctx);
  assert.equal(ctx.installerAdjustmentPanelHtml({id:"o",status:"installation_in_progress"}), "");
  assert.equal(ctx.installerAdjustmentPanelHtml({id:"o",status:"measurement_done"}), "");
  assert.match(ctx.installerAdjustmentPanelHtml({id:"o",status:"installation_done"}), /Доплаты монтажникам/);
  assert.match(ctx.installerAdjustmentPanelHtml({id:"o",status:"completed"}), /Доплаты монтажникам/);
  for (role of ["manager","measurer","installer"]) assert.equal(ctx.installerAdjustmentPanelHtml({id:"o",status:"completed"}), "");
  for (const name of ["openInstallerAdjustment","saveInstallerAdjustment","archiveInstallerAdjustment"]) assert.match(fn(stages,name), /installerAdjustmentAllowed\(o\)/);
});

test("server refuses pre-installation additions or edits but preserves unchanged historical adjustments", () => {
  const past = {id:"a1",amount:40};
  assert.equal(installerAdjustmentChangeAllowed(undefined, {status:"new",installerAdjustments:[past]}), false);
  assert.equal(installerAdjustmentChangeAllowed({installerAdjustments:[past]}, {status:"installation_in_progress",installerAdjustments:[{id:"a1",amount:50}]}), false);
  assert.equal(installerAdjustmentChangeAllowed({installerAdjustments:[past]}, {status:"installation_in_progress",installerAdjustments:[{amount:40,id:"a1"}]}), true);
  assert.equal(installerAdjustmentChangeAllowed(undefined, {status:"installation_done",installerAdjustments:[past]}), true);
  assert.match(route, /settleProductionProject\(previous, order,[\s\S]*?installerAdjustmentChangeAllowed\(adjustmentBefore, order\)/);
});

test("card uses the approved V2 neon stage and existing direction colours while preserving calm neutral panels", () => {
  assert.match(html,/\.order-clean-stage-btn\.current \{\s+background:color-mix\(in srgb,var\(--stage\) 28%,#fff\)/);
  assert.match(html,/\.order-clean-stage-btn-fill \{\s+background:var\(--stage\) !important;\s+box-shadow:0 0 7px/);
  assert.match(html,/\.project-service-row\.selected \{\s+background:color-mix\(in srgb,var\(--direction-color\) 18%,#fff\)/);
  assert.match(html,/\.project-direction-card:not\(\.excluded\) \.project-direction-tile \{\s+background:color-mix\(in srgb,var\(--direction-color\) 22%,#fff\)/);
  assert.match(html,/\.project-direction-tile-text span \{\s+color:#334155 !important/);
  assert.match(html,/\.order-clean-shell \.installer-adjust :is\(b,span,div,label\) \{ color:#10312b/);
});


test("V2 office composition separates identity and neon funnel; stage and pulse remain in the same right work block", () => {
  const header = fn(html, "renderProjectCommandHeader");
  const feed = fn(stages, "projectFeedHtml");
  assert.match(header, /project-v2-core[\s\S]*?projectPassHtml[\s\S]*?project-command-facts[\s\S]*?project-v2-funnel[\s\S]*?renderOrderCleanProgress/);
  assert.match(feed, /project-v2-stage-panel[\s\S]*?renderOrderActionCard\(primary\)[\s\S]*?projectPassVisitHtml\(o\)[\s\S]*?projectOperationalPulseHtml\(o, canSeeMoney, \{ compact: true \}\)[\s\S]*?Документы проекта/);
  assert.match(feed, /project-v2-history-panel[\s\S]*?projectFeedHistoryHtml[\s\S]*?staffNotesHtml/);
  assert.match(feed, /projectTouchTrackerHtml\(o, c, u, canSeeMoney, \{ showPulse: !canManage \}\)/);
  assert.match(header, /internalEconomics && typeof projectOwnerFinanceHtml/);
});


test("office composition uses actual pane quantity, readable facts, and existing price and edit handlers", () => {
  const service = fn(stages, "renderProjectCardServices");
  assert.match(service, /paneQty = line.kind === 'windows'[\s\S]*?windowQtyOf\(win\)/);
  assert.match(service, /projectWindowsWord\(paneQty\)[\s\S]*?projectLineQtyText\(line\)/);
  assert.match(service, /project-v2-formula-volume/);
  assert.match(service, /Сумма услуги/);
  assert.match(service, /money && line.kind !== 'included'/);
  assert.match(service, /data-inline-price="\$\{academyEsc\(line.key\)\}"/);
  assert.match(service, /onchange="projectCardSetPrice/);
  assert.match(service, /onclick="projectCardSelectLine/);
  assert.match(service, /onclick="projectCardRemoveLine/);
  assert.match(service, /economics && !excluded/);
  assert.match(html, /project-feed-services \[data-project-direction="solar_film"\] \{ --v2-service-hue:#f97316; \}/);
  assert.match(html, /project-feed-services \[data-project-direction="smart_film"\] \{ --v2-service-hue:#a855f7; \}/);
  assert.match(html, /project-feed-services \[data-project-direction="protective_film"\] \{ --v2-service-hue:#3b82f6; \}/);
  assert.match(html, /project-feed-services \[data-project-direction="decorative_film"\] \{ --v2-service-hue:#22c55e; \}/);
  assert.match(html, /project-feed-services \[data-project-direction="privacy_film"\] \{ --v2-service-hue:#94a3b8; \}/);
});
