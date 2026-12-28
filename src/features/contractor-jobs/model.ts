/**
 * «Задание подрядчику»: a job notice for an outside worker (electrician, painter, silicone man).
 * Owner, 2026-12-27: «почему мы из СРМ не можем уведомления отправить, это ведь должно быть предусмотрено».
 *
 * Pure helpers shared by the API, the contractor's page and the preview in the CRM. A notice never holds
 * money: there is no field for a price, so the client's price cannot reach the contractor from here.
 */

import { JOB_SHEET_CSS } from "@/features/contractor-jobs/sheet-css";

export type JobSide = "" | "top" | "bottom" | "left" | "right" | "custom";
export type JobWindow = { name: string; size: string; side: JobSide; cable: string };
export type JobRoom = { name: string; box: string; windows: JobWindow[] };
/** The electrician's sheet of a smart film project. An empty string means nobody has decided it yet. */
export type JobScheme = { outlet: string; rooms: JobRoom[] };

export type JobDraft = {
  orderId: string;
  contractorId: string;
  address: string;
  startsAt: string;
  works: string[];
  note: string;
  scheme: JobScheme | null;
};

export const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const JOB_TIME_ZONE = "America/Los_Angeles";
/** The page with the client's address closes two weeks after the job. */
export const JOB_LINK_DAYS = 14;
export const UNKNOWN = "уточнить";

const LIMITS = { address: 240, work: 200, works: 20, note: 500, place: 160, name: 80, size: 40, rooms: 20, windows: 120 } as const;
const SIDES: Record<Exclude<JobSide, "">, string> = { top: "сверху", bottom: "снизу", left: "слева", right: "справа", custom: "особая точка" };

const line = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

export function jobSideText(side: JobSide) {
  return side ? SIDES[side] : UNKNOWN;
}

function normalizeScheme(value: unknown): JobScheme | null {
  if (!value || typeof value !== "object") return null;
  const raw = record(value);
  const rooms = list(raw.rooms).slice(0, LIMITS.rooms).map((entry, index): JobRoom => {
    const room = record(entry);
    return {
      name: line(room.name, LIMITS.name) || `Комната ${index + 1}`,
      box: line(room.box, LIMITS.place),
      windows: list(room.windows).slice(0, LIMITS.windows).map((item, number): JobWindow => {
        const win = record(item);
        const side = String(win.side ?? "");
        return {
          name: line(win.name, LIMITS.name) || `Окно ${number + 1}`,
          size: line(win.size, LIMITS.size),
          side: side in SIDES ? (side as JobSide) : "",
          cable: line(win.cable, LIMITS.place),
        };
      }),
    };
  }).filter((room) => room.windows.length);
  return rooms.length ? { outlet: line(raw.outlet, LIMITS.place), rooms } : null;
}

export function normalizeJobDraft(body: unknown, now = new Date()): { ok: true; value: JobDraft } | { ok: false; message: string } {
  const raw = record(body);
  const orderId = line(raw.orderId, 120);
  const contractorId = line(raw.contractorId, 40);
  if (!/^[A-Za-z0-9_-]{2,120}$/.test(orderId)) return { ok: false, message: "Проект не найден." };
  if (!JOB_ID.test(contractorId)) return { ok: false, message: "Выберите подрядчика." };
  const address = line(raw.address, LIMITS.address);
  if (!address) return { ok: false, message: "Укажите адрес." };
  const at = new Date(typeof raw.startsAt === "string" ? raw.startsAt : "");
  if (Number.isNaN(at.getTime())) return { ok: false, message: "Укажите дату и время." };
  // A job that started an hour ago can still be sent; yesterday's date is a mistake.
  if (at.getTime() < now.getTime() - 12 * 3_600_000) return { ok: false, message: "Эта дата уже прошла." };
  const works = list(raw.works).map((item) => line(item, LIMITS.work)).filter(Boolean).slice(0, LIMITS.works);
  if (!works.length) return { ok: false, message: "Напишите хотя бы одну работу." };
  return { ok: true, value: { orderId, contractorId, address, startsAt: at.toISOString(), works, note: line(raw.note, LIMITS.note), scheme: normalizeScheme(raw.scheme) } };
}

export function jobWhen(startsAt: string) {
  const parts = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("ru-RU", { timeZone: JOB_TIME_ZONE, ...options }).format(new Date(startsAt));
  return `${parts({ weekday: "short" })}, ${parts({ day: "numeric", month: "long" })}, ${parts({ hour: "2-digit", minute: "2-digit", hour12: false })}`;
}

