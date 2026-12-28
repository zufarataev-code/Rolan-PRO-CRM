import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync("private/legacy/contractor-job.js", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const wall = (stages.match(/function officeWallParts[\s\S]*?\n}\nfunction officeWallIso[\s\S]*?\n}\n/) || [""])[0];

type Call = { path: string; body: Record<string, unknown> | null };

function load({ role = "owner", jobs = [] as object[], phone = "+1 310 555 0142" } = {}) {
  const smart = (id: string, name: string, connection: object) => ({ id, name, width: 1016, height: 1270, measureScope: "smart_film", smart: { blockPlacement: "ceiling", ...connection } });
  const order = {
    id: "o1", number: "R-1", clientId: "c1", status: "installation_scheduled", address: "12 Test Street",
    extraExpenses: [{ id: "e1", name: "Илья Тестов" }],
    serviceSchedules: [{ id: "s1", installationAt: "2099-01-12T22:30:00.000Z", hiredNames: ["Илья Тестов"] }],
    measurements: { rooms: [
      { id: "r1", name: "Спальня", windows: [smart("w1", "Окно 1", { connectionPointSide: "bottom" }), smart("w2", "Окно 2", { connectionPointSide: "top" })] },
      { id: "r2", name: "Кухня", windows: [{ id: "w3", name: "Окно 3", width: 900, height: 900, measureScope: "solar_film" }] },
    ] },
  };
  const calls: Call[] = [];
  const answers: Record<string, unknown> = {
    "/api/v1/contractors": { items: [{ id: "k1", name: "Илья Тестов", trades: ["electrician"], phone, active: true }, { id: "k2", name: "Пётр Пример", trades: ["silicone"], phone: "+1 310 555 0143", active: true }] },
    "/api/v1/contractor-jobs?order=o1": { smsReady: true, jobs },
    "/api/v1/contractor-jobs/preview": { jobId: "j1", to: { name: "Илья Тестов", phone }, text: "RolanPRO: задание <b>", sheet: "<div>лист</div>", questions: ["x"], smsReady: true },
    "/api/v1/contractor-jobs": { smsReady: true, jobs: [{ id: "j1", contractorId: "k1", name: "Илья Тестов", phone, when: "вт", startsAt: "2099-01-12T22:30:00.000Z", details: {}, delivery: { tone: "wait", label: "Отправлено, доставка ещё не подтверждена", reason: "" }, openedAt: null, confirmedAt: null }] },
  };
  const context = vm.createContext({
    state: { modal: null as string | null }, db: { settings: { inputUnits: "inches" } }, Intl, Date, setTimeout: () => 0,
    CLOSED_PROJECT_STATUSES: ["completed"],
    SMART_CONNECTION_TEMPLATES: [{ blockLocation: "Server / low-voltage room", wirePath: "Each zone home-run" }],
    currentUser: () => ({ id: "u", role }), getOrder: () => order, orderAddress: () => order.address,
    academyEsc: (value: unknown) => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"),
    historyHiredOnProject: () => order.extraExpenses, projectLines: () => [{ name: "Силикон", hiredNames: ["Пётр Пример"] }], projectLineQtyText: () => "12 ft",
    projectWindowsWord: () => "окна", windowSizeEntered: () => true, measureMmToInput: (mm: number) => Math.round(mm / 25.4),
    preservePositionForNextRender: () => {}, projectRefreshWhenTyped: (done: () => void) => done(), render: () => {}, closeModal: () => { context.state.modal = null; },
    fetch: async (path: string, options: { body?: string }) => { calls.push({ path, body: options.body ? JSON.parse(options.body) : null }); return { ok: true, json: async () => ({ data: answers[path] }) }; },
  });
  vm.runInContext(`${wall}${source}`, context);
  return { context, order, calls };
}

test("the window opens on the hired person with his own planned date and the electrician's works", async () => {
  const { context } = load();
  await context.openContractorJob("o1");
  const draft = context.state.contractorJob.window.draft;
  assert.equal(draft.contractorId, "k1");
  assert.equal(draft.startsAt, "2099-01-12T22:30:00.000Z");
  assert.match(draft.works, /Установить монтажный бокс\nПровести слаботочный кабель от бокса до окон: 2 окна\nУстановить розетку/);
  assert.equal(draft.withScheme, true);
  assert.equal(draft.scheme.rooms.length, 1, "only smart film rooms are wired");
  assert.doesNotMatch(context.state.modal, /ящик/i);
});

test("«сверху» written by the program itself is not taken for a decision", async () => {
  const { context } = load();
  await context.openContractorJob("o1");
  const [first, second] = context.state.contractorJob.window.draft.scheme.rooms[0].windows;
  assert.equal(first.side, "bottom");
  assert.equal(second.side, "");
  assert.equal(context.state.contractorJob.window.draft.scheme.rooms[0].box, "", "the ceiling default is not a place for the box");
  assert.equal(context.contractorJobSide({ smart: { connectionPointSide: "top", connectionPointDetail: "по замеру" } }), "top");
});

