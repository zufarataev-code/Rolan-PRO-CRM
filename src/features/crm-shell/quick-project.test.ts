import assert from "node:assert/strict";
import test from "node:test";

import { buildQuickProject, fastOrderPriceError, fastOrderQty, fastOrderRows, intakeFieldErrors, phonesWithWhatsApp, searchClients, staffCardId } from "./quick-project";

test("a short project reuses a client with the same phone and does not notify them", () => {
  const first = buildQuickProject({ clients: [], orders: [] }, {
    firstName: "Анна", lastName: "Иванова", phone: "+1 (310) 555-0199", address: "1 Main St", source: "google", serviceId: "solar_film",
  }, { legacyUserId: "u_m1" }, new Date("2026-12-14T18:00:00Z"));
  assert.equal(first.order.status, "new");
  assert.equal(first.order.clientNotificationsMuted, true);
  assert.equal(first.order.serviceType, "solar_film");
  assert.ok(first.client);
  const second = buildQuickProject({
    clients: [first.client as Record<string, unknown>],
    orders: [first.order],
  }, {
    firstName: "Анна", lastName: "Иванова", phone: "3105550199", address: "2 Main St", source: "direct", serviceId: "smart_film",
  }, { legacyUserId: "u_m1" }, new Date("2026-12-14T19:00:00Z"));
  assert.equal(second.client, null);
  assert.equal(second.order.clientId, first.client?.id);
  assert.equal(second.order.clientNotificationsMuted, true);
  assert.equal(second.order.filmChoicePending, true);
  assert.notEqual(second.order.number, first.order.number);
});

test("a fast order keeps the manager's size as a quick line and does not require a visit", () => {
  const draft = buildQuickProject({ clients: [], orders: [] }, {
    firstName: "Анна", lastName: "Иванова", phone: "3105550199", address: "1 Main St", serviceId: "solar_film",
    lines: [{
      offeringId: "sp", offeringName: "Solar Prime", serviceId: "solar_film", label: "Solar Prime",
      unit: "sqft", qty: 0, unitPrice: 10, widthIn: 36, heightIn: 48, count: 1,
    }],
  }, { legacyUserId: "u_m1" }, new Date("2026-12-15T18:00:00Z"));
  assert.equal(draft.order.measurementBy, "client");
  assert.equal(draft.order.filmChoicePending, false);
  assert.equal((draft.order.extraServices as Array<{ qty: number; quickProjectLine: boolean }>)[0]?.qty, 12);
  assert.equal((draft.order.extraServices as Array<{ quickProjectLine: boolean }>)[0]?.quickProjectLine, true);
});

test("a backdated project is the existing after-the-fact card and does not need a service", () => {
  const draft = buildQuickProject({ clients: [], orders: [] }, {
    firstName: "Анна", lastName: "Иванова", phone: "3105550199", email: "anna@example.com",
    address: "1 Main St", source: "direct", accountType: "b2c", retroactive: true,
  }, { legacyUserId: "u1" }, new Date("2026-12-15T18:00:00Z"));
  assert.equal(draft.order.quickEntry, true);
  assert.equal(draft.order.historyMode, true);
});

test("contact alone is enough; the direction is chosen on the project", () => {
  const draft = buildQuickProject({ clients: [], orders: [] }, {
    firstName: "Анна", lastName: "Иванова", phone: "3105550199", email: "anna@example.com",
    address: "1 Main St", source: "direct", accountType: "b2c",
  }, { legacyUserId: "u1" }, new Date("2026-12-15T18:00:00Z"));
  assert.equal(draft.order.serviceType, "");
  assert.equal(draft.order.filmChoicePending, true);
});

test("a typed size with a missing side is not one square foot, and a no-film service stays without film", () => {
  assert.equal(fastOrderQty({ unit: "sqft", qty: 1, widthIn: 0, heightIn: 48, count: 1 }), 0);
  assert.equal(fastOrderRows([{
    offeringId: "wash", offeringName: "Мойка", serviceId: "general_works", label: "Мойка",
    unit: "sqft", qty: 1, unitPrice: 1, widthIn: 0, heightIn: 0, count: 0,
  }]).length, 0);
  const row = fastOrderRows([{
    offeringId: "wash", offeringName: "Мойка", serviceId: "general_works", label: "Мойка",
    unit: "sqft", qty: 0, unitPrice: 2, widthIn: 36, heightIn: 48, count: 1, noFilm: true, catalogId: "f1",
  }])[0] as { noFilm?: boolean; catalogId?: string };
  assert.equal(row.noFilm, true);
  assert.equal(row.catalogId, "");
});

