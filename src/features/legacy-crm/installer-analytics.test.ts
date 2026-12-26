import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function analyticsSource() {
  const start = html.indexOf("function installerFirstName(");
  const end = html.indexOf("function renderInstallerTasks()");
  assert.ok(start > 0 && end > start, "analytics block not found");
  // The week label comes from the shared period filter.
  return html.slice(html.indexOf("const CRM_PERIOD_UNITS"), html.indexOf("function renderPaymentsDue()")) + html.slice(start, end);
}

function loadAnalytics(orders: unknown[], userId = "u_1") {
  const catalog: Record<string, { category: string }> = { cat_smart: { category: "smart" } };
  const context = vm.createContext({
    state: {} as Record<string, unknown>,
    db: { orders, settings: {} },
    currentUser: () => ({ id: userId }),
    getOrder: (id: string) => (orders as Array<{ id: string }>).find((order) => order.id === id) || null,
    installerVisibleOrders: (id: string) => (orders as any[]).filter(order => (order.installerIds || []).includes(id) && !(order.quickEntryDraft === true && order.quickProjectImportedCompleted !== true)),
    measureAllWindows: (o: { windows?: unknown[] }) => (o.windows || []).map((win) => ({ win })),
    windowCatalog: (win: { catalogId?: string }) => (win.catalogId ? catalog[win.catalogId] : null),
    filmCategory: (name: string) => (name.toLowerCase().includes("solar") ? "solar" : "other"),
    windowActualAreaSqft: (win: { sqft: number }) => win.sqft,
    projectQuickLines: (o: { quick?: unknown[] }) => o.quick || [],
    projectLines: (o: { lines?: unknown[] }) => o.lines || [],
    projectQuickDateValue: (value: string) => value || "",
    historicalProjectInstallerAccruals: (o: { historicalAccruals?: unknown[] }) => o.historicalAccruals || [],
    getUser: (id: string) => ({ id, role: "installer", payConfig: { type: "per_sqft" } }),
    getCatalogItem: (id: string) => catalog[id],
    primaryServiceInfo: () => null,
    orderInstallerPayoutPerPerson: (o: { pay?: number }) => o.pay || 0,
    getClient: () => ({ name: "Client" }),
    orderAddress: () => "1 Main St",
    fmtMoney: (value: number) => `$${value.toFixed(2)}`,
    fmtDate: (value: string) => value.slice(0, 10),
    academyEsc: (value: unknown) => String(value),
  });
  vm.runInContext(
    `${analyticsSource()}; this.installerObjectAnalytics = installerObjectAnalytics; this.renderInstallerAnalytics = renderInstallerAnalytics;`,
    context,
  );
  return context as unknown as {
    state: Record<string, unknown>;
    installerObjectAnalytics: (o: unknown, userId: string) => {
      sqft: number;
      mySqft: number;
      team: number;
      done: boolean;
      byCategory: Record<string, number>;
      earned: number;
    };
    renderInstallerAnalytics: () => string;
  };
}

test("object analytics splits the area across the crew and groups it by film type", () => {
  const analytics = loadAnalytics([]);
  const row = analytics.installerObjectAnalytics(
    {
      installerIds: ["u_1", "u_2"],
      installationDoneAt: "2026-09-10T18:00:00Z",
      windows: [
        { catalogId: "cat_smart", sqft: 60 },
        { filmType: "Solar 35", sqft: 40 },
      ],
      pay: 250,
    },
    "u_1",
  );

  assert.equal(row.team, 2);
  assert.equal(row.sqft, 100);
  assert.equal(row.mySqft, 50);
  assert.equal(row.done, true);
  assert.deepEqual({ ...row.byCategory }, { smart: 30, solar: 20 }, "this installer's share by film type");
  assert.equal(row.earned, 250);
});

test("quick project lines count only square-foot lines assigned to this installer", () => {
  const analytics = loadAnalytics([]);
  const row = analytics.installerObjectAnalytics(
    {
      installerIds: ["u_1"],
      status: "installation_scheduled",
      quick: [
        { unit: "sqft", qty: 30, catalogId: "cat_smart", installerIds: ["u_1"] },
        { unit: "zone", qty: 2, installerIds: ["u_1"] },
      ],
    },
    "u_1",
  );

  assert.equal(row.sqft, 30);
  assert.equal(row.mySqft, 30);
  assert.equal(row.done, false);
});

test("quick lines assigned to different installers are split per line, as in the payroll", () => {
  const analytics = loadAnalytics([]);
  const order = {
    installerIds: ["A", "B"],
    installationDoneAt: "2026-09-10T18:00:00Z",
    quick: [
      { unit: "sqft", qty: 30, catalogId: "cat_smart", installerIds: ["A"] },
      { unit: "sqft", qty: 90, serviceType: "solar", installerIds: ["B"] },
      { unit: "sqft", qty: 20, catalogId: "cat_smart", installerIds: ["A", "B"] },
    ],
  };
  const a = analytics.installerObjectAnalytics(order, "A");
  assert.equal(a.sqft, 140);
  assert.equal(a.mySqft, 40);
  assert.deepEqual({ ...a.byCategory }, { smart: 40 }, "only A's film types");
  const b = analytics.installerObjectAnalytics(order, "B");
  assert.equal(b.mySqft, 100);
});