test("a moved date in the project wins over the date of the last notice", async () => {
  const last = { id: "j", contractorId: "k1", name: "Илья Тестов", startsAt: "2099-01-05T18:00:00.000Z", details: {}, delivery: { tone: "ok", label: "Доставлено", reason: "" } };
  const { context, order } = load({ jobs: [last] });
  await context.openContractorJob("o1");
  assert.equal(context.state.contractorJob.window.draft.startsAt, "2099-01-12T22:30:00.000Z");
  order.serviceSchedules = [];
  await context.openContractorJob("o1");
  assert.equal(context.state.contractorJob.window.draft.startsAt, last.startsAt, "with no planned date the last notice is the start");
});

test("equal windows of one row are all wired, and only a written place or route is taken from the project", async () => {
  const { context, order } = load();
  const room = order.measurements.rooms[0] as { smartSystem?: object; windows: Array<{ qty?: number }> };
  room.windows[0].qty = 3;
  room.smartSystem = { powerSupplyLocation: "шкаф в коридоре", wirePath: "Each zone home-run" };
  await context.openContractorJob("o1");
  const draft = context.state.contractorJob.window.draft;
  assert.deepEqual(Array.from(draft.scheme.rooms[0].windows, (item: { name: string }) => item.name), ["Окно 1 · 1", "Окно 1 · 2", "Окно 1 · 3", "Окно 2"]);
  assert.match(draft.works, /до окон: 4 /);
  assert.equal(draft.scheme.rooms[0].box, "шкаф в коридоре");
  assert.equal(draft.scheme.rooms[0].windows[0].cable, "", "a template phrase is not a decision");
});

test("nothing leaves before the preview, and the send carries exactly what was shown", async () => {
  const { context, calls } = load();
  await context.openContractorJob("o1");
  await context.contractorJobSend();
  assert.equal(calls.some(call => call.path === "/api/v1/contractor-jobs"), false);
  context.contractorJobSetScheme(0, "all", "side", "left");
  context.contractorJobSetScheme(0, -1, "box", "в стене");
  await context.contractorJobPreview();
  assert.match(context.state.modal, /Отправить SMS/);
  assert.match(context.state.modal, /RolanPRO: задание &lt;b>/);
  assert.equal(calls.some(call => call.path === "/api/v1/contractor-jobs"), false);
  await context.contractorJobSend();
  const sent = calls.filter(call => call.path === "/api/v1/contractor-jobs");
  assert.equal(sent.length, 1);
  const body = sent[0].body as { jobId: string; text: string; draft: { scheme: { rooms: Array<{ box: string; windows: Array<{ side: string }> }> } } };
  assert.equal(body.jobId, "j1");
  assert.equal(body.text, "RolanPRO: задание <b>");
  assert.equal(body.draft.scheme.rooms[0].box, "в стене");
  assert.deepEqual(body.draft.scheme.rooms[0].windows.map(item => item.side), ["left", "left"]);
  assert.match(context.state.modal, /доставка ещё не подтверждена/);
});

test("another person gets his own works, and typed text is never replaced", async () => {
  const { context } = load();
  await context.openContractorJob("o1");
  context.contractorJobPick("k2");
  const draft = context.state.contractorJob.window.draft;
  assert.equal(draft.works, "Силикон, 12 ft");
  assert.equal(draft.startsAt, "", "another person's date is not a guess");
  assert.equal(draft.withScheme, false);
  context.contractorJobSet("works", "Своё");
  context.contractorJobPick("k1");
  assert.equal(draft.works, "Своё");
});

test("the project bar says what really happened to the SMS", async () => {
  const job = { id: "j", contractorId: "k1", name: "Илья Тестов", when: "вт, 12 января, 14:30", startsAt: "2099-01-12T22:30:00.000Z", delivery: { tone: "bad", label: "Не доставлено", reason: "Twilio undelivered, code 30003" }, openedAt: null, confirmedAt: null };
  const { context, order } = load({ jobs: [job] });
  assert.equal(context.contractorJobBarHtml(order), "", "nothing is claimed before the server has answered");
  await context.contractorJobLoad("o1");
  assert.match(context.contractorJobBarHtml(order), /Не доставлено[\s\S]*code 30003/);
  order.serviceSchedules[0].installationAt = "2099-01-13T22:30:00.000Z";
  assert.match(context.contractorJobBarHtml(order), /Дата в проекте изменилась/);

  const none = load();
  await none.context.contractorJobLoad("o1");
  assert.match(none.context.contractorJobBarHtml(none.order), /Задание ещё не отправлено/);
  none.order.status = "completed";
  assert.equal(none.context.contractorJobBarHtml(none.order), "");
});

test("installers and measurers have neither the bar nor the window", async () => {
  const { context, order, calls } = load({ role: "installer" });
  assert.equal(context.contractorJobBarHtml(order), "");
  await context.openContractorJob("o1");
  assert.equal(context.state.modal, null);
  assert.equal(calls.length, 0);
});
