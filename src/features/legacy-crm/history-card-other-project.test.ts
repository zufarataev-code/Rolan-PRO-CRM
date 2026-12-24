import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner's login, 2026-12-24 10:34 LA: «Редактировать проект» on R-261223-502 (a live project) showed the
// completed-project card of Zakaz #820 (Michelle), then of Zakaz #564 (Luisa Suzuki), with «Сохранено».
// Cause: the background distance count (projectDistanceBackfill) walks other projects one by one and, after
// each, asked to refresh that project — and the refresh drew it into whatever card was open.

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const block = stages.slice(stages.indexOf("function projectIsHistory(o) {"), stages.indexOf("// ---------- ИМПОРТ TINTWIZ"));

function openBody(workspace: string, oid: string) {
  return { workspace, attrs: { "data-oid": oid } as Record<string, string>, innerHTML: `card of ${oid}`, scrollTop: 0, getAttribute(name: string) { return this.attrs[name] ?? null; }, querySelectorAll: () => [] };
}

function sandbox(open: { workspace: string; oid: string } | null) {
  const calls: string[] = [];
  const live = { id: "o_live", number: "R-261223-502", status: "proposal_sent", clientId: "c_live" };
  const imported = { id: "o820", number: "Zakaz #820", status: "completed", _importSource: "wiz", _imported: true, clientId: "c820" };
  const orders: any[] = [live, imported];
  const body = open ? openBody(open.workspace, open.oid) : null;
  const ctx: any = vm.createContext({
    CLOSED_PROJECT_STATUSES: ["installation_done", "act_signed", "payment_received", "completed", "review_received"],
    db: { users: [{ id: "u_o1", role: "owner", name: "Zufar" }], orders, settings: { officeAddress: "5320 Derry Ave Ste N, Agoura Hills, CA 91301" } },
    state: { currentUserId: "u_o1", openOrderId: "o_live" },
    document: { querySelector: (selector: string) => (body && selector.includes(`data-workspace="${body.workspace}"`) ? body : null) },
    currentUser: () => ({ id: "u_o1", role: "owner" }),
    getOrder: (id: string) => orders.find(o => o.id === id),
    getClient: (id: string) => ({ id, name: id }),
    orderAddress: (o: any) => (o.id === "o820" ? "30950 Gilmour Street, Castaic, CA, 91384" : "23594 Park South Street, Calabasas, CA, 91302"),
    refreshQuickProjectEntry: (id: string) => calls.push(`quick:${id}`),
    refreshProjectEstimateWorkspace: (id: string) => calls.push(`estimate:${id}`),
    render: () => calls.push("render"),
    preservePositionForNextRender: () => {},
    save: () => calls.push("save"),
    console,
    setTimeout,
  });
  vm.runInContext(block, ctx);
  return { ctx, calls, orders, live, imported, body };
}

test("a change to another project never redraws the card that is open", () => {
  const { ctx, calls } = sandbox({ workspace: "quick-project", oid: "o_live" });
  ctx.historyRefresh("o820");
  ctx.projectDistanceRefresh("o820");
  assert.deepEqual(calls, [], "Zakaz #820 is not drawn into R-261223-502's card, and the page is not redrawn");
  ctx.historyRefresh("o_live");
  ctx.projectDistanceRefresh("o_live");
  assert.deepEqual(calls, ["quick:o_live", "quick:o_live"], "the open project's own changes still refresh its card");
});

test("an open estimate is left alone by another project's distance, and so is the page", () => {
  const estimate = sandbox({ workspace: "project-estimate", oid: "o_live" });
  estimate.ctx.projectDistanceRefresh("o820");
  assert.deepEqual(estimate.calls, []);
  estimate.ctx.projectDistanceRefresh("o_live");
  assert.deepEqual(estimate.calls, ["estimate:o_live"]);

  const page = sandbox(null);
  page.ctx.projectDistanceRefresh("o820");
  assert.deepEqual(page.calls, [], "a background count for a project not on the screen does not redraw the page");
  page.ctx.projectDistanceRefresh("o_live");
  assert.deepEqual(page.calls, ["render"]);
});

test("the background distance count writes only the distance of that project, and leaves the open card as it is", async () => {
  const { ctx, calls, live, imported } = sandbox({ workspace: "quick-project", oid: "o_live" });
  ctx.historyAddressReadyForDistance = () => true;
  ctx.projectGoogleMiles = async () => 21.4;
  const liveBefore = JSON.stringify(live);
  const importedBefore = { ...imported };
  await ctx.historyComputeDistance("o820");
  assert.deepEqual(calls, ["save"], "saved, but the open card was not redrawn with Zakaz #820");
  assert.equal(JSON.stringify(live), liveBefore, "the open project is untouched");
  const changed = Object.keys(imported).filter(key => (imported as any)[key] !== (importedBefore as any)[key]).sort();
  assert.deepEqual(changed, ["distanceFor", "distanceKm", "distanceMethod", "distanceMiles", "distanceOffice", "distanceSource"]);
});

test("every open card and estimate carries the id of its project", () => {
  const bodies = [...html.matchAll(/class="order-workspace-modal-body[^"]*" data-workspace="(quick-project|project-estimate)"[^>]*>/g), ...stages.matchAll(/class="order-workspace-modal-body[^"]*" data-workspace="(quick-project|project-estimate)"[^>]*>/g)];
  assert.equal(bodies.length, 4);
  for (const body of bodies) assert.match(body[0], /data-oid="\$\{academyEsc\((o|open)\.id\)\}"/, body[0]);
});

test("refreshing a card for another project does not draw it there, even when asked directly", () => {
  const source = html.slice(html.indexOf("function refreshProjectWorkspaceBody("), html.indexOf("function refreshQuickProjectEntry("));
  const body = openBody("quick-project", "o_live");
  const drawn: any[] = [];
  const ctx: any = vm.createContext({
    getOrder: (id: string) => ({ id }),
    document: { querySelector: () => body },
    requestAnimationFrame: (fn: () => void) => fn(),
  });
  vm.runInContext(source, ctx);
  ctx.refreshProjectWorkspaceBody("o820", "quick-project", (o: any) => { drawn.push(o.id); return `card of ${o.id}`; }, (id: string) => drawn.push(`fallback:${id}`));
  assert.equal(drawn.length, 0, "nothing drawn, no fallback");
  assert.equal(body.innerHTML, "card of o_live");
  ctx.refreshProjectWorkspaceBody("o_live", "quick-project", (o: any) => { drawn.push(o.id); return `fresh card of ${o.id}`; }, () => {});
  assert.deepEqual(drawn, ["o_live"]);
  assert.equal(body.innerHTML, "fresh card of o_live");
  assert.match(html, /function refreshProjectEstimateWorkspace\(oid\) \{\n  if \(typeof projectOpenWorkspaceId === 'function' && !\[null, '', oid\]\.includes\(projectOpenWorkspaceId\('project-estimate'\)\)\) return;\n  projectSyncServicesFromWindows\(oid\);/, "another project's services are not re-synced from an open estimate");
});