const SMS_WORKS = 8;

/** The SMS exactly as it goes: when, where, what, and the link to the sheet with «Подтверждаю». */
export function jobSmsText(draft: JobDraft, url: string, companyPhone: string) {
  const shown = draft.works.slice(0, SMS_WORKS).map((work, index) => `${index + 1}. ${work.length > 90 ? `${work.slice(0, 89).trimEnd()}…` : work}`);
  if (draft.works.length > SMS_WORKS) shown.push(`И ещё ${draft.works.length - SMS_WORKS}, все по ссылке.`);
  return [
    "RolanPRO: задание на объект",
    `Когда: ${jobWhen(draft.startsAt)}`,
    `Где: ${draft.address}`,
    "Что сделать:",
    ...shown,
    `${draft.scheme ? "Схема и подтверждение" : "Подробности и подтверждение"}: ${url}`,
    `Вопросы: ${companyPhone}`,
  ].join("\n");
}

const numbers = (values: number[]) => values.join(", ");

/** What nobody has decided yet. It goes on the sheet as a question, never as a guess. */
export function jobOpenQuestions(scheme: JobScheme | null): string[] {
  if (!scheme) return [];
  const questions: string[] = [];
  for (const room of scheme.rooms) {
    if (!room.box) questions.push(`${room.name}: место монтажного бокса`);
    const missing = (field: "side" | "cable") => room.windows.flatMap((win, index) => (win[field] ? [] : [index + 1]));
    const words = (found: number[]) => (room.windows.length === 1 ? "" : `, ${found.length === 1 ? "окно" : "окна"} ${numbers(found)}`);
    const sides = missing("side");
    if (sides.length) questions.push(`${room.name}${words(sides)}: с какого края подключение`);
    const cables = missing("cable");
    if (cables.length) questions.push(`${room.name}${words(cables)}: как провести кабель`);
  }
  if (!scheme.outlet) questions.push("Место розетки для питания");
  return questions;
}

const esc = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] as string);

const COLUMNS = 3;
const ROW = 138;

/**
 * One room, no scale: the box on the left, the windows in rows, the thick bar on the edge that is connected,
 * the cable from the box to that edge. A window whose edge is not decided is dashed and has no cable.
 */
export function jobRoomSvg(room: JobRoom) {
  const rows = Math.ceil(room.windows.length / COLUMNS);
  const height = 34 + rows * ROW;
  const boxY = 34 + 50;
  const riser = 96;
  const shapes: string[] = [];
  const cables: string[] = [];
  const reached: number[] = [boxY + 26];
  room.windows.forEach((win, index) => {
    const column = index % COLUMNS;
    const top = 34 + Math.floor(index / COLUMNS) * ROW;
    const x = 116 + column * 76;
    const y = top + 26;
    const w = 60;
    const h = 80;
    const high = top + 8;
    const low = y + h + 14;
    shapes.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"${win.side ? "" : ' stroke-dasharray="5 4"'}/>`);
    shapes.push(`<text x="${x + w / 2}" y="${y + h / 2 + (win.side ? 6 : 0)}" text-anchor="middle" class="cj-svg-number">${index + 1}</text>`);
    if (!win.side) {
      shapes.push(`<text x="${x + w / 2}" y="${y + h / 2 + 18}" text-anchor="middle">край?</text>`);
      return;
    }
    const bus = win.side === "bottom" ? low : high;
    reached.push(bus);
    const bars: Record<string, string> = {
      top: `M${x} ${y}h${w}`, bottom: `M${x} ${y + h}h${w}`, left: `M${x} ${y}v${h}`, right: `M${x + w} ${y}v${h}`, custom: `M${x + w / 2 - 8} ${y}h16`,
    };
    const drops: Record<string, string> = {
      top: `V${y}`, custom: `V${y}`, bottom: `V${y + h}`, left: `V${y + h / 2}H${x}`, right: `V${y + h / 2}H${x + w}`,
    };
    const drop = win.side === "left" ? x - 7 : win.side === "right" ? x + w + 7 : x + w / 2;
    cables.push(`<path d="M${riser} ${bus}H${drop}${drops[win.side]}" class="cj-svg-cable"/>`);
    shapes.push(`<path d="${bars[win.side]}" class="cj-svg-edge"/>`);
  });
  if (cables.length) cables.unshift(`<path d="M76 ${boxY + 26}H${riser}M${riser} ${Math.min(...reached)}V${Math.max(...reached)}" class="cj-svg-cable"/>`);
  return `<svg class="cj-svg" viewBox="0 0 344 ${height}" role="img" aria-label="${esc(`Схема: ${room.name}`)}">`
    + `<path d="M6 22H338M6 ${height - 6}H338" stroke="currentColor" stroke-width="1" opacity=".45"/><text x="6" y="15">потолок</text>`
    + cables.join("") + shapes.join("")
    + `<rect x="10" y="${boxY}" width="66" height="52" rx="3" class="cj-svg-box"/><text x="43" y="${boxY + 23}" text-anchor="middle" class="cj-svg-boxtext">монтажный</text><text x="43" y="${boxY + 37}" text-anchor="middle" class="cj-svg-boxtext">бокс</text>`
    + "</svg>";
}