test("the weekly statement lists this week's objects and hides client prices", () => {
  const now = new Date();
  const mondayOffset = (now.getDay() + 6) % 7;
  const thisWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() - mondayOffset, 12).toISOString();
  const lastWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() - mondayOffset - 7, 12).toISOString();
  const analytics = loadAnalytics([
    { id: "o1", number: "R-101", installerIds: ["u_1"], installationDoneAt: thisWeek, actSignedAt: thisWeek, windows: [{ sqft: 20, filmType: "Solar" }], pay: 50 },
    { id: "o2", number: "R-090", installerIds: ["u_1"], installationDoneAt: lastWeek, actSignedAt: lastWeek, windows: [{ sqft: 10, filmType: "Solar" }], pay: 25 },
    { id: "o3", number: "R-102", installerIds: ["u_1"], status: "installation_scheduled", installationDoneAt: thisWeek, windows: [{ sqft: 5 }], pay: 12.5 },
    { id: "o4", number: "R-103", installerIds: ["u_9"], installationDoneAt: thisWeek, actSignedAt: thisWeek, windows: [{ sqft: 99 }], pay: 999 },
  ]);

  const week = analytics.renderInstallerAnalytics();
  assert.match(week, /\$50\.00/);
  assert.doesNotMatch(week, /\$25\.00/);
  assert.doesNotMatch(week, /\$999/);
  assert.match(week, /Ожидает закрытия объекта/);
  assert.match(week, /К выплате/);
  assert.doesNotMatch(week, /retail|Цена для клиента|маржа/i);

  analytics.state.installerWeekShift = -1;
  const previous = analytics.renderInstallerAnalytics();
  assert.match(previous, /\$25\.00/);
  assert.doesNotMatch(previous, /\$50\.00/);
});

test("historical services stay in the week in which each service was completed", () => {
  const now = new Date();
  const mondayOffset = (now.getDay() + 6) % 7;
  const current = new Date(now.getFullYear(), now.getMonth(), now.getDate() - mondayOffset, 12);
  const previous = new Date(current.getFullYear(), current.getMonth(), current.getDate() - 7, 12);
  const day = (value: Date) => value.toISOString().slice(0, 10);
  const analytics = loadAnalytics([{
    id: "old", number: "R-OLD", installerIds: ["u_1"], quickProjectImportedCompleted: true,
    installationDoneAt: current.toISOString(),
    actSignedAt: current.toISOString(),
    lines: [
      { key: "line:previous", unit: "sqft", qty: 10, installerIds: ["u_1"], sources: [{ catalogId: "cat_smart", endDate: day(previous) }] },
      { key: "line:current", unit: "sqft", qty: 20, installerIds: ["u_1"], sources: [{ catalogId: "cat_smart", endDate: day(current) }] },
    ],
    historicalAccruals: [
      { accrualId: "line:previous", amount: 100, date: `${day(previous)}T12:00:00.000Z` },
      { accrualId: "line:current", amount: 200, date: `${day(current)}T12:00:00.000Z` },
    ],
  }]);

  const currentWeek = analytics.renderInstallerAnalytics();
  assert.match(currentWeek, /\$200\.00/);
  assert.doesNotMatch(currentWeek, /\$300\.00/);
  analytics.state.installerWeekShift = -1;
  const previousWeek = analytics.renderInstallerAnalytics();
  assert.match(previousWeek, /\$100\.00/);
  assert.doesNotMatch(previousWeek, /\$300\.00/);
});

test("the installer reaches salary from the menu, and the old week address still opens it", () => {
  assert.match(html, /\['payroll', 'Зарплата', '💰'\]/);
  assert.match(html, /case 'payroll': return renderInstallerAnalytics\(\);/);
  assert.match(html, /#\\\/\(analytics\|payroll\)/);
  assert.match(html, /Ожидает закрытия объекта/);
});

test("the installer title is «Специалист по установке» everywhere", () => {
  // Normal business labels such as «Монтажнику, $ / sqft» are allowed.
  // Only the employee-role title must not regress to «Монтажник».
  assert.doesNotMatch(html, />\s*[Мм]онтажник\s*</);
  // The provisioning workspace and the stored SMS templates too.
  for (const file of ["data/legacy-crm-empty.json", "demo/installer-demo.html", "demo/crm-demo.html"]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /[Мм]онтажник/, file);
  }
  // Superseded senior-role titles: the senior role is «Руководитель отдела монтажа».
  for (const file of ["private/legacy/rolanpro-crm-cloud.html", "demo/installer-demo.html", "demo/crm-demo.html", "data/legacy-crm-empty.json"]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /[Сс]тарш[а-яё]* специалист|[Гг]лавн[а-яё]* специалист[а-яё]* по установке|[Рр]уководител[а-яё]* монтажн[а-яё]* групп/, file);
  }
  assert.match(
    readFileSync("prisma/migrations/20261001130000_installer_title_in_sms_templates/migration.sql", "utf8"),
    /'Монтажник', 'Специалист по установке'/,
  );
  assert.match(html, /installer: 'Специалист по установке'/);
  assert.match(html, /\{ role: 'installer', title: T\('installers'\) \}/);
  assert.match(readFileSync("components/team-directory.tsx", "utf8"), /label: "Монтажник"/);
  assert.match(readFileSync("src/lib/auth/constants.ts", "utf8"), /ru: "Специалист по установке"/);
});