test("the service min/max does not block a manager's price; only a broken price is refused", () => {
  // Owner, 2026-12-17: the minimum is a marker for his statistics, not a block.
  const offerings = [{ id: "sp", name: "Solar Prime", minPricePerUnit: 8, maxPricePerUnit: 20 }];
  const line = {
    offeringId: "sp", offeringName: "Solar Prime", serviceId: "solar_film", label: "Solar Prime",
    unit: "each", qty: 1, unitPrice: 1,
  };
  assert.equal(fastOrderPriceError([line], offerings, false), null);
  assert.equal(fastOrderPriceError([{ ...line, unitPrice: 25 }], offerings, false), null);
  assert.equal(fastOrderPriceError([line], offerings, true), null);
});

test("a short project refuses an empty name or an unknown service", () => {
  assert.throws(() => buildQuickProject({ clients: [], orders: [] }, {
    firstName: "", lastName: "", phone: "3105550199", address: "1 Main St", source: "direct", serviceId: "solar_film",
  }, { legacyUserId: "u1" }));
  // Owner, 2026-12-18: «убери запрет на заведение карточки без фамилии» — a first name alone is enough.
  assert.doesNotThrow(() => buildQuickProject({ clients: [], orders: [] }, {
    firstName: "Chang", lastName: "", phone: "3105550199", email: "chang@example.com", address: "1 Main St", accountType: "b2c", source: "direct", serviceId: "solar_film",
  }, { legacyUserId: "u1" }));
  assert.throws(() => buildQuickProject({ clients: [], orders: [] }, {
    firstName: "Анна", lastName: "Иванова", phone: "3105550199", address: "1 Main St", source: "direct", serviceId: "nope",
  }, { legacyUserId: "u1" }));
});

test("a new project number continues past archived numbers", () => {
  const draft = buildQuickProject({
    clients: [],
    orders: [{ number: "R-261214-002" }],
    archivedOrders: [{ number: "R-261214-001" }],
  }, {
    firstName: "Анна", lastName: "Иванова", phone: "3105550199", address: "1 Main St", serviceId: "solar_film",
  }, { legacyUserId: "u_m1" }, new Date("2026-12-14T18:00:00Z"));
  assert.equal(draft.order.number, "R-261214-003");
});

test("a company keeps several sites and contacts", () => {
  const draft = buildQuickProject({ clients: [], orders: [] }, {
    firstName: "Анна", lastName: "Иванова", phone: "3105550199", address: "1 Main St", serviceId: "solar_film",
    accountType: "b2b", companyName: "Rolan Design",
    objectAddresses: ["9 Oak", "4 Pine"],
    contacts: [{ name: "Gary", role: "Owner", decisionMaker: true }, { name: "Lee", role: "Office", decisionMaker: false }],
  }, { legacyUserId: "u_o1" }, new Date("2026-12-14T21:00:00Z"));
  const addresses = draft.client?.addresses as Array<{ address: string }>;
  assert.deepEqual(addresses.map((item) => item.address), ["1 Main St", "9 Oak", "4 Pine"]);
  assert.equal((draft.client?.contacts as Array<{ name: string }>).length, 2);
});

test("a manager's project is filed on their manager card, not whichever card is listed first", () => {
  const users = [
    { id: "u_old", role: "installer", name: "Danil" },
    { id: "u_mgr", role: "manager", name: "Danil" },
  ];
  assert.equal(staffCardId(users, ["u_old", "u_mgr"], "manager"), "u_mgr");
  assert.equal(staffCardId(users, ["u_mgr"], "manager"), "u_mgr");
  assert.equal(staffCardId([{ id: "u_only", role: "installer" }], ["u_only"], "manager"), "u_only");
  assert.equal(staffCardId([{ id: "a", role: "installer" }, { id: "b", role: "measurer" }], ["a", "b"], "manager"), null);
  assert.equal(staffCardId(users, [], "manager"), null);
});

