import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-25: «у меня в разделе «Команда» я специалист и монтажник под одной почтой. Это же
// неправильно. Мы говорили, чтобы одному специалисту можно было добавить 2 роли … и как мне зайти
// туда, переключиться между ролями».
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const fn = (name: string) => {
  let start = html.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  if (html.slice(start - 6, start) === "async ") start -= 6;
  const first = html.slice(start, html.indexOf("\n", start));
  return first.trimEnd().endsWith("}") ? first : html.slice(start, html.indexOf("\n}", start) + 2);
};
const roleOptions = html.slice(html.indexOf("const TEAM_ROLE_OPTIONS = ["), html.indexOf("];", html.indexOf("const TEAM_ROLE_OPTIONS = [")) + 2);

const TEAM = ["teamExtraRoleOptions", "userExtraRoles", "userHasRole", "usersByMainRole", "teamPersonCards", "teamPeopleByRole", "teamPersonRoles", "teamPeopleAlsoInRole", "teamRoleActiveCount",
  "teamIsSeniorInstaller", "teamRoleName", "teamRoleOptionByLegacy", "teamPayText", "teamPersonTileHtml", "renderTeam", "openTeamCabinet"];

const both = "both@example.com";
const people = () => [
  { id: "own", name: "Владелец Тест", role: "owner", email: "owner@example.com" },
  { id: "i1", name: "Два Роли", role: "installer", email: both, phone: "+13105550102", installerLevel: "senior", payConfig: { type: "per_sqft", ratePerSqft: 2.5 } },
  { id: "z1", name: "Два Роли", role: "measurer", email: ` ${both.toUpperCase()} `, payConfig: { type: "fixed_per_job", fixedPerJob: 70 } },
  { id: "i2", name: "Один Монтажник", role: "installer", email: "one@example.com" },
  { id: "i3", name: "Без Почты", role: "installer", email: "" },
  { id: "m1", name: "Менеджер Без Почты", role: "manager", email: "", extraRoles: ["installer"] },
  { id: "old", name: "Два Роли", role: "installer", email: both, active: false },
];
const orders = () => [
  { id: "1", status: "measurement_scheduled", measurerId: "z1", installerIds: ["i1"] },
  { id: "2", status: "installation_scheduled", measurerId: "z1", installerIds: ["i1", "i2"] },
  { id: "3", status: "completed", measurerId: "z1", installerIds: ["i1"] },
];

function team(viewer = "own", extra: Record<string, unknown> = {}) {
  const db = { users: people(), orders: orders(), settings: {} };
  const ctx: any = vm.createContext({
    db, console, T: (key: string) => key, academyEsc: (value: unknown) => String(value ?? ""),
    currentUser: () => db.users.find(u => u.id === viewer), getUser: (id: string) => db.users.find(u => u.id === id),
    teamAvatarHtml: () => "", ...extra,
  });
  vm.runInContext([roleOptions, ...TEAM.map(fn)].join("\n"), ctx);
  return ctx;
}
const ids = (list: { id: string }[]) => list.map(u => u.id).join(",");

test("one person with two role cards is listed once, under the first role; everybody else as before", () => {
  const ctx = team();
  assert.equal(ids(ctx.teamPersonCards(ctx.getUser("i1"))), "z1,i1");
  assert.equal(ids(ctx.teamPeopleByRole("measurer")), "z1");
  assert.equal(ids(ctx.teamPeopleByRole("installer")), "i2,i3", "people without an email are never joined");
  assert.equal(ids(ctx.teamPeopleAlsoInRole("installer")), "z1,m1");
  const screen = ctx.renderTeam();
  assert.equal(screen.split('data-team-person="').length - 1, 5, "five working people, five tiles");
  assert.equal(screen.match(/<div class="font-medium truncate">[^<]*Два Роли/g)?.length, 1);
  assert.match(screen, /Также в этой роли: <b>Два Роли<\/b>, <b>Менеджер Без Почты<\/b>/);
});

