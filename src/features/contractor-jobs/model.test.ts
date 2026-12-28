import assert from "node:assert/strict";
import test from "node:test";

import { jobDelivery, jobFailureText, jobLinkOpen, jobOpenQuestions, jobRoomSvg, jobSheetHtml, jobSmsText, jobWhen, normalizeJobDraft, type JobDraft } from "@/features/contractor-jobs/model";
import { jobIdFromToken, jobToken, jobUrl } from "@/features/contractor-jobs/token";

const NOW = new Date("2027-01-10T18:00:00Z");
const CONTRACTOR = "11111111-1111-4111-8111-111111111111";
const raw = {
  orderId: "order-1",
  contractorId: CONTRACTOR,
  address: "  12  Test Street, Los Angeles ",
  startsAt: "2027-01-12T22:30:00Z",
  works: ["Установить монтажный бокс", "", "Провести слаботочный кабель"],
  note: "Парковка во дворе",
  price: 4200,
  scheme: {
    outlet: "",
    rooms: [
      { name: "Ванная", box: "в стене у двери", windows: [{ name: "Окно 1", size: "30 × 40 in", side: "top", cable: "по потолку", price: 900 }] },
      { name: "Спальня", box: "", windows: [{ name: "A", side: "bottom", cable: "по плинтусу" }, { name: "B", side: "diagonal", cable: "" }] },
      { name: "Пусто", windows: [] },
    ],
  },
};
const draft = () => {
  const result = normalizeJobDraft(raw, NOW);
  assert.ok(result.ok);
  return result.value as JobDraft & { scheme: NonNullable<JobDraft["scheme"]> };
};

test("a job keeps only its own fields, so a price cannot travel with it", () => {
  const job = draft();
  assert.equal(job.address, "12 Test Street, Los Angeles");
  assert.deepEqual(job.works, ["Установить монтажный бокс", "Провести слаботочный кабель"]);
  assert.doesNotMatch(JSON.stringify(job), /4200|900|price/);
  assert.equal(job.scheme.rooms.length, 2);
  assert.equal(job.scheme.rooms[1].windows[1].side, "", "an unknown edge is not guessed");
});

test("what is missing is said in words", () => {
  const message = (patch: object) => { const result = normalizeJobDraft({ ...raw, ...patch }, NOW); return result.ok ? "" : result.message; };
  assert.equal(message({ contractorId: "" }), "Выберите подрядчика.");
  assert.equal(message({ address: " " }), "Укажите адрес.");
  assert.equal(message({ startsAt: "" }), "Укажите дату и время.");
  assert.equal(message({ startsAt: "2027-01-08T18:00:00Z" }), "Эта дата уже прошла.");
  assert.equal(message({ works: [" "] }), "Напишите хотя бы одну работу.");
  assert.equal(message({}), "");
});

test("the SMS says when in Los Angeles time, where, what, and gives the link", () => {
  const text = jobSmsText(draft(), "https://crm.test/job/x", "(424) 555-0100");
  assert.match(jobWhen(raw.startsAt), /вт, 12 января, 14:30/);
  assert.match(text, /Когда: вт, 12 января, 14:30/);
  assert.match(text, /Где: 12 Test Street/);
  assert.match(text, /1\. Установить монтажный бокс\n2\. Провести/);
  assert.match(text, /Схема и подтверждение: https:\/\/crm\.test\/job\/x/);
  assert.match(jobSmsText({ ...draft(), scheme: null }, "u", "p"), /Подробности и подтверждение: u/);
});

test("the longest job still fits one Twilio message", () => {
  const result = normalizeJobDraft({ ...raw, address: "д".repeat(400), works: Array.from({ length: 40 }, () => "р".repeat(400)) }, NOW);
  assert.ok(result.ok);
  const text = jobSmsText(result.value, `https://crm.rolan-pro.com/job/${jobToken(CONTRACTOR)}`, "(424) 555-0100");
  assert.ok(text.length < 1600, String(text.length));
  assert.match(text, /И ещё 12, все по ссылке\./);
});

test("the sheet draws only decided edges and lists the rest as questions", () => {
  const job = draft();
  assert.deepEqual(jobOpenQuestions(job.scheme), [
    "Спальня: место монтажного бокса",
    "Спальня, окно 2: с какого края подключение",
    "Спальня, окно 2: как провести кабель",
    "Место розетки для питания",
  ]);
  const svg = jobRoomSvg(job.scheme.rooms[1]);
  assert.equal(svg.match(/cj-svg-edge/g)?.length, 1);
  assert.match(svg, /stroke-dasharray="5 4"/);
  assert.match(svg, /край\?/);
  const html = jobSheetHtml(job);
  assert.match(html, /Подключение: сверху/);
  assert.match(html, /монтажный/);
  assert.doesNotMatch(html, /ящик/i);
  assert.match(html, /Уточнить до начала/);
  assert.equal(jobOpenQuestions(null).length, 0);
  assert.doesNotMatch(jobSheetHtml({ ...job, scheme: null }), /<svg/);
});

test("nothing typed by a person reaches the page as markup", () => {
  const job = draft();
  job.works = ["<img src=x onerror=alert(1)>"];
  job.note = '"><script>1</script>';
  job.scheme.rooms[0].name = "<b>room</b>";
  job.scheme.rooms[0].windows[0].name = "<i>w</i>";
  const html = jobSheetHtml(job);
  assert.doesNotMatch(html, /<img|<script|<b>room|<i>/);
});

test("delivery is the operator's answer", () => {
  assert.equal(jobDelivery("queued", false).tone, "wait");
  assert.equal(jobDelivery("sent", false).label, "Отправлено, доставка ещё не подтверждена");
  assert.equal(jobDelivery("delivered", false).tone, "good");
  assert.equal(jobDelivery("undelivered", false).label, "Не доставлено");
  assert.equal(jobDelivery(null, true).label, "Не отправлено");
});

test("the link is signed and closes two weeks after the job", () => {
  assert.equal(jobIdFromToken(jobToken(CONTRACTOR)), CONTRACTOR);
  assert.equal(jobIdFromToken(`${CONTRACTOR}.aaaaaaaaaaaaaaaaaaaaaa`), null);
  assert.equal(jobIdFromToken(CONTRACTOR), null);
  assert.match(jobUrl(CONTRACTOR), /\/job\/11111111-/);
  const starts = new Date(raw.startsAt);
  assert.equal(jobLinkOpen(starts, new Date("2027-01-26T00:00:00Z")), true);
  assert.equal(jobLinkOpen(starts, new Date("2027-01-27T00:00:00Z")), false);
});

test("a failed SMS is explained in plain words", () => {
  assert.equal(jobFailureText("30003"), "Телефон выключен или вне сети. Лучше позвонить (код 30003)");
  assert.equal(jobFailureText("39999"), "Оператор связи не доставил SMS. Лучше позвонить (код 39999)");
  assert.equal(jobFailureText(null), "Оператор связи не доставил SMS. Лучше позвонить");
});