test("the short form names every missing required field instead of saving", () => {
  const missing = intakeFieldErrors({ accountType: "", relationship: "", source: "", serviceId: "", email: "" });
  assert.equal(missing.firstName, "Укажите имя");
  assert.equal(missing.lastName, undefined, "Owner, 2026-12-18: a first name alone is enough, the last name is optional");
  assert.equal(missing.phone, "Укажите телефон");
  assert.equal(missing.email, undefined);
  assert.equal(missing.address, "Укажите адрес проекта");
  assert.equal(missing.accountType, "Выберите тип клиента: B2B или B2C");
  assert.equal(missing.source, "Укажите источник");
  const b2b = intakeFieldErrors({
    firstName: "Анна", lastName: "Иванова", phone: "3105550199", email: "anna@example.com",
    address: "1 Main St", accountType: "b2b", relationship: "", source: "website", serviceId: "solar_film",
  });
  assert.equal(b2b.relationship, "Укажите, постоянный это клиент или разовый");
  assert.equal(b2b.companyName, "Укажите название компании", "a company card needs its name");
  assert.equal(intakeFieldErrors({
    firstName: "Анна", lastName: "Иванова", phone: "3105550199", email: "anna@example.com",
    address: "1 Main St", accountType: "b2b", relationship: "regular", source: "website", companyName: "Rolan Design",
  }).companyName, undefined);
  assert.deepEqual(intakeFieldErrors({
    clientId: "c1", email: "anna@example.com", address: "1 Main St", accountType: "b2c",
    source: "call", serviceId: "solar_film",
  }), {});
});

test("picking a client fills the card, and WhatsApp follows a chat on that phone", () => {
  const clients = [{
    id: "c1", name: "Zufar", firstName: "Zufar", phone: "+18183211212", email: "z@example.com",
    address: "615 Hampshere", mailingAddress: "PO Box 1", whatsappPhone: "", telegramUsername: "@zuf",
    instagramUsername: "zufar", accountType: "b2c", relationshipType: "one_time", source: "google",
  }];
  const phones = phonesWithWhatsApp([{ channel: "whatsapp", from: "+1 (818) 321-1212", to: "+14243250512" }]);
  const hit = searchClients(clients, "zufar", phones)[0];
  assert.equal(hit?.email, "z@example.com");
  assert.equal(hit?.mailingAddress, "PO Box 1");
  assert.equal(hit?.whatsapp, "+18183211212");
  assert.equal(hit?.telegram, "zuf");
  assert.equal(hit?.instagram, "zufar");
  assert.equal(hit?.accountType, "b2c");
  assert.equal(hit?.relationship, "one_time");
  assert.equal(hit?.source, "google");
  assert.equal(searchClients(clients, "zufar")[0]?.whatsapp, "");
});

test("search finds a client and the form attaches that card instead of a copy", () => {
  const clients = [{ id: "c1", name: "Анна Иванова", firstName: "Анна", lastName: "Иванова", phone: "3105550199", email: "anna@example.com", address: "1 Main St", addresses: [] }];
  const found = searchClients(clients, "анна");
  assert.equal(found[0]?.id, "c1");
  const attached = buildQuickProject({ clients, orders: [] }, {
    clientId: "c1", firstName: "Анна", lastName: "Иванова", phone: "3105550199", address: "9 New St", serviceId: "privacy_film",
  }, { legacyUserId: "u_o1" }, new Date("2026-12-14T20:00:00Z"));
  assert.equal(attached.client, null);
  assert.equal(attached.order.clientId, "c1");
  assert.equal((attached.updatedClient?.addresses as Array<{ address: string }>).some((item) => item.address === "9 New St"), true);
});