test("the tile shows every role with its own work, pay and cabinet; the cards themselves do not change", () => {
  const ctx = team();
  const before = JSON.stringify(ctx.db);
  const tile = ctx.teamPersonTileHtml(ctx.getUser("z1"), true);
  assert.equal(JSON.stringify(ctx.db), before, "display only: roles, ids, projects and pay are untouched");
  assert.match(tile, /Замерщик \+ Старший монтажник · \+13105550102/);
  const role = (name: string) => { const start = tile.indexOf(`data-team-role="${name}"`); assert.ok(start > 0, name); const next = tile.indexOf("data-team-role=", start + 10); return tile.slice(start, next < 0 ? undefined : next); };
  assert.match(role("measurer"), /<b class="text-blue-600">1<\/b>[\s\S]*\$70\/заказ[\s\S]*openTeamCabinet\('z1'\)[\s\S]*openUserPayConfig\('z1'\)/);
  assert.match(role("installer"), /<b class="text-blue-600">2<\/b>[\s\S]*\$2\.5\/sqft[\s\S]*openTeamCabinet\('i1'\)[\s\S]*openUserPayConfig\('i1'\)/);
  for (const action of ["openTeamMemberEdit", "openTeamMemberPhoto", "openTeamMemberAccess", "archiveTeamMemberFromCard"]) {
    assert.equal(tile.split(`${action}('`).length - 1, 1, `${action}: once per person`);
  }
});

test("one role: the usual tile with a cabinet button, never for an owner or for a non-owner viewer", () => {
  const ctx = team();
  const single = ctx.teamPersonTileHtml(ctx.getUser("i2"), true);
  assert.match(single, /openTeamCabinet\('i2'\)/);
  assert.doesNotMatch(single, /data-team-role/);
  assert.doesNotMatch(ctx.teamPersonTileHtml(ctx.getUser("own"), true), /openTeamCabinet|archiveTeamMember/);
  assert.doesNotMatch(ctx.teamPersonTileHtml(ctx.getUser("i2"), false), /openTeamCabinet/);
});

test("«Открыть кабинет» opens exactly the pressed role, view only, in the whole window", async () => {
  const calls: { url: string; init?: any }[] = [];
  const stored: Record<string, string> = {};
  const went: string[] = [];
  const reply = (data: unknown) => ({ ok: true, json: async () => ({ data }) });
  const window: any = { top: { location: { assign: (href: string) => went.push(href) } } };
  const extra = {
    window, alert: (text: string) => assert.fail(text), localStorage: { setItem: (key: string, value: string) => { stored[key] = value; } },
    fetch: async (url: string, init?: any) => { calls.push({ url, init }); return init?.method === "POST" ? reply({ redirectTo: "/legacy-crm" }) : reply([{ userId: "other", legacyUserIds: ["i2"] }, { userId: "srv", legacyUserIds: ["z1", "i1"] }]); },
  };
  await team("own", extra).openTeamCabinet("i1");
  assert.equal(calls[1].url, "/api/v1/team/preview");
  assert.deepEqual(JSON.parse(calls[1].init.body), { userId: "srv" }, "all roles of the person, so the switch works there too");
  assert.equal(stored.rolanpro_cloud_card, "i1");
  assert.deepEqual(went, ["/legacy-crm"]);
  calls.length = 0;
  await team("i2", extra).openTeamCabinet("i1");
  assert.equal(calls.length, 0, "only the owner");
});

