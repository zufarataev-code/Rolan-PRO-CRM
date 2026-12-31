import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-18: «менеджер ставит точное время или окно (например 8–9). За час
// до начала без „Выехал“ — напоминание замерщику и менеджеру. Началось окно, а он
// не на объекте — жёлтое „Ждём“. Окно закончилось — красный флаг владельцу и
// менеджеру. Приехал после окна — CRM записывает опоздание.»
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const handedIn = ["measurementHandedInAt", "measurementDropStaleHandIn"].map((name) => { const a = legacy.indexOf(`function ${name}(`); return legacy.slice(a, legacy.indexOf("\n}\n", a) + 3); }).join("");
const fn = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf("\n}\n", a) + 3); };

const iso = (h: number, m = 0) => {
  const clock = `2026-12-18T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  const asUtc = Date.parse(`${clock}:00Z`);
  let guess = asUtc;
  for (let pass = 0; pass < 2; pass++) {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(guess));
    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
    guess += asUtc - Date.parse(`${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:00Z`);
  }
  return new Date(guess).toISOString();
};
const at = (h: number, m = 0) => Date.parse(iso(h, m));

function context(user: any, orders: any[], users: any[] = []) {
  const saves: number[] = [];
  const opened: string[] = [];
  const redraws: number[] = [];
  const ctx: any = vm.createContext({
    state: { currentUserId: user.id },
    db: { orders, users, notifications: [] },
    currentUser: () => user,
    getOrder: (id: string) => orders.find((o) => o.id === id),
    getClient: () => ({ name: "Anna", address: "1 Main St, Agoura Hills, CA" }),
    orderAddress: (o: any, c: any) => o.address || c?.address || "",
    save: () => saves.push(1),
    render: () => {},
    renderBackground: () => redraws.push(1),
    academyEsc: (value: string) => String(value),
    pushInAppNotification: () => {},
    window: { open: (url: string) => opened.push(url) },
    saves,
    opened,
    redraws,
  });
  vm.runInContext(handedIn, ctx);
  vm.runInContext(stages.slice(stages.indexOf("function measureVisit(o)")), ctx);
  return ctx;
}

const windowOrder = (extra: any = {}) => ({ id: "o1", number: "R-1", status: "measurement_scheduled", measurerId: "m1", managerId: "mg1", measurementAt: iso(8), measurementWindowEndAt: iso(9), timeline: [], ...extra });

test("a window 8–9: reminder the hour before, yellow «Ждём» inside, red flag after", () => {
  const ctx = context({ id: "m1", role: "measurer" }, []);
  const o = windowOrder();
  assert.equal(ctx.measureArrivalState(o, at(6, 59)), null, "nothing earlier than an hour before");
  assert.equal(ctx.measureArrivalState(o, at(7, 30)).key, "not_departed");
  assert.equal(ctx.measureArrivalState(o, at(8, 30)).key, "waiting");
  assert.equal(ctx.measureArrivalState(o, at(8, 30)).tone, "yellow");
  assert.equal(ctx.measureArrivalState(o, at(8, 30)).label, "Ждём до 09:00");
  const missed = ctx.measureArrivalState(o, at(9, 1));
  assert.equal(missed.key, "missed");
  assert.equal(missed.tone, "red");
  assert.match(missed.label, /🚩 Не прибыл до 09:00/);
  assert.equal(ctx.measureWindowTimeText(o), "08:00–09:00");
});

test("«Выехал» pressed: no reminder; the window still turns yellow and red without arrival", () => {
  const ctx = context({ id: "m1", role: "measurer" }, []);
  const o = windowOrder({ measureVisit: { enRouteAt: iso(7, 20) } });
  assert.equal(ctx.measureArrivalState(o, at(7, 30)), null);
  assert.equal(ctx.measureArrivalState(o, at(8, 10)).key, "waiting");
  assert.equal(ctx.measureArrivalState(o, at(9, 5)).departed, true);
});

test("an exact time is a one-minute window: not on site at 10:00 is red at once", () => {
  const ctx = context({ id: "m1", role: "measurer" }, []);
  const o = windowOrder({ measurementAt: iso(10), measurementWindowEndAt: undefined });
  assert.equal(ctx.measureArrivalState(o, at(9, 59)).key, "not_departed");
  assert.equal(ctx.measureArrivalState(o, at(10)).key, "missed");
  assert.match(ctx.measureArrivalState(o, at(10)).label, /Не прибыл к 10:00/);
  assert.equal(ctx.measureWindowTimeText(o), "10:00");
});

test("on site inside the window is on time; after it the lateness is recorded with minutes", () => {
  const onTime = windowOrder();
  const ctx = context({ id: "m1", role: "measurer", name: "Timur" }, [onTime]);
  assert.equal(ctx.measureArrivalState(windowOrder({ measureVisit: { startedAt: iso(8, 45) } }), at(12)).key, "on_time");
  assert.equal(ctx.measureArrivalState(windowOrder({ measureVisit: { startedAt: iso(9, 0) } }), at(12)).key, "on_time", "«до 9:00» includes 9:00");
  const late = ctx.measureArrivalState(windowOrder({ measureVisit: { startedAt: iso(9, 20) } }), at(12));
  assert.equal(late.key, "late");
  assert.equal(late.lateMinutes, 20);
  assert.equal(late.label, "Опоздал на 20 мин");

  ctx.measureVisitStart("o1");
  const started = Date.parse(onTime.measureVisit.startedAt);
  const expectLate = started >= at(9) + 60000 ? Math.max(1, Math.round((started - at(9)) / 60000)) : 0;
  assert.equal(onTime.measureVisit.lateMinutes, expectLate);
  if (expectLate) assert.match(onTime.timeline.at(-1).note, /опоздание/);
});

test("a «Выехал» from an earlier booking does not count for the new date", () => {
  const ctx = context({ id: "m1", role: "measurer" }, []);
  const o = windowOrder({ measureVisit: { enRouteAt: new Date(at(8) - 3 * 86400000).toISOString() } });
  assert.equal(ctx.measureArrivalState(o, at(7, 30)).key, "not_departed");
});

test("history drafts and done measurements show nothing", () => {
  const ctx = context({ id: "m1", role: "measurer" }, []);
  assert.equal(ctx.measureArrivalState(windowOrder({ status: "measurement_done", measurementDoneAt: iso(9) }), at(10)), null);
  assert.equal(ctx.measureArrivalState(windowOrder({ measurementAt: "" }), at(10)), null);
});

test("bell: the reminder to the measurer and the manager, the red flag to the owner and the manager", () => {
  const users = [{ id: "m1", role: "measurer", name: "Timur" }, { id: "mg1", role: "manager" }, { id: "own", role: "owner" }];
  const orders = [windowOrder()];
  const ctx = context({ id: "m1", role: "measurer" }, orders, users);
  const forUser = (id: string, now: number) => ctx.measureArrivalAlertsFor(id, orders, users, now);
  assert.equal(forUser("m1", at(7, 30)).length, 1);
  assert.match(forUser("m1", at(7, 30))[0].title, /R-1 · замер 08:00–09:00 — ещё не выехал/);
  assert.equal(forUser("mg1", at(7, 30)).length, 1);
  assert.equal(forUser("own", at(7, 30)).length, 0);
  assert.equal(forUser("m1", at(9, 5)).length, 0, "the measurer gets no red flag");
  assert.match(forUser("own", at(9, 5))[0].title, /🚩 R-1 · замерщик не прибыл/);
  assert.equal(forUser("mg1", at(9, 5)).length, 1);
  assert.equal(forUser("own", at(9, 5) + 2 * 86400000).length, 0, "an old flag is history");
  assert.equal(forUser("own", at(9, 5))[0].id, forUser("own", at(11))[0].id, "one id per booking");
});

test("the sweep adds each entry to the bell once and saves only when something is new", () => {
  const users = [{ id: "own", role: "owner" }, { id: "m1", role: "measurer" }];
  const orders = [windowOrder()];
  const ctx = context({ id: "own", role: "owner" }, orders, users);
  assert.equal(ctx.measureArrivalSweep(at(9, 5)), 1);
  assert.equal(ctx.measureArrivalSweep(at(9, 6)), 0);
  assert.equal(ctx.db.notifications.length, 1);
  assert.equal(ctx.saves.length, 1);
  assert.equal(ctx.db.notifications[0].createdAt, new Date(at(9)).toISOString(), "dated when the window ended");
});

test("the badge turns yellow and red on screen with the clock alone, through the background redraw", () => {
  const orders = [windowOrder()];
  // The measurer gets no bell entry when the window opens or closes, yet the badge must move.
  const ctx = context({ id: "m1", role: "measurer" }, orders, [{ id: "m1", role: "measurer" }]);
  ctx.measureArrivalSweep(at(6, 0));
  const first = ctx.redraws.length;
  ctx.measureArrivalSweep(at(6, 30));
  assert.equal(ctx.redraws.length, first, "nothing moved, no redraw");
  ctx.measureArrivalSweep(at(8, 10));
  assert.equal(ctx.redraws.length, first + 1, "window opened: yellow «Ждём» drawn");
  ctx.measureArrivalSweep(at(9, 5));
  assert.equal(ctx.redraws.length, first + 2, "window closed: red flag drawn");
  assert.equal(ctx.saves.length, 0, "no bell entry for the measurer, nothing saved");
  assert.match(stages, /function measureArrivalRedraw\(\) \{\n  if \(typeof renderBackground === 'function'\) renderBackground\(\);/, "waits while a form is being filled");
});

test("opening the CRM does not redraw the screen it just drew; the first check redraws only a moved badge", () => {
  const orders = [windowOrder({ measurementAt: new Date(Date.now() - 30 * 60 * 1000).toISOString(), measurementWindowEndAt: new Date(Date.now() + 30 * 60 * 1000).toISOString() })];
  const ctx = context({ id: "m1", role: "measurer" }, orders, [{ id: "m1", role: "measurer" }]);
  const timers: Array<() => void> = [];
  ctx.setTimeout = (fn: () => void) => timers.push(fn);
  ctx.setInterval = () => 1;
  ctx.measureArrivalStartSweep();
  for (const run of timers) run();
  assert.equal(ctx.redraws.length, 0, "the badge on screen is already the yellow «Ждём»");
});

test("a client's accepted reschedule keeps the window length; a cancel drops the window", () => {
  const ctx = context({ id: "mg1", role: "manager" }, []);
  const o: any = windowOrder();
  ctx.measureWindowMove(o, iso(10));
  assert.equal(o.measurementWindowEndAt, iso(11), "8–9 moved to 10 becomes 10–11");
  const exact: any = windowOrder({ measurementWindowEndAt: undefined });
  ctx.measureWindowMove(exact, iso(10));
  assert.equal("measurementWindowEndAt" in exact, false, "an exact time stays exact");
  assert.match(legacy, /if \(req\.eventType === 'measure' && typeof measureWindowMove === 'function'\) measureWindowMove\(o, req\.requestedAt\);\n      o\[info\.field\] = req\.requestedAt;/);
  assert.match(legacy, /o\[info\.field\] = null;\n      if \(req\.eventType === 'measure'\) delete o\.measurementWindowEndAt;/);
});

test("«Выехал» opens the route for the measurer, not on the office computer", () => {
  const o = windowOrder({ address: "1 Main St" });
  const measurer = context({ id: "m1", role: "measurer", name: "Timur" }, [o]);
  measurer.measureVisitNotifyClientEnRoute = () => {};
  measurer.measureVisitDepart("o1");
  assert.equal(measurer.opened.length, 1);
  assert.match(measurer.opened[0], /google\.com\/maps\/dir\/\?api=1&destination=1%20Main%20St&travelmode=driving/);
  const o2 = windowOrder({ address: "1 Main St" });
  const manager = context({ id: "mg1", role: "manager" }, [o2]);
  manager.measureVisitNotifyClientEnRoute = () => {};
  manager.measureVisitDepart("o1");
  assert.ok(o2.measureVisit.enRouteAt);
  assert.equal(manager.opened.length, 0);
});

function readEnd(values: Record<string, string>, start: string) {
  const box: any = { hidden: true, textContent: "" };
  const ctx: any = vm.createContext({ document: { getElementById: (id: string) => (id.endsWith("-error") ? box : id in values ? { value: values[id], focus: () => {} } : null) }, alert: () => {} });
  vm.runInContext(fn(stages, "officeWallParts") + fn(stages, "officeWallIso") + fn(stages, "scheduleLocalParts") + fn(stages, "measureReadWindowEnd"), ctx);
  ctx.start = start;
  return { end: vm.runInContext("measureReadWindowEnd('msch', start)", ctx), box };
}

test("booking: empty «до» is an exact time, a later «до» is the window, an earlier one is refused", () => {
  assert.equal(readEnd({ "msch-until": "" }, iso(8)).end, "");
  assert.equal(readEnd({ "msch-until": "09:00" }, iso(8)).end, iso(9));
  const bad = readEnd({ "msch-until": "07:30" }, iso(8));
  assert.equal(bad.end, null);
  assert.match(bad.box.textContent, /позже начала/);
});

test("the booking, the client notice and the CRM screens use the window", () => {
  assert.match(fn(legacy, "scheduleMeasurementPrompt"), /measureWindowFieldHtml\('msch', o\?\.measurementAt, o\?\.measurementWindowEndAt\)/);
  const confirm = fn(legacy, "confirmScheduleMeasurement");
  assert.match(confirm, /measureReadWindowEnd\('msch', at\)/);
  assert.match(confirm, /if \(windowEnd\) o\.measurementWindowEndAt = windowEnd;\n {2}else delete o\.measurementWindowEndAt;/);
  assert.match(fn(legacy, "notifyClientEventScheduled"), /type === 'measure' && typeof measureWhenText === 'function'/);
  assert.match(fn(legacy, "smsVars"), /measurement_scheduled' && typeof measureWhenText/);
  assert.match(fn(legacy, "renderMeasurerList"), /measureArrivalBadgeHtml\(o\)/);
  assert.match(fn(legacy, "renderMeasurerDashboard"), /measureArrivalBadgeHtml\(nextTask\)/);
  assert.match(fn(legacy, "renderCalendarEventCard"), /measureArrivalBadgeHtml\(o\)/);
  assert.match(legacy, /arrival\?\.key === 'missed'\) return \{ icon: '🚩'/);
  assert.match(legacy, /measureArrivalStartSweep\(\);/);
  assert.match(fn(stages, "measureVisitBarHtml"), /measureArrivalBannerHtml\(o\)/);
});

test("appointment notices use a single Pacific clock for both start and end even from a remote manager's device", async () => {
  const o = windowOrder({ measurementAt: "2026-12-29T17:00:00Z", measurementWindowEndAt: "2026-12-29T18:00:00Z" });
  const ctx: any = context({id: "mg1", role: "manager"}, [o]);
  // Reproduce a manager's UTC+2 device: existing generic formatter was browser-local,
  // while the measurement window's end already used Los Angeles.
  ctx.fmtDateTime = () => "29.12.2026, 19:00";
  ctx.state.lang = "ru";
  assert.equal(ctx.measureWhenText(o), "29.12.2026, 09:00–10:00");
  const notices: any[] = [];
  ctx.projectClientAutoNotificationsAllowed = () => true;
  ctx.orderEventInfo = () => ({field: "measurementAt", title: "Замер"});
  ctx.clientVisitLink = async () => "https://example.test/visit";
  ctx.getSmsTemplate = () => "Visit scheduled for {date}.";
  ctx.fillTemplate = (template: string, vars: any) => template.replace("{date}", vars.date);
  ctx.clientPortalUrl = () => "https://example.test/portal";
  ctx.db.settings = {};
  ctx.T = (s: string) => s;
  ctx.fmtMoney = () => "0";
  ctx.orderRevenue = () => 0;
  ctx.sendClientOperationalMessage = (...args: any[]) => notices.push(args);
  vm.runInContext(fn(legacy, "smsVars") + "\nasync " + fn(legacy, "notifyClientEventScheduled"), ctx);
  await ctx.notifyClientEventScheduled("o1", "measure");
  assert.equal(notices.length, 1);
  assert.match(notices[0][2], /12\/29\/2026, 09:00–10:00 PT/);
  assert.match(notices[0][4].smsBody, /12\/29\/2026, 09:00–10:00 PT/);
  assert.doesNotMatch(notices[0][2] + notices[0][4].smsBody, /19:00/);
  assert.match(notices[0][1], /ROLANPRO measurement scheduled/);
  assert.match(notices[0][2], /Hi Anna,/);
  assert.doesNotMatch(notices[0][2], /Здравствуйте|назначен/);
  // UTC changes the date, but the customer and Pacific reminders must stay on Friday.
  o.measurementAt = "2027-01-09T00:00:00Z";
  o.measurementWindowEndAt = "2027-01-09T01:00:00Z";
  ctx.fmtDateTime = () => "09.01.2027, 02:00";
  await ctx.notifyClientEventScheduled("o1", "measure");
  assert.equal(notices.length, 2);
  assert.match(notices[1][2], /01\/08\/2027, 16:00–17:00 PT/);
  assert.match(notices[1][4].smsBody, /01\/08\/2027, 16:00–17:00 PT/);
  assert.doesNotMatch(notices[1][2] + notices[1][4].smsBody, /01\/09\/2027|02:00/);

});

test("Pacific measurement date and time remain correct in summer, for exact times and across midnight", () => {
  const ctx: any = context({id: "mg1", role: "manager"}, []);
  ctx.fmtDateTime = () => { throw new Error("browser-local formatter must not be used"); };
  ctx.state.lang = "ru";
  assert.equal(ctx.measureWhenText(windowOrder({ measurementAt: "2026-07-05T16:00:00Z", measurementWindowEndAt: "2026-07-05T17:00:00Z" })), "05.07.2026, 09:00–10:00");
  assert.equal(ctx.measureWhenText(windowOrder({ measurementAt: "2026-12-30T07:30:00Z", measurementWindowEndAt: "2026-12-30T08:30:00Z" })), "29.12.2026, 23:30–30.12.2026, 00:30");
  assert.equal(ctx.measureWhenText(windowOrder({ measurementAt: "2026-12-30T08:00:00Z", measurementWindowEndAt: undefined })), "30.12.2026, 00:00");
  assert.equal(ctx.measureWhenText(windowOrder({ measurementAt: "2026-12-30T08:00:00Z", measurementWindowEndAt: "2026-12-30T07:00:00Z" })), "30.12.2026, 00:00");
  ctx.state.lang = "en";
  assert.equal(ctx.measureWhenText(windowOrder({ measurementAt: "2026-12-29T17:00:00Z", measurementWindowEndAt: "2026-12-29T18:00:00Z" })), "12/29/2026, 09:00–10:00");
});
