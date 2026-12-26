/**
 * Общая схема смарт-проекта для клиента, пока размеры скрыты.
 *
 * Owner, 2026-12-21: «в КП только квадратура, предложение и как бы общая схема подключения на примере
 * одного офиса, чтобы он понимал. Пульт, настенный выключатель и блок питания в потолочном пространстве…
 * и какой вольтаж, как работает. И плюс голосовое управление». «Он автоматически формируется… на основании
 * тех данных, которые мы будем добавлять в CRM».
 *
 * Считается на сервере по полному замеру, а клиенту уходит только итог: общая площадь, сколько помещений
 * и как стекло управляется. Размеров, отдельных стёкол и их числа здесь нет и быть не должно.
 */
import { lineSqft } from "@/features/proposals/hide-sizes";
import {
  confirmedSmartSpecs,
  inferredMode,
  inferredSwitch,
  proposalItemDirection,
  snapshotWindows,
  type SmartControlMode,
  type SmartSwitch,
} from "@/features/proposals/service-showcase";

export type SmartOverview = {
  /** Общая площадь смарт-плёнки в КП, sq ft. */
  sqft: number;
  /** Сколько помещений в смарт-проекте. */
  rooms: number;
  /** Как стекло включается: всё помещение сразу или по зонам. */
  mode: SmartControlMode;
  control: SmartSwitch;
  /** Есть ли в КП выключатель на стену: он отдельная платная строка, без неё его на схеме нет. */
  wallSwitch: boolean;
  /** На примере чего показана схема. */
  place: "office" | "room";
};

const OFFICE = /office|conference|meeting|suite|reception|офис|кабинет|переговор|конференц|ресепш/i;

const most = <T extends string>(values: T[], first: T, second: T): T =>
  (values.filter((value) => value === first).length >= values.filter((value) => value === second).length ? first : second);

const WALL_SWITCH = /(wall|wi-?fi|smart|lutron|extra|additional)[\s-]*(mounted\s*)?(light\s*)?switch(es)?\b|выключател/i;

/**
 * В КП есть выключатель на стену (Owner, 2026-12-20: «один доп выключатель на стену к пульту (пульт идёт
 * в комплекте с блоком)»). Строка из замера помечена ролью `switch`; добавленную руками узнаём по названию.
 * Опция, которую клиент не отметил, не считается.
 */
export function hasWallSwitch(items: any[] | null | undefined): boolean {
  return (Array.isArray(items) ? items : []).some((item) =>
    item?.client_selected !== false
    && (item?.dynamic_fields?.smart_role === "switch" || [item?.title_en, item?.title_ru, item?.title].some((title) => WALL_SWITCH.test(String(title ?? "")))));
}

export function smartOverview(items: any[] | null | undefined): SmartOverview | null {
  const smart = (Array.isArray(items) ? items : []).filter((item) => proposalItemDirection(item) === "smart");
  const chosen = smart.filter((item) => item?.client_selected !== false);
  // Электрика и блок тоже «smart» по названию, а площадь есть только у строки плёнки.
  const films = chosen.filter((item) => item?.item_kind === "film" || snapshotWindows(item).length > 0);
  const sqft = Math.round(films.reduce((sum, item) => sum + lineSqft(item), 0) * 10) / 10;
  if (!(sqft > 0)) return null;

  const rooms = new Map<string, { multi: boolean; wifi: boolean; known: boolean }>();
  for (const item of films) {
    const windows = snapshotWindows(item);
    for (const win of windows.length ? windows : [{}]) {
      const name = String(win?.room_name || item?.room_name || "").trim() || "Project";
      const room = rooms.get(name) ?? { multi: false, wifi: false, known: false };
      if (win?.smart) {
        room.known = true;
        room.multi ||= win.smart.control_mode === "multi";
        room.wifi ||= win.smart.control === "wifi";
      }
      rooms.set(name, room);
    }
  }
  // Схема — та, что у большинства помещений; у старых КП без данных замера — по названиям строк.
  const known = [...rooms.values()].filter((room) => room.known);
  return {
    sqft,
    rooms: rooms.size,
    mode: known.length ? most(known.map((room) => (room.multi ? "multi" : "group")), "group", "multi") : inferredMode(chosen),
    control: known.length ? most(known.map((room) => (room.wifi ? "wifi" : "wired")), "wifi", "wired") : inferredSwitch(chosen),
    wallSwitch: hasWallSwitch(items),
    place: [...rooms.keys()].some((name) => OFFICE.test(name)) ? "office" : "room",
  };
}