test("a signed-in person with two roles gets a visible switch; a sign-in or preview of one role does not", () => {
  const db = { users: people() };
  const picked: string[] = [];
  const make = (roles: string[], allowed: string[], current: string) => {
    const ctx: any = vm.createContext({
      db, ROLANPRO_CLOUD: true, cloudAllowedLegacyIds: allowed, cloudCurrentUser: { roles },
      state: { currentUserId: current, modal: "x", mobileSidebarOpen: true, openOrderId: "1" },
      getUser: (id: string) => db.users.find(u => u.id === id), cloudSelectRole: (id: string) => picked.push(id),
    });
    vm.runInContext([roleOptions, ...["teamRoleOptionByLegacy", "cloudOtherRoleCards", "cloudSwitchRole"].map(fn)].join("\n"), ctx);
    return ctx;
  };
  const ctx = make(["CONSULTANT", "INSTALLER"], ["z1", "i1"], "z1");
  assert.equal(ids(ctx.cloudOtherRoleCards()), "i1");
  assert.equal(ids(make(["CONSULTANT", "INSTALLER"], ["z1", "i1"], "i1").cloudOtherRoleCards()), "z1");
  assert.equal(ids(make(["INSTALLER"], ["z1", "i1"], "i1").cloudOtherRoleCards()), "", "a preview of one role stays in that role");
  assert.equal(ids(make(["INSTALLER"], ["i2"], "i2").cloudOtherRoleCards()), "");
  ctx.cloudSwitchRole("i1");
  assert.deepEqual(picked, ["i1"]);
  assert.equal(JSON.stringify([ctx.state.modal, ctx.state.mobileSidebarOpen, ctx.state.openOrderId]), "[null,false,null]");
  // The three places where people look for it: the menu, the phone menu, the installer's «Ещё».
  assert.match(html, /data-role-switch="\$\{card\.id\}" title="Перейти в кабинет: [^"]*" onclick="cloudSwitchRole\('\$\{card\.id\}'\)">[\s\S]{0,400}onclick="logout\(\)"/);
  assert.match(fn("renderInstallerMore"), /cloudSwitchRole\('\$\{card\.id\}'\)">Перейти в кабинет/);
  assert.match(readFileSync("src/features/legacy-crm/phone-topbar.ts", "utf8"), /window\.cloudOtherRoleCards\?\.\(\)[\s\S]{0,140}window\.cloudSwitchRole\(card\.id\)/);
});

async function saveEdit(userId: string, fields: Record<string, any>) {
  const db: any = { users: people(), orders: orders(), settings: {} };
  const requests: any[] = [];
  const ctx: any = vm.createContext({
    db, console, Set, location: { protocol: "https:" }, confirm: () => true, alert: (text: string) => assert.fail(text),
    currentUser: () => db.users[0], getUser: (id: string) => db.users.find((u: any) => u.id === id), save: () => {}, closeModal: () => {}, render: () => {},
    document: { getElementById: (id: string) => fields[id] ?? null, querySelectorAll: () => [] },
    fetch: async (url: string, init?: any) => { if (init?.body) requests.push({ url, body: JSON.parse(init.body) }); return { ok: true, json: async () => ({ data: [{ userId: "srv", email: both, legacyUserIds: ["z1", "i1"], roles: ["CONSULTANT", "INSTALLER"] }] }) }; },
  });
  vm.runInContext([roleOptions, ...["teamExtraRoleOptions", "userExtraRoles", "teamPersonCards", "teamIsSeniorInstaller", "teamRoleOptionByLegacy", "submitTeamMemberEdit"].map(fn)].join("\n"), ctx);
  await ctx.submitTeamMemberEdit(userId);
  return { db, requests };
}

test("saving the person's card updates the shared data on both role cards and keeps role, level and pay of each", async () => {
  const { db } = await saveEdit("z1", {
    "tm-edit-name": { value: "Новое Имя" }, "tm-edit-phone": { value: "+13105550199" }, "tm-edit-email": { value: both, dataset: {} },
    "tm-edit-sms": { checked: false }, "tm-photo-data": { value: "data:image/jpeg;base64,AAAA" },
  });
  const [z1, i1] = ["z1", "i1"].map(id => db.users.find((u: any) => u.id === id));
  for (const card of [z1, i1]) assert.deepEqual([card.name, card.phone, card.notifySms, card.photo], ["Новое Имя", "+13105550199", false, "data:image/jpeg;base64,AAAA"]);
  assert.deepEqual([z1.role, i1.role, i1.installerLevel], ["measurer", "installer", "senior"]);
  assert.deepEqual([z1.payConfig.fixedPerJob, i1.payConfig.ratePerSqft], [70, 2.5]);
  assert.equal(JSON.stringify(db.orders), JSON.stringify(orders()));
  assert.equal(db.users.find((u: any) => u.id === "i2").phone, undefined, "nobody else is touched");
});

test("the edit window of a person with two roles names both roles and offers no single-role choice", () => {
  const edit = fn("openTeamMemberEdit");
  assert.match(edit, /\$\{several \? `<label class="mt-3">Роли<\/label>/);
  assert.match(edit, /closeModal\(\); openRolanProTeam\(\)">Изменить роли/);
  assert.match(edit, /teamExtraRoleOptions\(\)\.filter\(option => !several \|\| !cards\.some\(card => card\.role === option\.role\)\)/);
});

test("the edit window shows the person's phone and SMS choice even when only the second role card has them", () => {
  const ctx = team("own", {
    state: {}, render() {}, location: { protocol: "file:" }, staffOwnerRecordsHtml: () => "", telegramConnected: () => false,
  });
  vm.runInContext(fn("openTeamMemberEdit"), ctx);
  const [z1, i1] = ["z1", "i1"].map(id => ctx.db.users.find((u: any) => u.id === id));
  delete z1.phone;
  i1.phone = "+13105550102";
  i1.notifySms = false;
  ctx.openTeamMemberEdit("z1");
  assert.match(ctx.state.modal, /id="tm-edit-phone" value="\+13105550102"/, "saving another change must not erase the number");
  assert.doesNotMatch(ctx.state.modal, /id="tm-edit-sms"[^>]*checked/);
});

test("one event is one SMS when both role cards carry the same phone", () => {
  assert.match(fn("notifyStatusChange"), /\.filter\(\(u, index, all\) => all\.findIndex\(other => other\.phone === u\.phone\) === index\)/);
});

test("a role opened from inside /crm takes the whole window, and leaving it returns to the current CRM", () => {
  const roles = readFileSync("src/features/legacy-crm/role-testing.ts", "utf8");
  assert.match(roles, /const go = href => \(window\.top \|\| window\)\.location\.assign\(href\)/);
  assert.match(roles, /go\(payload\.data\.redirectTo \|\| '\/legacy-crm'\)/);
  assert.match(roles, /if\(response\.ok\) go\('\/crm'\)/);
  assert.match(readFileSync("app/legacy-crm/route.ts", "utf8"), /rolanpro-preview-exit'\)[\s\S]{0,320}\(window\.top \|\| window\)\.location\.assign\('\/crm\/team'\)/);
});

test("texts of the cabinets opened from «Команда» can be read on their own ground", () => {
  const installer = readFileSync("src/features/legacy-crm/installer-cabinet.ts", "utf8");
  const glass = readFileSync("src/features/legacy-crm/living-glass.ts", "utf8");
  // The light ink of the installer's cards does not reach the side menu, nor the light map.
  const cards = installer.indexOf(".app-shell.role-installer :is(p, span, small, .field-task-meta");
  const menu = installer.indexOf(".app-shell.role-installer .app-sidebar :is(p, span, small)");
  assert.ok(cards > 0 && menu > cards);
  assert.match(installer, /#installer-map \{\s+background: #dddddd;\s+color: #12342c !important;/);
  assert.match(glass, /\.topbar-user-pill :is\(\.rolanpro-top-user-name, \.rolanpro-top-user-role\) \{\s+color: #E8F5EF !important;/);
  assert.match(glass, /\.mobile-primary-nav button \{ color: #d7f3e8 !important; \}/);
});