// Owner, 2026-12-17: «выбрал того же клиента, создал новый проект, а в нём подтягивается старое наполнение
// из истории заказа — так не должно быть». A new project for a found client starts empty.
test("a new project for a found client at the same address carries nothing from the old project", () => {
  const clients = [{ id: "c1", name: "Kenya Williams", firstName: "Kenya", lastName: "Williams", phone: "3105550199", addresses: [{ id: "a1", label: "Объект", address: "364 North McCadden Place, Los Angeles, CA 90004" }] }];
  const old = {
    id: "o_old", number: "R-261201-400", clientId: "c1", addressId: "a1", createdAt: "2026-12-01T10:00:00Z", status: "completed", paid: 2400,
    measurements: { rooms: [{ id: "r1", name: "Гостиная", windows: [{ id: "w1", widthIn: 40, heightIn: 60, catalogId: "film_3m" }] }] },
    extraServices: [{ id: "l1", serviceType: "solar_film", qty: 40, unit: "sqft", price: 12 }],
    offeringCatalogIds: { solar: "film_3m" }, projectFilmByScope: { solar: "film_3m" }, invoices: [{ id: "i1" }],
  };
  const draft = buildQuickProject({ clients, orders: [old] }, {
    clientId: "c1", firstName: "Kenya", lastName: "Williams", phone: "3105550199", address: "364 North McCadden Place, Los Angeles, CA 90004",
  }, { legacyUserId: "u_m1" }, new Date("2026-12-17T20:00:00Z"));
  const order = draft.order as Record<string, unknown>;
  assert.equal(order.addressId, "a1", "the same address is reused");
  assert.deepEqual(order.measurements, { rooms: [] });
  assert.deepEqual(order.extraServices, []);
  assert.equal(order.paid, 0);
  for (const key of ["offeringCatalogIds", "projectFilmByScope", "invoices", "siteInfo", "kpOnline"]) assert.equal(order[key], undefined, key);
  assert.notEqual(order.id, old.id);
});

test("a known client's B2B project keeps the company on the card", () => {
  const clients = [{
    id: "c1", name: "Anna Lee", firstName: "Anna", lastName: "Lee", phone: "3105550199", email: "anna@example.com",
    accountType: "b2c", relationshipType: "one_time", addresses: [],
  }];
  const draft = buildQuickProject({ clients, orders: [] }, {
    clientId: "c1", firstName: "Anna", lastName: "Lee", phone: "3105550199", email: "anna@example.com",
    address: "1 Main St", accountType: "b2b", relationship: "one_time", source: "website",
    companyName: "Lee Studio", legalAddress: "9 Oak Ave", companyType: "office",
  }, { legacyUserId: "u_o1" }, new Date("2026-12-18T21:00:00Z"));
  assert.equal(draft.updatedClient?.companyName, "Lee Studio");
  assert.equal(draft.updatedClient?.legalAddress, "9 Oak Ave");
  assert.equal(draft.updatedClient?.name, "Lee Studio");
  const hit = searchClients([draft.updatedClient as Record<string, unknown>], "lee")[0];
  assert.equal(hit?.companyName, "Lee Studio", "picking the client again fills the company");
});

// Owner, 2026-12-20: «мы не берём email» — TintWiz cards often have none, and the running project still has to come in.
test("contact email is optional by default and can be required by the owner", () => {
  const base = { firstName: "Frank", phone: "8055550199", address: "1 Main St, Malibu, CA 90265", accountType: "b2c", source: "direct" };
  assert.deepEqual(intakeFieldErrors({ ...base, email: "" }), {});
  const contactRules = { email: true, lastName: true };
  assert.deepEqual(intakeFieldErrors({ ...base, email: "", contactRules }), { email: "Укажите email", lastName: "Укажите фамилию" });
  assert.deepEqual(intakeFieldErrors({ ...base, email: "", clientId: "existing", contactRules }), {});
  assert.deepEqual(intakeFieldErrors({ ...base, email: "", emailOptional: true, contactRules: { email: true } }), {});
  assert.deepEqual(intakeFieldErrors({ ...base, email: "", emailOptional: true }), {});
  assert.equal(intakeFieldErrors({ ...base, email: "frank@", emailOptional: true }).email, "Проверьте email");
  const draft = buildQuickProject({ clients: [], orders: [] }, { firstName: "Frank", phone: "8055550199", address: "1 Main St, Malibu, CA 90265", fromTintwiz: true }, { legacyUserId: "u1" });
  const order = draft.order as Record<string, any>;
  assert.equal(order.importedFrom, "tintwiz");
  assert.equal(order.historyMode, undefined, "a moved project is still running: stages and installation stay");
  assert.equal(order.timeline[0].note, "Перенесён из TintWiz");
  assert.equal((draft.client as Record<string, any>)?.email ?? "", "");
});