type Localized = { en: string; ru: string };
const L = (en: string, ru: string): Localized => ({ en, ru });

const confirmed = (label: string) => confirmedSmartSpecs().find((spec) => spec.label.en === label)?.value;

/**
 * Что написано рядом со схемой: пять частей системы и вольтаж. Числа — только подтверждённые
 * (`SMART_SPECS`): питание от сети; напряжение на плёнку появится само, когда его подтвердит поставщик.
 * Без строки выключателя в КП нет ни его, ни голоса: голосом управляет Wi-Fi выключатель.
 */
export function smartSchemeParts(overview: SmartOverview) {
  const power = confirmed("Power in") ?? L("", "");
  const film = confirmed("Voltage to the film");
  const wifi = overview.control === "wifi";
  const multi = overview.mode === "multi";
  const parts = [
    {
      key: "power",
      title: L("Power supply", "Блок питания"),
      text: L(
        `Hidden in the ceiling space. Power in: ${power.en}.${film ? ` To the film: ${film.en}.` : ""}`,
        `Спрятан в потолочном пространстве. Питание: ${power.ru}.${film ? ` На плёнку: ${film.ru}.` : ""}`,
      ),
    },
    {
      key: "film",
      title: L("Smart film on the glass", "Смарт-плёнка на стекле"),
      text: multi
        ? L("Power on: clear. Power off: frosted and private. Each zone switches on its own.", "С питанием прозрачная, без питания матовая. Каждая зона включается отдельно.")
        : L("Power on: clear. Power off: frosted and private. All glass in the room switches together.", "С питанием прозрачная, без питания матовая. Все стёкла помещения включаются вместе."),
    },
    {
      key: "switch",
      title: wifi ? L("Wi-Fi wall switch", "Настенный Wi-Fi выключатель") : L("Wall switch", "Настенный выключатель"),
      text: wifi
        ? L("One touch on the wall, or the app on your phone.", "Одно касание на стене или приложение в телефоне.")
        : L("One touch on the wall turns the glass clear or private.", "Одно касание на стене, и стекло прозрачное или матовое."),
    },
    {
      key: "remote",
      title: L("Remote control", "Пульт"),
      text: L("Comes with the power supply. Works without wires.", "Идёт в комплекте с блоком питания. Работает без проводов."),
    },
    {
      key: "voice",
      title: L("Voice control", "Голосовое управление"),
      text: wifi
        ? L("Just ask Alexa, Google Assistant or Siri.", "Просто попросите Alexa, Google Assistant или Siri.")
        : L("Alexa, Google Assistant or Siri. Available with a Wi-Fi switch.", "Alexa, Google Assistant или Siri. Доступно с Wi-Fi выключателем."),
    },
  ] as const;
  return parts.filter((part) => overview.wallSwitch || (part.key !== "switch" && part.key !== "voice"));
}

/** Технические данные рядом со схемой: без выключателя в КП управление — только пульт. */
export function smartSpecsFor(overview: SmartOverview | null | undefined) {
  return confirmedSmartSpecs().map((spec) =>
    overview && !overview.wallSwitch && spec.label.en === "Control" ? { ...spec, value: L("Remote", "Пульт") } : spec);
}

export const SMART_SCHEME_TEXT = {
  kicker: L("General wiring scheme", "Общая схема подключения"),
  titleOffice: L("How it works, on the example of one office", "Как это работает, на примере одного офиса"),
  titleRoom: L("How it works, on the example of one room", "Как это работает, на примере одного помещения"),
  total: L("of smart film in total", "смарт-плёнки всего"),
  ceiling: L("Ceiling space", "Потолочное пространство"),
  on: L("Power on: clear glass", "Питание включено: стекло прозрачное"),
  off: L("Power off: private glass", "Питание выключено: стекло матовое"),
  phrase: L("“Make the glass private”", "«Сделай стекло матовым»"),
  note: L(
    "This is a general scheme. Exact glass sizes and the detailed wiring drawing open after you approve the proposal.",
    "Это общая схема. Точные размеры стёкол и подробный чертёж подключения откроются после согласования.",
  ),
};