const value = (text: string) => (text ? esc(text) : `<mark class="cj-unknown">${UNKNOWN}</mark>`);

/** The sheet the contractor opens and the CRM shows before sending: one renderer, so both see the same thing. */
export function jobSheetHtml(job: Pick<JobDraft, "works" | "note" | "scheme">) {
  const { scheme } = job;
  const rooms = scheme ? scheme.rooms.map((room) => `<section class="cj-room"><h3>${esc(room.name)}</h3>${jobRoomSvg(room)}
      <p><b>Монтажный бокс:</b> ${value(room.box)}</p>
      <ol class="cj-windows">${room.windows.map((win) => `<li><b>${esc(win.name)}</b>${win.size ? ` <span class="cj-size">${esc(win.size)}</span>` : ""}<br>Подключение: ${win.side ? esc(jobSideText(win.side)) : value("")}. Кабель: ${value(win.cable)}</li>`).join("")}</ol></section>`).join("") : "";
  const questions = jobOpenQuestions(scheme);
  return `<style>${JOB_SHEET_CSS}</style><div class="cj-sheet">
    <section><h2>Что сделать</h2><ol class="cj-works">${job.works.map((work) => `<li>${esc(work)}</li>`).join("")}</ol>${job.note ? `<p class="cj-note"><b>Важно:</b> ${esc(job.note)}</p>` : ""}</section>
    ${scheme ? `<section><h2>Схема электромонтажа</h2><p class="cj-legend"><span class="cj-key cj-key-edge"></span>край подключения <span class="cj-key cj-key-cable"></span>слаботочный кабель</p>${rooms}
      <p><b>Розетка для питания:</b> ${value(scheme.outlet)}</p></section>` : ""}
    ${questions.length ? `<section class="cj-ask"><h2>Уточнить до начала</h2><ul>${questions.map((question) => `<li>${esc(question)}</li>`).join("")}</ul></section>` : ""}
    ${scheme ? '<p class="cj-foot">Схема без масштаба: где стоит бокс, написано под рисунком. Плёнку и подключение зон делает RolanPRO.</p>' : ""}
  </div>`;
}

export type JobDelivery = { tone: "wait" | "good" | "bad"; label: string };

/** What really happened to the SMS, from the operator's answer, not from the fact that a button was pressed. */
export function jobDelivery(status: string | null, failed: boolean): JobDelivery {
  if (!status) return failed ? { tone: "bad", label: "Не отправлено" } : { tone: "wait", label: "Отправляется" };
  const code = status.toLowerCase();
  if (code === "delivered" || code === "read") return { tone: "good", label: "Доставлено" };
  if (["undelivered", "failed", "canceled"].includes(code)) return { tone: "bad", label: "Не доставлено" };
  return { tone: "wait", label: "Отправлено, доставка ещё не подтверждена" };
}

export function jobLinkOpen(startsAt: Date, now = new Date()) {
  return now.getTime() < startsAt.getTime() + JOB_LINK_DAYS * 86_400_000;
}

const FAILURES: Record<string, string> = {
  "30003": "Телефон выключен или вне сети",
  "30004": "Номер не принимает наши SMS",
  "30005": "Такого номера нет",
  "30006": "На этот номер SMS не приходят, похоже на городской",
  "30007": "Оператор связи отфильтровал сообщение",
};

/** Why the SMS did not arrive, in words the office can act on. The code stays for support. */
export function jobFailureText(code: string | null) {
  const known = code ? FAILURES[code] : "";
  return `${known || "Оператор связи не доставил SMS"}. Лучше позвонить${code ? ` (код ${code})` : ""}`;
}
