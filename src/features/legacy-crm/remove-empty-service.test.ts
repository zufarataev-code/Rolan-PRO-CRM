import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

/** Owner, 2026-11-29, Zakaz #903: Frost Film was added by mistake, no window carries it, and it could not be removed. */
function sandbox(o: any) {
  const from = html.indexOf("function projectDirectionsInUse(o) {");
  const to = html.indexOf("function managerRemoveMeasureScope(oid, scopeKey) {");
  assert.ok(from > 0 && to > from);
  const offerings: Record<string, string> = { black_silver: "privacy_film", frost: "privacy_film" };
  const alerts: string[] = [];
  const context = vm.createContext({
    CLOSED_PROJECT_STATUSES: ["installation_done"],
    ORDER_PRIMARY_SERVICES: [{ id: "privacy_film", tag: "privacy", catalogCategory: "privacy", workflow: [] }],
    measureScopeInfo: (key: string) => ({ key }),
    orderMeasureScope: (x: any) => x.measureScope || x.serviceType,
    serviceOffering: (id: string) => (offerings[id] ? { id, name: id } : null),
    serviceOfferingNeedsSizes: () => true,
    offeringServiceType: (offering: any) => (offering ? offerings[offering.id] : ""),
    measureAllWindows: (x: any) => (x.measurements?.rooms || []).flatMap((room: any) => (room.windows || []).map((win: any) => ({ room, win }))),
    getOrder: () => o,
    state: { _managerOfferingByOrder: { p: "frost" } },
    alert: (text: string) => alerts.push(text),
    save: () => {}, render: () => {}, preservePositionForNextRender: () => {},
    projectEstimateMarkChanged: () => {},
    document: { querySelector: () => null },
  });
  vm.runInContext(html.slice(from, to), context);
  return { context: context as any, alerts };
}
const project = () => ({
  status: "consultation_scheduled", serviceType: "privacy_film", serviceTypes: ["privacy_film"], tags: ["privacy"],
  offeringId: "black_silver", offeringIds: ["black_silver", "frost"],
  offeringCatalogIds: { black_silver: "bs", frost: "fr" } as Record<string, string>,
  extraServices: [], measurements: { rooms: [{ windows: [{ measureScope: "privacy_film", offeringId: "black_silver" }] }] },
});

test("a service with no window leaves the project with ✕ and its direction stays", () => {
  const o: any = project();
  const { context } = sandbox(o);
  context.managerRemoveOffering("p", "frost");
  assert.deepEqual([...o.offeringIds], ["black_silver"]);
  assert.equal(o.offeringCatalogIds.frost, undefined);
  assert.equal(o.serviceType, "privacy_film");
  assert.equal(context.state._managerOfferingByOrder.p, undefined);
});

test("a service that carries windows is not removed", () => {
  const o: any = project();
  const { context, alerts } = sandbox(o);
  context.managerRemoveOffering("p", "black_silver");
  assert.deepEqual([...o.offeringIds], ["black_silver", "frost"]);
  assert.match(alerts[0], /есть окна/);
});

test("the measurement shows ✕ next to an empty service and the block says how to clear it", () => {
  assert.match(html, /data-remove-offering="\$\{offering\.id\}"[^>]*onclick="managerRemoveOffering\('\$\{oid\}','\$\{offering\.id\}'\)">✕/);
  assert.match(html, /уберите лишнюю кнопкой ✕/);
});
