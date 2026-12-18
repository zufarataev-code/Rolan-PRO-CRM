import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { LIVING_GLASS_CSS } from "./living-glass";

// Owner, 2026-12-18 (on site): «Я выбрал услугу по защитной пленке… У замерщика висит солнцезащитная
// плёнка. Я не могу сменить направление». «У замерщика должно быть добавить направление, либо сменить».
// «Не нужен список, нужно вот эти карточки… одна карточка, одна название кнопки». «Темный зелёный графа и
// темные цифры. Не видно».
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const fn = (name: string) => {
  const a = html.indexOf(`function ${name}(`);
  assert.ok(a >= 0, name);
  return html.slice(a, html.indexOf("\n}\n", a) + 3);
};

const SCOPES = ["solar_film", "smart_film", "protective_film", "decorative_film", "privacy_film"];
const OFFERINGS: Record<string, { id: string; type: string; sized: boolean }> = {
  prot: { id: "prot", type: "protective_film", sized: true },
  wash: { id: "wash", type: "protective_film", sized: false },
};

function context(extra: Record<string, unknown> = {}) {
  const ctx = vm.createContext({
    MEASURE_SCOPES: SCOPES.map((key) => ({ key, short: key })),
    ORDER_PRIMARY_SERVICES: [{ id: "solar_film", tag: "solar" }, { id: "protective_film", tag: "safety" }, { id: "smart_film", tag: "smart" }],
    serviceOffering: (id: string) => OFFERINGS[id] || null,
    offeringServiceType: (offering: { type?: string } | null) => offering?.type || "",
    serviceOfferingNeedsSizes: (offering: { sized?: boolean }) => !!offering?.sized,
    measureScopeInfo: (key: string) => ({ key, short: key }),
    orderOfferingNeedsSizes: (_order: unknown, id: string) => !!OFFERINGS[id]?.sized,
    ...extra,
  });
  vm.runInContext(
    [fn("orderMeasureScope"), fn("orderChosenDirection"), fn("orderHasOwnDirection"), fn("orderMeasureScopes")].join("\n"),
    ctx,
  );
  return ctx;
}

test("a project without a main direction is measured by the chosen service, not by a made-up solar", () => {
  const ctx = context();
  const chang = { serviceType: "", offeringIds: ["prot"], tags: [] };
  assert.equal(ctx.orderMeasureScope(chang), "protective_film");
  assert.deepEqual([...ctx.orderMeasureScopes(chang)], ["protective_film"], "no solar tab for the measurer");
  assert.equal(ctx.orderHasOwnDirection(chang), true);
  assert.equal(ctx.orderMeasureScope({ serviceType: "", serviceTypes: ["protective_film"] }), "protective_film");
  assert.equal(ctx.orderMeasureScope({ serviceType: "film", tags: [] }), "solar_film", "nothing chosen at all keeps the old fallback");
  assert.equal(ctx.orderHasOwnDirection({ serviceType: "film", tags: [] }), false);
  assert.equal(ctx.orderMeasureScope({ serviceType: "solar_film", offeringIds: ["prot"] }), "solar_film", "a direction set on purpose stays");
});

test("saving the project's directions keeps the main one and never takes the first card of the list", () => {
  const save = fn("saveManagerProjectServices");
  assert.match(save, /const previousMain = orderHasOwnDirection\(order\) \? orderMeasureScope\(order\) : '';/);
  assert.match(save, /const main = services\.includes\(previousMain\) \? previousMain : \(chosen\.find\(key => services\.includes\(key\)\) \|\| services\[0\]\);/);
  assert.match(save, /order\.serviceType = main;/);
  assert.doesNotMatch(save, /order\.serviceType = services\[0\];/);
  assert.match(fn("openManagerProjectServicesModal"), /new Set\(orderHasOwnDirection\(order\) \? orderMeasureScopes\(order\) : \[\]\)/, "the solar fallback is not pre-ticked");
});

test("the measurement window offers to change and to add a direction", () => {
  const modal = html.slice(html.indexOf('data-scroll-key="measure-services"'), html.indexOf('data-scroll-key="measure-services"') + 2500);
  assert.match(modal, />Направление:</);
  assert.match(modal, /onclick="openManagerChangeScopeModal\('\$\{oid\}','\$\{key\}'\)">Сменить направление</);
  assert.match(modal, />\+ Добавить направление</);
  assert.match(fn("managerCanChangeMeasureScope"), /return orderUserOwns\(o, user\) \|\| orderUserCanMeasure\(o, user\);/, "the project's measurer too");
  const change = fn("managerChangeMeasureScope");
  assert.match(change, /projectDirectionMoveApply\(o, fromKey, toKey, state\.currentUserId, 'замер'\)/, "windows move with the direction, the move is in the history");
  assert.match(change, /refreshManagerMeasureModal\(oid\);/, "the measurer stays in the measurement");
});

test("a room is picked by cards only and is never added twice", () => {
  const card = html.slice(html.indexOf('<div class="manager-add-room-card">'), html.indexOf('<div class="manager-add-room-card">') + 800);
  assert.doesNotMatch(card, /<select id="mm-room-preset"/, "no second list beside the cards");
  assert.match(card, /managerRoomPresetChipsHtml\(oid, o\)/);

  const rooms = [{ id: "r1", name: "Гостиная", windows: [] }];
  const order = { id: "o1", measurements: { rooms } };
  const state: Record<string, unknown> = {};
  let refreshed = 0;
  const ctx = vm.createContext({
    state,
    getOrder: () => order,
    document: { getElementById: () => null },
    roomTermsForOrder: () => ({ defaultName: "Комната" }),
    isCustomRoomPreset: (value: string) => ["Другое", "Custom room", "__custom"].includes(value),
    roomPresetsForOrder: () => ["Гостиная", "Спальня", "Другое"],
    academyEsc: (value: string) => value,
    jsQuote: (value: string) => value,
    managerActiveMeasureScope: () => "protective_film",
    defaultCatalogIdForOrder: () => null,
    uid: () => "r2",
    invalidateProjectEstimate: () => undefined,
    save: () => undefined,
    refreshManagerMeasureModal: () => { refreshed++; },
  });
  vm.runInContext([fn("managerFindRoomByName"), fn("managerRoomPresetChipsHtml"), fn("managerAddRoomFromForm")].join("\n"), ctx);

  const chips = ctx.managerRoomPresetChipsHtml("o1", order) as string;
  assert.doesNotMatch(chips, /Гостиная/, "a room already in the project is not offered again");
  assert.match(chips, /\+ Спальня/);

  ctx.managerAddRoomFromForm("o1", " гостиная ");
  assert.equal(rooms.length, 1, "the same room is opened, not added a second time");
  assert.equal((state._managerActiveRoomByOrder as Record<string, string>).o1, "r1");
  ctx.managerAddRoomFromForm("o1", "Спальня");
  assert.equal(rooms.length, 2);
  assert.equal(rooms[1].name, "Спальня");
  assert.equal(refreshed, 2);
});

test("in the dark theme a size field inside a light box is light, so its dark digits read", () => {
  const rule = /\/\* Dark theme: a box that stays light keeps dark ink[^*]*\*\/\s*([^{]+)\{([^}]+)\}/.exec(LIVING_GLASS_CSS);
  assert.ok(rule);
  assert.match(rule![1], /\.manager-window-card/);
  assert.match(rule![2], /--lg-input: #ffffff;/);
  assert.match(html, /\.manager-window-field input\[type="number"\] \{ font-size:18px; font-weight:800;/);
});
