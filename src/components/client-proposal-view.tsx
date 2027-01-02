"use client";

import { useEffect, useState, type ComponentProps, type ReactNode } from "react";

import { HolidayLogoAccent } from "@/components/holiday-decor";
import type { HolidayDecor } from "@/features/holidays/holiday-calendar";

import { filmSpecChips, itemIncludedLabel, itemSpecChips } from "./proposal-item-display";
import { ProposalCover, ProposalServiceShowcase, proposalDirectionSteps } from "./proposal-service-showcase";
import { allRoomsDeferred, choiceLabelOfFields, choiceOptionOfFields, pickChoiceOption } from "@/features/proposals/choice-groups";
import { OfferDiscountLines, ProposalOfferBlock, offerPrintNote } from "./proposal-offer-block";
import { ProposalScenarioTotals } from "./proposal-scenario-totals";
import { promoLineDollars, selectedVolume } from "@/features/proposals/promo-offer";
import { proposalScenarioTotals } from "@/features/proposals/scenario-totals";
import { SmartPrintDeck, SmartProposalStory, type SmartStoryLine } from "./smart-proposal-story";
import { smartBaseLines } from "@/features/proposals/smart-base";
import { SolarPrintDeck, SolarProposalStory } from "./solar-proposal-story";
import { DECORATIVE_STORY } from "@/features/proposals/decorative-story";
import type { FilmStory } from "@/features/proposals/film-story";
import { warrantyLine, type ProposalWarranty } from "@/features/proposals/warranty";
import { SAFETY_STORY } from "@/features/proposals/safety-story";
import { SOLAR_STORY } from "@/features/proposals/solar-story";
import { formatProposalDate } from "@/features/proposals/proposal-date";
import {
  proposalDirections,
  proposalItemDirection,
  smartFilmColor,
  smartPassportLinks,
  type ProposalDirection,
} from "@/features/proposals/service-showcase";

/** Продающее КП по направлению: солнцезащитная, декоративная, защитная плёнка. */
const FILM_STORIES: Record<string, FilmStory> = {
  solar: SOLAR_STORY,
  decorative: DECORATIVE_STORY,
  safety: SAFETY_STORY,
};

type ClientProposalViewProps = {
  initialProposal: any;
  language?: "en" | "ru";
  onAgreementSigned?: () => void;
  /** Today's holiday decor (Santa hat in December…), already filtered by the owner's switch. */
  holiday?: HolidayDecor | null;
  depositRequired?: boolean;
  /**
   * Owner, 2026-12-18: while the КП is reworked the client signs nothing —
   * «Approve» goes straight to the deposit. True brings the signature back.
   */
  signatureRequired?: boolean;
  /** Staff preview: controls stay visible and do nothing. */
  staffPreview?: boolean;
};

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(value);
}

function formatDate(value: string | null | undefined, language: "en" | "ru" = "en") {
  return formatProposalDate(value, language);
}

/** Owner's rule «КП действует 5 дней»: the date the server worked out; "" when there is none (no line then). */
function validThroughText(proposal: any, language: "en" | "ru" = "en") {
  const value = proposal?.valid_through ?? null;
  return value ? formatProposalDate(value, language) : "";
}

async function parseProposal(response: Response) {
  const payload = (await response.json().catch(() => null)) as
    | {
        data?: {
          proposal?: any;
        };
        errors?: Array<{ message?: string }>;
      }
    | null;

  if (!response.ok || !payload?.data?.proposal) {
    throw new Error(payload?.errors?.[0]?.message ?? "Request failed.");
  }

  return payload.data.proposal;
}

function parseNumber(value: unknown) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }

  if (typeof value === "string") {
    const normalized = value.trim();
    if (!normalized) {
      return 0;
    }

    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  return 0;
}

/**
 * Клиент компании находится в США и читает документ на английском.
 *
 * Позиции приходят из старой системы, где размеры записаны в
 * миллиметрах, а названия проёмов по-русски: «Окно 1 · 1016 × 1778».
 * Американский клиент не понимает ни того, ни другого — в договоре на
 * несколько тысяч долларов это выглядит как чужой документ.
 *
 * Переводим при показе, не трогая данные: перевод в базе потребовал бы
 * переноса всех прежних предложений и сломал бы уже отправленные.
 */
const MM_PER_INCH = 25.4;

function millimetresToInches(value: number) {
  const inches = value / MM_PER_INCH;
  const rounded = Math.round(inches * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * Характеристики плёнки для клиента.
 *
 * Показываются только заполненные: у собственной линейки MAGNITRONIC
 * PRIME есть реальные замеры, у чужих брендов данных может не быть.
 * Пустое поле честнее выдуманного — раньше система угадывала VLT по
 * цифре в названии и отправляла догадку в документ, по которому
 * клиент платит.
 */
/**
 * Описание услуги по направлению.
 *
 * Клиент принимает решение на десятки тысяч, видя только строку
 * «Window 1 — Titan Prime, $311». Он не знает, что именно делают,
 * сколько это занимает и что получится в итоге.
 *
 * Тексты постоянные и одинаковы для всех предложений одного
 * направления, поэтому живут в коде, а не пишутся менеджером заново.
 */
const SERVICE_INTROS: Record<string, { title: string; body: string; points: string[] }> = {
  solar: {
    title: "Solar control film",
    body:
      "A multi-layer film applied to the inside of your existing glass. It reflects heat and blocks ultraviolet light while keeping the view clear.",
    points: [
      "Rooms stay cooler in the afternoon, air conditioning runs less",
      "Blocks 99% of UV — floors, art and furniture stop fading",
      "Glass stays clear: no mirrored look unless you choose one",
      "Installed from inside, no scaffolding, no mess",
    ],
  },
  protective: {
    title: "Safety & security film",
    body:
      "A thick laminate bonded to the glass. On impact the glass still breaks, but the fragments stay attached to the film instead of falling.",
    points: [
      "Holds broken glass in place — protects people below",
      "Slows down forced entry through the window",
      "Sealed to the frame for full-perimeter strength",
      "Invisible once installed",
    ],
  },
  smart: {
    title: "Smart switchable film",
    body:
      "A film that turns from clear to opaque with electricity. Privacy on demand, without blinds or curtains.",
    points: [
      "Clear to private in under a second",
      "Control by switch, remote or phone",
      "Doubles as a projection surface when opaque",
      "Installed in three visits: wiring, film, connection and handover",
    ],
  },
  decorative: {
    title: "Decorative film",
    body:
      "Patterned or frosted film that changes how glass looks and how much is seen through it, without replacing the glass.",
    points: [
      "Frosted, patterned, gradient or custom-cut designs",
      "Adds privacy while keeping natural light",
      "Far cheaper than replacing glass with textured panels",
      "Reversible — can be changed later",
    ],
  },
};

const SERVICE_INTROS_RU: typeof SERVICE_INTROS = {
  solar: {
    title: "Солнцезащитная плёнка",
    body: "Многослойная плёнка устанавливается на внутреннюю сторону существующего стекла. Она отражает тепло и блокирует ультрафиолет, сохраняя обзор.",
    points: [
      "В помещении прохладнее, кондиционер работает меньше",
      "Блокирует до 99% ультрафиолета и защищает интерьер от выцветания",
      "Стекло остаётся прозрачным, если не выбран зеркальный эффект",
      "Монтаж выполняется изнутри аккуратно и без строительного мусора",
    ],
  },
  protective: {
    title: "Защитная плёнка",
    body: "Толстый ламинирующий слой прочно соединяется со стеклом. При ударе стекло может треснуть, но осколки остаются на плёнке.",
    points: [
      "Удерживает разбитое стекло и защищает людей",
      "Замедляет проникновение через окно",
      "Может крепиться по периметру к раме для усиления",
      "После установки практически незаметна",
    ],
  },
  smart: {
    title: "Переключаемая smart-плёнка",
    body: "Плёнка меняет состояние с прозрачного на матовое при подаче электричества. Приватность по команде — без жалюзи и штор.",
    points: [
      "Переключение из прозрачного состояния в приватное менее чем за секунду",
      "Управление выключателем, пультом или телефоном",
      "В матовом состоянии может использоваться как проекционная поверхность",
      "Монтаж включает электрику, плёнку, подключение и сдачу системы",
    ],
  },
  decorative: {
    title: "Декоративная плёнка",
    body: "Матовая или узорчатая плёнка меняет внешний вид стекла и уровень приватности без замены самого стекла.",
    points: [
      "Матовые, узорчатые, градиентные и индивидуальные дизайны",
      "Больше приватности при сохранении естественного света",
      "Значительно дешевле замены стекла на декоративные панели",
      "Покрытие можно заменить в будущем",
    ],
  },
};

function serviceIntroFor(items: any[], language: "en" | "ru") {
  const intros = language === "ru" ? SERVICE_INTROS_RU : SERVICE_INTROS;
  for (const item of items || []) {
    const raw = `${item?.film?.category_name ?? ""} ${item?.service_type?.name ?? ""}`.toLowerCase();
    if (raw.includes("smart")) return intros.smart;
    if (raw.includes("safety") || raw.includes("security") || raw.includes("protect")) return intros.protective;
    if (raw.includes("decor")) return intros.decorative;
    if (raw.includes("solar") || raw.includes("sun")) return intros.solar;
  }
  return null;
}

/**
 * Плёнки, встречающиеся в предложении, с их характеристиками —
 * для отдельного технического блока. Одна плёнка на десять окон
 * показывается один раз, а не десять.
 */
function uniqueFilmsWithSpecs(items: any[]) {
  const seen = new Map<string, any>();
  for (const item of items || []) {
    const film = item?.film;
    if (!film?.film_id) continue;
    if (seen.has(film.film_id)) continue;
    if (!filmSpecChips(film).length) continue;
    seen.set(film.film_id, film);
  }
  return [...seen.values()];
}


function localizeItemText(text: unknown, language: "en" | "ru" = "en"): string {
  if (typeof text !== "string" || !text.trim()) {
    // Возвращаемый тип объявлен явно: при strict вывод из `text ?? ""`
    // давал {} вместо string, и разметка отказывалась это принимать.
    return "";
  }

  let result = text;

  // «1016 × 1778» → «40 × 70 in». Размеры меньше 50 считаем уже
  // дюймами: окно шириной 30 мм не существует, а 30 дюймов обычно.
  result = result.replace(
    /(\d{2,5})(?:[.,]\d+)?\s*[×x]\s*(\d{2,5})(?:[.,]\d+)?(?!\s*(?:in|")\b)/gi,
    (match, rawWidth: string, rawHeight: string) => {
      const width = Number(rawWidth);
      const height = Number(rawHeight);

      if (!Number.isFinite(width) || !Number.isFinite(height)) return match;
      if (width < 50 || height < 50) return match;

      return `${millimetresToInches(width)} × ${millimetresToInches(height)} in`;
    },
  );

  // Граница слова \b в JavaScript опирается на латиницу, поэтому с
  // кириллицей не срабатывает: /\bОкно\b/ не находит «Окно».
  // Используем проверку на соседние буквы любого алфавита.
  const words: Array<[RegExp, string]> = language === "ru"
    ? [
        [/(?<!\p{L})Window(?!\p{L})/giu, "Окно"],
        [/(?<!\p{L})Door(?!\p{L})/giu, "Дверь"],
        [/(?<!\p{L})Partition(?!\p{L})/giu, "Перегородка"],
        [/(?<!\p{L})Storefront(?!\p{L})/giu, "Витрина"],
        [/(?<!\p{L})pcs\.?(?!\p{L})/giu, "шт."],
      ]
    : [
        [/установка блока питания/giu, "Power Supply Installation"],
        [/подключение зоны/giu, "Smart Film Zone Connection"],
        [/блок питания мультизона/giu, "Multi-Zone Power Supply"],
        [/блок питания/giu, "Power Supply"],
        [/(?<!\p{L})Окно(?!\p{L})/gu, "Window"],
        [/(?<!\p{L})Дверь(?!\p{L})/gu, "Door"],
        [/(?<!\p{L})Перегородка(?!\p{L})/gu, "Partition"],
        [/(?<!\p{L})Витрина(?!\p{L})/gu, "Storefront"],
        [/(?<!\p{L})шт\.?(?!\p{L})/gu, "pcs"],
        // The CRM's standard room names (Owner, 2026-10-23: the English KP showed «Гостиная»).
        [/(?<!\p{L})Гостиная(?!\p{L})/gu, "Living room"],
        [/(?<!\p{L})Спальня(?!\p{L})/gu, "Bedroom"],
        [/(?<!\p{L})Кухня(?!\p{L})/gu, "Kitchen"],
        [/(?<!\p{L})Столовая(?!\p{L})/gu, "Dining room"],
        [/(?<!\p{L})Ванная(?!\p{L})/gu, "Bathroom"],
        [/(?<!\p{L})Кабинет(?!\p{L})/gu, "Office"],
        [/(?<!\p{L})Коридор(?!\p{L})/gu, "Hallway"],
        [/(?<!\p{L})Вход \/ фойе(?!\p{L})/gu, "Entry / Foyer"],
        [/(?<!\p{L})Гараж(?!\p{L})/gu, "Garage"],
        [/(?<!\p{L})Патио \/ зимний сад(?!\p{L})/gu, "Patio / Sunroom"],
        [/(?<!\p{L})Другое(?!\p{L})/gu, "Other"],
        [/(?<!\p{L})Своё название(?!\p{L})/gu, "Custom name"],
        [/(?<!\p{L})Фасадные окна(?!\p{L})/gu, "Facade windows"],
        [/(?<!\p{L})Ресепшен(?!\p{L})/gu, "Reception"],
        [/(?<!\p{L})Переговорная(?!\p{L})/gu, "Conference room"],
        [/(?<!\p{L})Конференц-зал(?!\p{L})/gu, "Conference hall"],
        [/(?<!\p{L})Опен-спейс(?!\p{L})/gu, "Open space"],
        [/(?<!\p{L})Кабинет руководителя(?!\p{L})/gu, "Executive office"],
        [/(?<!\p{L})Витрина(?!\p{L})/gu, "Storefront"],
        [/(?<!\p{L})Входная группа(?!\p{L})/gu, "Entrance"],
        [/(?<!\p{L})Кухня\/столовая(?!\p{L})/gu, "Kitchen / dining"],
        [/(?<!\p{L})Санузел(?!\p{L})/gu, "Restroom"],
        [/(?<!\p{L})Стеклянные перегородки(?!\p{L})/gu, "Glass partitions"],
        [/(?<!\p{L})Офис(?!\p{L})/gu, "Office"],
        [/(?<!\p{L})Север(?!\p{L})/gu, "North"],
        [/(?<!\p{L})Юг(?!\p{L})/gu, "South"],
        [/(?<!\p{L})Восток(?!\p{L})/gu, "East"],
        [/(?<!\p{L})Запад(?!\p{L})/gu, "West"],
        [/(?<!\p{L})Этаж(?!\p{L})/gu, "Floor"],
      ];

  for (const [pattern, replacement] of words) {
    result = result.replace(pattern, replacement);
  }

  return result;
}

function proposalLineText(text: unknown, language: "en" | "ru", fallback = "") {
  const localized = localizeItemText(text, language);
  return language === "en" && /\p{Script=Cyrillic}/u.test(localized) ? fallback : localized || fallback;
}

/**
 * Сводка проекта для обложки: комнаты, окна, площадь.
 *
 * Премиальное КП в legacy показывало эти цифры сразу под именем клиента —
 * клиент видел объём работ до цены. Здесь они собираются из позиций:
 * площадь берётся из снимка замера, если он есть.
 */
function snapshotWindows(item: any): any[] {
  const windows = item?.measurement_snapshot?.windows;
  return Array.isArray(windows) ? windows : [];
}

function getProjectSummary(items: any[]) {
  const rooms = new Set<string>();
  let windows = 0;
  let area = 0;

  for (const item of items ?? []) {
    const measured = snapshotWindows(item);
    if (measured.length) {
      // A film line carries its windows: count openings, not its sq ft quantity
      // (Owner, 2026-10-23: the cover said «42 windows» for two windows).
      // With the sizes hidden the server sends one total for the line and, for smart film, no glass count.
      const total = Number(item.measurement_snapshot.sqft);
      if (total > 0) area += total;
      for (const win of measured) {
        if (win?.room_name) rooms.add(String(win.room_name));
        if (!item.measurement_snapshot.glass_count_hidden) windows += Number(win?.quantity) || 1;
        const sqft = Number(win?.sqft);
        if (!(total > 0) && Number.isFinite(sqft)) area += sqft;
      }
      continue;
    }
    if (item.room_name) rooms.add(String(item.room_name));
    const sqft = Number(item?.measurement_snapshot?.sqft);
    if (Number.isFinite(sqft)) area += sqft;
  }

  return { rooms: rooms.size, windows, area };
}

function formatInches(value: unknown) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return "";
  return `${Number(number.toFixed(2))}″`;
}

/**
 * Technical drawing of one window for the KP: the opening to scale with its
 * panes and the sizes the film is cut to (Owner, 2026-10-23: «в КП не
 * формируется чертёж»).
 */
function WindowDrawing({ win, language }: { win: any; language: "en" | "ru" }) {
  const widthIn = Number(win?.width_in) || Number(win?.width) / 25.4 || 0;
  const heightIn = Number(win?.height_in) || Number(win?.height) / 25.4 || 0;
  if (!(widthIn > 0 && heightIn > 0)) return null;
  const box = 120;
  const scale = box / Math.max(widthIn, heightIn);
  const w = Math.max(24, widthIn * scale);
  const h = Math.max(24, heightIn * scale);
  const x0 = 24 + (box - w) / 2;
  const y0 = 8 + (box - h) / 2;
  const panels: any[] = Array.isArray(win?.panels) ? win.panels : [];
  const layout = String(win?.panel_layout || "single");
  const lines: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  if (panels.length > 1 && (layout === "rows" || layout === "columns")) {
    const total = panels.reduce((sum, panel) => sum + (Number(layout === "rows" ? panel.height_in : panel.width_in) || 0), 0) || 1;
    let acc = 0;
    panels.slice(0, -1).forEach((panel) => {
      acc += Number(layout === "rows" ? panel.height_in : panel.width_in) || 0;
      if (layout === "rows") {
        const y = y0 + (h * acc) / total;
        lines.push({ x1: x0, y1: y, x2: x0 + w, y2: y });
      } else {
        const x = x0 + (w * acc) / total;
        lines.push({ x1: x, y1: y0, x2: x, y2: y0 + h });
      }
    });
  }
  const ru = language === "ru";
  const qty = Number(win?.quantity) || 1;
  return (
    <figure className="proposal-window-drawing">
      <svg viewBox={`0 0 ${box + 76} ${box + 40}`} role="img" aria-label={`${localizeItemText(String(win?.window_name || (ru ? "Окно" : "Window")), language)} ${formatInches(widthIn)} × ${formatInches(heightIn)}`}>
        <rect x={x0} y={y0} width={w} height={h} fill="#e0f2fe" stroke="#0f172a" strokeWidth="2" />
        {lines.map((line, index) => (
          <line key={index} {...line} stroke="#0f172a" strokeWidth="1.5" />
        ))}
        <line x1={x0} y1={y0 + h + 12} x2={x0 + w} y2={y0 + h + 12} stroke="#64748b" strokeWidth="1" />
        <text x={x0 + w / 2} y={y0 + h + 26} textAnchor="middle" fontSize="11" fill="#0f172a">{formatInches(widthIn)}</text>
        <line x1={x0 + w + 10} y1={y0} x2={x0 + w + 10} y2={y0 + h} stroke="#64748b" strokeWidth="1" />
        <text x={x0 + w + 14} y={y0 + h / 2} fontSize="11" fill="#0f172a" dominantBaseline="middle">{formatInches(heightIn)}</text>
      </svg>
      <figcaption>
        <b>{localizeItemText(String(win?.window_name || (ru ? "Окно" : "Window")), language)}</b>
        {qty > 1 ? ` × ${qty}` : ""}
        {win?.window_type ? ` · ${win.window_type}` : ""}
        {Number(win?.sqft) > 0 ? ` · ${Number(win.sqft).toFixed(1)} sqft` : ""}
        {panels.length > 1 ? ` · ${panels.length} ${ru ? "панели" : "panes"}` : ""}
      </figcaption>
    </figure>
  );
}

/**
 * Позиции, сгруппированные по комнате, в порядке первого появления.
 * Клиент читает документ по комнатам своего дома, а не сплошным списком.
 */
function groupItemsByRoom(items: any[]) {
  const groups = new Map<string, any[]>();

  for (const item of items ?? []) {
    const room = item.room_name ? String(item.room_name) : "Project";
    if (!groups.has(room)) groups.set(room, []);
    groups.get(room)!.push(item);
  }

  return Array.from(groups, ([room, roomItems]) => ({ room, items: roomItems }));
}

function getDynamicFieldSummary(item: any, language: "en" | "ru" = "en") {
  const fields = item?.dynamic_fields;

  if (!fields || typeof fields !== "object") {
    return [];
  }

  const record = fields as Record<string, unknown>;
  const entries = [
    record.sqft ? `${parseNumber(record.sqft)} sqft` : null,
    record.zones_qty ? `${parseNumber(record.zones_qty)} ${language === "ru" ? "зон" : "zones"}` : null,
    record.blocks_qty ? `${parseNumber(record.blocks_qty)} ${language === "ru" ? "блоков" : "blocks"}` : null,
    record.windows_qty ? `${parseNumber(record.windows_qty)} ${language === "ru" ? "окон" : "windows"}` : null,
    proposalLineText(record.block_type, language) ? `${language === "ru" ? "Тип блока" : "Block type"}: ${proposalLineText(record.block_type, language)}` : null,
    typeof record.thickness === "string" && record.thickness.trim() ? `${language === "ru" ? "Толщина" : "Thickness"}: ${record.thickness}` : null,
  ];

  return entries.filter((entry): entry is string => Boolean(entry));
}

function getMeasurementSummary(item: any, language: "en" | "ru" = "en") {
  const snapshot = item?.measurement_snapshot;
  if (!snapshot || typeof snapshot !== "object") return [];
  const measured = snapshotWindows(item);
  if (measured.length) {
    const openings = measured.reduce((sum, win) => sum + (Number(win?.quantity) || 1), 0);
    const area = Number(snapshot.sqft) || measured.reduce((sum, win) => sum + (Number(win?.sqft) || 0), 0);
    return [
      snapshot.glass_count_hidden ? null : `${openings} ${language === "ru" ? "окон" : openings === 1 ? "window" : "windows"}`,
      area > 0 ? `${area.toFixed(1)} sqft` : null,
    ].filter((fact): fact is string => Boolean(fact));
  }

  const width = parseNumber(snapshot.width);
  const height = parseNumber(snapshot.height);
  const sqft = parseNumber(snapshot.sqft);
  const facts = [
    width > 0 && height > 0 ? localizeItemText(`${width} × ${height}`, language) : null,
    sqft > 0 ? `${sqft.toFixed(1)} sqft` : null,
    snapshot.glass_type ? `${language === "ru" ? "Стекло" : "Glass"}: ${String(snapshot.glass_type)}` : null,
    snapshot.installation_side ? `${language === "ru" ? "Монтаж" : "Install"}: ${String(snapshot.installation_side)}` : null,
  ];

  return facts.filter((fact): fact is string => Boolean(fact));
}

function getAddonSummary(addonsSnapshot: unknown, language: "en" | "ru" = "en") {
  if (!Array.isArray(addonsSnapshot)) {
    return [];
  }

  return addonsSnapshot
    .map((entry) => {
      if (!entry || typeof entry !== "object") {
        return null;
      }

      const record = entry as Record<string, unknown>;
      const manual = proposalLineText(record.manual_label, language);
      const english = proposalLineText(record.name_en, language);
      const name = (language === "en" ? english || manual : manual || english)
        || proposalLineText(record.addon_code, language, language === "ru" ? "Дополнительная услуга" : "Add-on");
      const quantity =
        typeof record.quantity === "number"
          ? record.quantity
          : typeof record.quantity === "string" && record.quantity.trim()
            ? Number(record.quantity)
            : null;
      const unitType =
        typeof record.unit_type === "string" && record.unit_type.trim() ? record.unit_type.trim() : null;
      const unitPrice =
        typeof record.unit_price_override === "number"
          ? record.unit_price_override
          : typeof record.unit_price_override === "string" && record.unit_price_override.trim()
            ? Number(record.unit_price_override)
            : null;

      if (quantity && unitType && unitPrice !== null) {
        return `${name} · ${quantity} ${unitType} × ${formatCurrency(unitPrice)}`;
      }

      if (unitPrice !== null) {
        return `${name} · ${formatCurrency(unitPrice)}`;
      }

      return name;
    })
    .filter((entry): entry is string => Boolean(entry));
}

/** A monthly option (10-year warranty at $5/month) shows its monthly price, not $0.00. */
function itemPriceLabel(item: any, language: "en" | "ru") {
  const fields = item?.dynamic_fields;
  if (fields?.billing === "monthly" && Number(fields.monthly_price) > 0) {
    return `${formatCurrency(Number(fields.monthly_price))}/${language === "ru" ? "мес" : "mo"}`;
  }
  // UI stage 1 (b2): an add-on inside a package reads «Included», not an ordinary $0.
  return itemIncludedLabel(item, language) ?? formatCurrency(item.line_price);
}

/** Lines of one `choice_group` are alternatives (e.g. film variants): the client keeps exactly one. */
function choiceGroup(item: any): string {
  const value = item?.dynamic_fields?.choice_group;
  return typeof value === "string" ? value : "";
}

export function ClientProposalView({
  initialProposal,
  language = "en",
  onAgreementSigned,
  holiday = null,
  depositRequired = true,
  signatureRequired = false,
  staffPreview = false,
}: ClientProposalViewProps) {
  const ru = language === "ru";
  const [proposal, setProposal] = useState(initialProposal);
  const [message, setMessage] = useState(
    ru
      ? "Проверьте услуги ниже и оставьте только то, что хотите согласовать."
      : "Review the services below and keep only what you want to approve.",
  );
  const [saving, setSaving] = useState(false);
  const [activeDirection, setActiveDirection] = useState<ProposalDirection | null>(null);
  const [agreement, setAgreement] = useState({
    signer_name: proposal.agreement?.signer_name ?? "",
    signer_email: proposal.agreement?.signer_email ?? proposal.client?.email ?? "",
    signer_title: proposal.agreement?.signer_title ?? "",
    signature_text: proposal.agreement?.signer_name ?? "",
    client_notes: proposal.agreement?.client_notes ?? "",
    accepted_terms: Boolean(proposal.agreement?.accepted_terms),
  });

  const localSelectedTotal = proposal.items.reduce(
    (sum: number, item: any) => sum + (item.client_selected ? item.line_price : 0),
    0,
  );
  // Owner, 2026-12-24: the lines keep the regular price; while the promo runs the total drops by its discount.
  const savedOffer = (proposal.offer ?? null) as ComponentProps<typeof ProposalOfferBlock>["offer"];
  const volume = savedOffer?.area_discount ? selectedVolume(savedOffer.area_discount, proposal.items) : null;
  const clientOffer = savedOffer && volume ? { ...savedOffer, ...volume, discount_label: `Volume discount ${volume.discount_percent}%` } : savedOffer;
  const clientOptions = (Array.isArray(proposal.options) ? proposal.options : []) as ComponentProps<typeof ProposalOfferBlock>["options"];
  // Owner, 2026-12-28: a discount on the client's picks follows the picks: the per-sq-ft promo first, then
  // the percent or the flat discount, recounted here as he picks (the server counts the same way).
  // Owner, 2026-12-28: a promo by line (solar $12, smart $45) is counted off the lines the client keeps now.
  const linePromo = clientOffer?.by_line
    ? Math.round(proposal.items.reduce((sum: number, item: any) => sum + (item.client_selected ? promoLineDollars(item, clientOffer.line_promo_per_sqft) : 0), 0) * 100) / 100
    : null;
  const promoOnly = clientOffer?.active ? Math.min(localSelectedTotal, Math.max(0, linePromo ?? clientOffer.promo_discount ?? clientOffer.discount)) : 0;
  const afterPromo = Math.round((localSelectedTotal - promoOnly) * 100) / 100;
  const pickDiscount = clientOffer?.active && clientOffer.discount_label
    ? clientOffer.discount_percent
      ? Math.min(afterPromo, Math.round(afterPromo * clientOffer.discount_percent) / 100)
      : Math.min(afterPromo, Math.max(0, clientOffer.discount_amount ?? 0))
    : 0;
  const promoDiscount = Math.round((promoOnly + pickDiscount) * 100) / 100;
  const effectiveTotal = Math.round((localSelectedTotal - promoDiscount) * 100) / 100;
  if (volume && clientOffer) Object.assign(clientOffer, {
    base_total: localSelectedTotal, total: effectiveTotal, discount: promoDiscount, client_discount: pickDiscount, promo_discount: promoOnly,
  });
  const scenarioTotals = proposalScenarioTotals(proposal.items, clientOffer);
  const smartPicked = proposal.items.some((item: any) => item.client_selected && item.dynamic_fields?.choice_group && (item.dynamic_fields?.smart_role || /smart/i.test(String(item.service_type?.service_code ?? ""))));
  const offerBlock = (
    <>
      <ProposalOfferBlock offer={clientOffer} options={clientOptions} />
      <ProposalScenarioTotals totals={scenarioTotals} smartPicked={smartPicked} />
    </>
  );
  const printableItems = proposal.items.filter((item: any) => item.client_selected);
  const selectedCount = printableItems.length;
  // Owner's rule: before approval the window sizes stay hidden, but the client sees the total sq ft;
  // a line without a measured total falls back to the area the manager set with the promo.
  const measuredSummary = getProjectSummary(proposal.items);
  const projectSummary = { ...measuredSummary, area: measuredSummary.area || Math.max(0, Number(clientOffer?.area_sqft) || 0) };
  const roomGroups = groupItemsByRoom(proposal.items);

  async function saveSelection() {
    if (staffPreview) return null;
    setSaving(true);
    setMessage(ru ? "Сохраняем выбранные услуги..." : "Saving your selection...");

    try {
      const updated = await parseProposal(
        await fetch(`/api/public/proposals/${proposal.access_token ?? ""}/selection`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            items: proposal.items.map((item: any) => ({
              proposal_item_id: item.proposal_item_id,
              client_selected: item.client_selected,
            })),
            client_message: proposal.client_message,
          }),
        }),
      );

      setProposal((current: any) => ({ ...updated, access_token: current.access_token }));
      setMessage(ru ? "Выбранные услуги обновлены." : "Your selection has been updated.");
      return updated;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : (ru ? "Не удалось сохранить выбранные услуги." : "Could not save your selection."));
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function signAgreement() {
    if (staffPreview) return;
    setSaving(true);
    setMessage(ru ? "Согласовываем..." : "Approving...");

    try {
      await saveSelection();

      const updated = await parseProposal(
        await fetch(`/api/public/proposals/${proposal.access_token ?? ""}/agreement`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(signatureRequired ? agreement : { approve_only: true }),
        }),
      );

      setProposal((current: any) => ({ ...updated, access_token: current.access_token }));
      setMessage(
        signatureRequired
          ? (ru ? "Договор успешно подписан. Теперь можно перейти к оплате." : "Agreement signed successfully. You can now continue to payment.")
          : depositRequired
            ? (ru ? "КП согласовано. Следующий шаг — аванс." : "Proposal approved. The next step is the deposit.")
            : (ru ? "КП согласовано. Менеджер свяжется с вами." : "Proposal approved. Your project manager will contact you."),
      );
      onAgreementSigned?.();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : (ru ? "Не удалось согласовать КП." : "Could not approve the proposal."));
    } finally {
      setSaving(false);
    }
  }

  // Owner, 2026-12-18: approved but unpaid after the validity period — annulled, nothing can be changed or paid.
  const isExpired = proposal.status === "expired";
  // Owner, 2026-12-18: one of several options of the project; the client approved another one.
  const isSuperseded = proposal.status === "superseded";
  const isLocked = proposal.status === "agreement_signed" || proposal.status === "approved" || isExpired || isSuperseded || staffPreview;

  // Смарт-КП не показывает кнопку «Сохранить выбор»: плёнка и опции, которые
  // клиент выбрал переключателем, сохраняются сами через секунду, чтобы
  // менеджер видел выбор и до подписи, а обновление страницы его не теряло.
  const [selectionDirty, setSelectionDirty] = useState(false);
  useEffect(() => {
    if (!selectionDirty || saving || isLocked) return;
    const timer = window.setTimeout(() => {
      setSelectionDirty(false);
      void saveSelection();
    }, 900);
    return () => window.clearTimeout(timer);
    // saveSelection читает текущий proposal из этого же рендера.
  }, [selectionDirty, proposal.items, saving, isLocked]);
  const serviceIntro = serviceIntroFor(proposal.items, language);
  const filmsWithSpecs = uniqueFilmsWithSpecs(proposal.items);
  // КП по направлениям: своя обложка и свои шаги работы у каждого направления.
  const directionSteps = proposalDirectionSteps(proposal.items, language);

  // Смарт-плёнка: КП в продающем порядке (Owner, 2026-12-16). Остальные
  // направления показываются как раньше.
  const isSmartStory = proposalDirections(proposal.items)[0] === "smart";
  // Солнцезащитная плёнка: тот же порядок — визуал, боль, о чём не знают,
  // услуги, итог (Owner, 2026-12-17). Смарт-КП выше не меняется.
  const isSolarStory = proposalDirections(proposal.items)[0] === "solar";
  // Декоративная и защитная плёнка: та же схема, свои тексты и фото
  // (Owner, 2026-12-17: «по этой логике по всем услугам и внедри в срм»).
  const directionStory = FILM_STORIES[proposalDirections(proposal.items)[0] ?? ""] ?? null;
  // Owner, 2026-12-21: a second КП of the project may carry its own warranty (e.g. 2 years).
  const ownWarranty = warrantyLine((proposal.warranty ?? null) as ProposalWarranty | null);
  const filmStory = directionStory && ownWarranty
    ? { ...directionStory, closeText: { ...directionStory.closeText, warranty: ownWarranty } }
    : directionStory;
  const isFilmStory = isSolarStory || Boolean(filmStory);

  function pickChoice(itemId: string) {
    const items = pickChoiceOption(proposal.items, itemId);
    if (allRoomsDeferred(items)) {
      setMessage(ru ? "Оставьте хотя бы одну комнату." : "Please keep at least one room in the proposal.");
      return;
    }
    setSelectionDirty(true);
    // Owner, 2026-12-28: one tap picks the whole option (smart film is four lines) in its window or room.
    setProposal((current: any) => ({ ...current, items }));
  }

  function toggleItem(itemId: string, selected: boolean) {
    setSelectionDirty(true);
    setProposal((current: any) => ({
      ...current,
      items: current.items.map((candidate: any) =>
        candidate.proposal_item_id === itemId ? { ...candidate, client_selected: selected } : candidate,
      ),
    }));
  }

  // Owner, 2026-12-18: «два полноценных КП отправить» — every КП of a project is a full proposal of its own;
  // the client sees only this one. When another КП of the project was approved, this one is closed.
  const variantSwitcher = isSuperseded ? (
    <p className="row-meta proposal-variants">
      {ru ? "Вы уже согласовали другое предложение по этому проекту." : "You have already approved another proposal for this project. Please contact Rolan PRO to change your choice."}
    </p>
  ) : null;

  const approvalPanel = (
    <section className="surface proposal-agreement-panel" id="proposal-approve">
      <div className="proposal-side-total">
        <span>{ru ? "Итого по выбранным работам" : "Selected project total"}</span>
        {promoDiscount > 0 ? <s className="proposal-side-total-was">{formatCurrency(localSelectedTotal)}</s> : null}
        <strong>{formatCurrency(effectiveTotal)}</strong>
        <small>{ru ? `Включено ${selectedCount} из ${proposal.items.length} позиций` : `${selectedCount} of ${proposal.items.length} service lines included`}</small>
        <OfferDiscountLines offer={clientOffer} selectedTotal={localSelectedTotal} />
      </div>
      {variantSwitcher}
      <div className="proposal-section-label">05 / {ru ? "Согласование" : "Approval"}</div>
      <h2 className="surface-title">{ru ? "Согласовать коммерческое предложение" : "Approve your proposal"}</h2>
      <p className="surface-subtitle">
        {depositRequired
          ? (ru ? "Согласование подтверждает выбранные услуги. Следующий шаг — аванс по проекту, после него мы назначим дату работ." : "Approval confirms the selected services. Next comes the project deposit; once it is in, we schedule the work.")
          : (ru ? "Согласование подтверждает выбранные услуги. Менеджер свяжется с вами для назначения даты работ." : "Approval confirms the selected services. Your project manager will contact you to schedule the work.")}
      </p>

      {signatureRequired ? (
      <>
      <div className="proposal-item-grid">
        <label className="calculator-field">
          <span>{ru ? "Полное имя" : "Full Name"}</span>
          <input
            value={agreement.signer_name}
            disabled={isLocked || saving}
            onChange={(event) => setAgreement((current) => ({ ...current, signer_name: event.target.value }))}
          />
        </label>

        <label className="calculator-field">
          <span>Email</span>
          <input
            value={agreement.signer_email}
            disabled={isLocked || saving}
            onChange={(event) => setAgreement((current) => ({ ...current, signer_email: event.target.value }))}
          />
        </label>

        <label className="calculator-field">
          <span>{ru ? "Должность" : "Title"}</span>
          <input
            value={agreement.signer_title}
            disabled={isLocked || saving}
            onChange={(event) => setAgreement((current) => ({ ...current, signer_title: event.target.value }))}
          />
        </label>

        <label className="calculator-field">
          <span>{ru ? "Введите полное имя в качестве подписи" : "Type your full name as signature"}</span>
          <input
            value={agreement.signature_text}
            disabled={isLocked || saving}
            onChange={(event) => setAgreement((current) => ({ ...current, signature_text: event.target.value }))}
          />
        </label>
      </div>

      <label className="calculator-notes">
        <span>{ru ? "Примечания клиента" : "Client Notes"}</span>
        {/* rows задан явно: без него браузер тянул поле вниз, и блок
            подтверждения согласия наезжал на него поверх. В остальных
            местах системы у этого класса rows тоже проставлен. */}
        <textarea
          rows={4}
          value={agreement.client_notes}
          disabled={isLocked || saving}
          onChange={(event) => setAgreement((current) => ({ ...current, client_notes: event.target.value }))}
        />
      </label>

      <label className="calculator-checkbox-field">
        <input
          type="checkbox"
          checked={agreement.accepted_terms}
          disabled={isLocked || saving}
          onChange={(event) =>
            setAgreement((current) => ({ ...current, accepted_terms: event.target.checked }))
          }
        />
        <span>{ru ? "Я подтверждаю выбранные услуги и согласен продолжить." : "I confirm the selected services and agree to proceed."}</span>
      </label>

      </>
      ) : null}

      <div className="proposal-builder-footer">
        <button type="button" className={`accent-button${isLocked ? "" : " rp-cta-pulse"}`} onClick={signAgreement} disabled={isLocked || saving}>
          {isExpired ? (ru ? "Срок КП истёк" : "This proposal has expired") : isSuperseded ? (ru ? "Согласовано другое КП" : "Another proposal was approved") : isLocked ? (ru ? "КП согласовано ✓" : "Proposal approved ✓") : (ru ? "Согласовать КП" : "Approve proposal")}
        </button>
      </div>

      <div className="proposal-trust-note">
        <strong>Rolan PRO</strong>
        <span>Westlake Village, California</span>
        <a href="tel:+14243250512">(424) 325-0512</a>
        <a href="https://rolan-pro.com" target="_blank" rel="noreferrer">rolan-pro.com</a>
      </div>
    </section>
  );

  if (isSmartStory || isFilmStory) {
    const storyLines: SmartStoryLine[] = proposal.items.map((item: any) => {
      const title = proposalLineText(ru ? item.title_ru || item.title : item.title_en || item.title, language, ru ? "Услуга" : "Project Service");
      const filmName = item.film
        ? `${ru ? item.film.brand_name_ru || item.film.brand_name : item.film.brand_name_en || item.film.brand_name} ${ru ? item.film.model_name_ru || item.film.model_name : item.film.model_name_en || item.film.model_name}`.trim()
        : "";
      const facts = [...new Set([...getMeasurementSummary(item, language), ...getDynamicFieldSummary(item, language)])].slice(0, 3);
      // Owner, 2026-12-17: всё, что видит клиент, — только на английском; русское
      // название комнаты, которого нет в словаре, в английское КП не попадает.
      const detail = [proposalLineText(item.room_name, language), filmName && !title.includes(filmName) ? filmName : "", ...facts]
        .filter(Boolean)
        .join(" · ");
      const smart = proposalItemDirection(item) === "smart";
      // Описание и доп. работы строки: клиент не должен одобрять цену, не видя, что в неё входит.
      const description = proposalLineText(ru ? item.description_ru || item.description : item.description_en || item.description, language);
      const scope = [description && description !== title ? description : "", ...getAddonSummary(item.addons_snapshot, language)].filter(Boolean);
      const kind: SmartStoryLine["kind"] = choiceGroup(item)
        ? "choice"
        : item.is_optional
          ? "option"
          : item.item_kind === "film"
            ? "film"
            : "included";
      return {
        id: String(item.proposal_item_id),
        title,
        detail,
        price: itemPriceLabel(item, language),
        selected: Boolean(item.client_selected),
        kind,
        specs: itemSpecChips(item, language),
        scope: scope.length ? scope : undefined,
        choiceGroup: choiceGroup(item) || undefined,
        choiceOption: choiceOptionOfFields(item.dynamic_fields) || undefined,
        choiceLabel: proposalLineText(choiceLabelOfFields(item.dynamic_fields), language) || undefined,
        choiceTitle: proposalLineText(typeof item.dynamic_fields?.choice_title === "string" ? item.dynamic_fields.choice_title : "", language) || undefined,
        amount: Number(item.line_price) || 0,
        color: smart ? smartFilmColor(`${title} ${filmName} ${item.title ?? ""} ${item.title_en ?? ""}`) : null,
      };
    });
    const storyFacts = [
      projectSummary.rooms ? `${projectSummary.rooms} ${ru ? "помещ." : projectSummary.rooms === 1 ? "room" : "rooms"}` : "",
      projectSummary.windows ? `${projectSummary.windows} ${ru ? "стёкол" : projectSummary.windows === 1 ? "glass" : "glasses"}` : "",
      projectSummary.area ? `${projectSummary.area.toFixed(1)} sqft` : "",
    ].filter(Boolean);
    const storyProps = {
      language,
      items: proposal.items,
      // Owner, 2026-12-18: the smart base shows film, electrical, power supply and
      // the wiring diagram as separate lines, so the client sees what they pay for.
      lines: isSmartStory ? (smartBaseLines(storyLines, language, Boolean(proposal.smart_overview)) as SmartStoryLine[]) : storyLines,
      clientName: proposal.client?.name ?? proposal.title,
      address: proposal.client?.service_address || "",
      code: proposal.proposal_code ?? (ru ? "Коммерческое предложение" : "Project proposal"),
      preparedOn: formatDate(proposal.created_at, language),
      validThrough: validThroughText(proposal, language),
      facts: storyFacts,
      total: formatCurrency(effectiveTotal),
      printPromo: offerPrintNote(clientOffer, localSelectedTotal),
      filmColor: smartPassportLinks(proposal.items).color,
      overview: isSmartStory ? proposal.smart_overview ?? null : null,
      signatureRequired,
      // Owner, 2026-12-21: a second КП of the project may carry its own warranty.
      warranty: (proposal.warranty ?? null) as ProposalWarranty | null,
    };

    if (isFilmStory && filmStory) {
      // Чертежи окон по замеру — у строки, как в обычном КП.
      const drawings: Record<string, ReactNode> = {};
      for (const item of proposal.items) {
        const windows = snapshotWindows(item);
        if (!windows.length) continue;
        drawings[String(item.proposal_item_id)] = (
          <div className="proposal-window-drawings" aria-label={ru ? "Схема окон" : "Window drawings"}>
            {windows.map((win: any, index: number) => (
              <WindowDrawing key={win?.window_id || index} win={win} language={language} />
            ))}
          </div>
        );
      }
      return (
        <div className={`client-proposal-shell is-smart-story is-solar-story is-${filmStory.direction}-story`}>
          <SolarPrintDeck {...storyProps} story={filmStory} />
          <SolarProposalStory
            {...storyProps}
            story={filmStory}
            drawings={drawings}
            locked={isLocked}
            saving={saving}
            onToggle={toggleItem}
            onPick={pickChoice}
            offer={offerBlock}
            approval={
              <>
                {approvalPanel}
                <p className="row-meta sps-message" role="status">{message}</p>
              </>
            }
          />
        </div>
      );
    }

    return (
      <div className="client-proposal-shell is-smart-story">
        <SmartPrintDeck {...storyProps} />
        <SmartProposalStory
          {...storyProps}
          locked={isLocked}
          saving={saving}
          onToggle={toggleItem}
          onPick={pickChoice}
          offer={offerBlock}
          approval={
            <>
              {approvalPanel}
              <p className="row-meta sps-message" role="status">{message}</p>
            </>
          }
        />
      </div>
    );
  }

  return (
    <div className="client-proposal-shell">
      <article className="proposal-print-document" aria-label="Printable ROLANPRO proposal">
        <header className="proposal-print-header">
          <div className="proposal-print-brand">
            <span className="holiday-logo-wrap">
              <img src="/landing/rolan-logo.webp" alt="Rolan PRO" className="proposal-print-logo" />
              {holiday ? <HolidayLogoAccent holiday={holiday} /> : null}
            </span>
          </div>
          <div className="proposal-print-meta">
            <strong>{proposal.proposal_code ?? (ru ? "Коммерческое предложение" : "Proposal")}</strong>
            <span>{ru ? "Подготовлено" : "Prepared"} {formatDate(proposal.created_at, language)}</span>
            {validThroughText(proposal, language) ? <span>{ru ? "Действительно до" : "Valid through"} {validThroughText(proposal, language)}</span> : null}
          </div>
        </header>

        <section className="proposal-print-intro">
          <div>
            <div className="proposal-print-kicker">{ru ? "Коммерческое предложение" : "Project proposal"}</div>
            <h1>{proposal.title}</h1>
            <p>
              {ru ? "Понятный состав выбранных услуг, материалов и стоимости проекта для вашего объекта." : "A clear scope of selected services, materials, and project pricing prepared for your property."}
            </p>
          </div>
          <div className="proposal-print-client">
            <span>{ru ? "Подготовлено для" : "Prepared for"}</span>
            <strong>{proposal.client?.name ?? (ru ? "Клиент" : "Client")}</strong>
            {proposal.client?.service_address ? <p>{proposal.client.service_address}</p> : null}
            {proposal.client?.email ? <p>{proposal.client.email}</p> : null}
          </div>
        </section>

        <section className="proposal-print-overview">
          <div><span>{ru ? "Помещения / зоны" : "Project areas"}</span><strong>{projectSummary.rooms || "—"}</strong></div>
          <div><span>{ru ? "Стеклянные элементы" : "Glass sections"}</span><strong>{projectSummary.windows || "—"}</strong></div>
          <div><span>{ru ? "Измеренная площадь" : "Measured area"}</span><strong>{projectSummary.area ? `${projectSummary.area.toFixed(1)} sqft` : (ru ? "Объём проекта" : "Project scope")}</strong></div>
          <div><span>{ru ? "Стоимость выбранных работ" : "Selected investment"}</span><strong>{formatCurrency(effectiveTotal)}</strong></div>
        </section>

        {serviceIntro ? (
          <section className="proposal-print-solution">
            <div>
              <span>{ru ? "Рекомендуемое решение" : "Recommended solution"}</span>
              <h2>{serviceIntro.title}</h2>
              <p>{serviceIntro.body}</p>
            </div>
            <ul>{serviceIntro.points.map((point) => <li key={point}>{point}</li>)}</ul>
          </section>
        ) : null}

        <section className="proposal-print-scope">
          <div className="proposal-print-section-heading">
            <div>
              <span>{ru ? "Выбранный объём" : "Selected scope"}</span>
              <h2>{ru ? "Услуги, включённые в это КП" : "Services included in this proposal"}</h2>
            </div>
            <strong>{printableItems.length} {ru ? "поз." : `line${printableItems.length === 1 ? "" : "s"}`}</strong>
          </div>

          <div className="proposal-print-items">
            {printableItems.map((item: any, index: number) => {
              const fieldSummary = [...new Set([...getMeasurementSummary(item, language), ...getDynamicFieldSummary(item, language)])];
              const addonSummary = getAddonSummary(item.addons_snapshot, language);
              const itemTitle = proposalLineText(ru ? item.title_ru || item.title : item.title_en || item.title, language, ru ? "Услуга" : "Project Service");
              const itemDescription = proposalLineText(ru ? item.description_ru || item.description : item.description_en || item.description, language);
              const serviceName = ru ? item.service_type?.name_ru || item.service_type?.name : item.service_type?.name_en || item.service_type?.name;
              const filmName = item.film
                ? `${ru ? item.film.brand_name_ru || item.film.brand_name : item.film.brand_name_en || item.film.brand_name} ${ru ? item.film.model_name_ru || item.film.model_name : item.film.model_name_en || item.film.model_name} - ${ru ? item.film.category_name_ru || item.film.category_name : item.film.category_name_en || item.film.category_name}`
                : null;

              return (
                <section key={item.proposal_item_id} className="proposal-print-item">
                  <div className="proposal-print-item-number">{String(index + 1).padStart(2, "0")}</div>
                  <div className="proposal-print-item-copy">
                    <div className="proposal-print-item-heading">
                      <div>
                        <h3>{itemTitle}</h3>
                        <p>{localizeItemText(item.room_name ?? (ru ? "Общее" : "General"), language)} - {serviceName ?? (ru ? "Услуга" : "Service")}</p>
                      </div>
                      <strong>{itemPriceLabel(item, language)}</strong>
                    </div>
                    <p className="proposal-print-description">
                      {(proposalLineText(filmName, language) || itemDescription) || (ru ? "Индивидуальная услуга проекта" : "Custom project service")}
                    </p>
                    {itemSpecChips(item, language).length > 0 && (
                      <p className="proposal-print-description" data-item-specs>
                        {itemSpecChips(item, language).join(" · ")}
                      </p>
                    )}
                    {fieldSummary.length || addonSummary.length ? (
                      <div className="proposal-print-facts">
                        {[...fieldSummary, ...addonSummary].map((summary) => (
                          <span key={summary}>{summary}</span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </section>
              );
            })}
          </div>
        </section>

        <section className="proposal-print-closing">
          <div className="proposal-print-note">
            <span>{ru ? "Примечание к проекту" : "Project note"}</span>
            <p>{proposal.client_message || (ru ? "Благодарим за возможность подготовить это предложение." : "Thank you for the opportunity to prepare this proposal.")}</p>
          </div>
          <div className="proposal-print-total">
            <span>{ru ? "Итого по выбранным работам" : "Selected project total"}</span>
            <strong>{formatCurrency(effectiveTotal)}</strong>
            <small>{ru ? "Окончательный объём определяется выбранными выше услугами." : "Final scope is based on the selected services above."}</small>
          </div>
        </section>

        {signatureRequired ? (
        <section className="proposal-print-signatures">
          <div>
            <span>{proposal.agreement?.signer_name || (ru ? "Согласование клиента" : "Client approval")}</span>
            <small>{ru ? "Подпись / дата" : "Signature / date"}</small>
          </div>
          <div>
            <span>{ru ? "Представитель Rolan PRO" : "ROLANPRO representative"}</span>
            <small>{ru ? "Подпись / дата" : "Signature / date"}</small>
          </div>
        </section>
        ) : null}

        <footer className="proposal-print-footer">
          <strong>ROLANPRO</strong>
          <span>{ru ? "Профессиональные решения для остекления — Лос-Анджелес" : "Professional window film solutions - Los Angeles"}</span>
        </footer>
      </article>

      <ProposalCover
        items={proposal.items}
        language={language}
        active={activeDirection}
        onActive={setActiveDirection}
        holiday={holiday}
        meta={{
          code: proposal.proposal_code ?? (ru ? "Коммерческое предложение" : "Project proposal"),
          validThrough: validThroughText(proposal, language),
          clientName: proposal.client?.name ?? proposal.title,
          address: proposal.client?.service_address || (ru ? "Южная Калифорния" : "Southern California"),
          actions: (
            <>
              <a href="#project-scope" className="pss-cover-link">{ru ? "Состав проекта" : "Review project scope"}</a>
              <a href={isLocked ? "#proposal-payment" : "#proposal-approve"} className="pss-cover-link is-primary rp-cta-pulse">
                {isLocked ? (ru ? "Перейти к оплате →" : "Go to payment →") : (ru ? "Согласовать КП →" : "Approve proposal →")}
              </a>
              <button type="button" className="pss-cover-link" onClick={() => window.print()}>
                {ru ? "Скачать PDF" : "Download PDF"}
              </button>
            </>
          ),
          summary: (
            <>
              <span>{ru ? "Стоимость выбранных работ" : "Your selected investment"}</span>
              <strong>{formatCurrency(effectiveTotal)}</strong>
              <small>{selectedCount} {ru ? "выбранных позиций" : `selected service ${selectedCount === 1 ? "line" : "lines"}`}</small>
            </>
          ),
        }}
      />

      <section className="proposal-overview-strip" aria-label="Project summary">
        <div><span>{ru ? "КП" : "Proposal"}</span><strong>{proposal.proposal_code ?? (ru ? "Подготовлено" : "Prepared")}</strong></div>
        <div><span>{ru ? "Помещения / зоны" : "Project areas"}</span><strong>{projectSummary.rooms || "—"}</strong></div>
        <div><span>{ru ? "Стеклянные элементы" : "Glass sections"}</span><strong>{projectSummary.windows || "—"}</strong></div>
        <div><span>{ru ? "Измеренная площадь" : "Measured area"}</span><strong>{projectSummary.area ? `${projectSummary.area.toFixed(1)} sqft` : "—"}</strong></div>
      </section>

      {directionSteps ? (
        <ProposalServiceShowcase
          items={proposal.items}
          language={language}
          projectName={proposal.client?.name ?? proposal.title}
          preparedOn={formatDate(proposal.created_at, language)}
          active={activeDirection}
          overview={proposal.smart_overview}
        />
      ) : serviceIntro ? (
        <section className="proposal-solution-section">
          <div className="proposal-section-label">01 / {ru ? "Рекомендуемое решение" : "Recommended solution"}</div>
          <div className="proposal-solution-copy">
            <h2>{serviceIntro.title}</h2>
            <p>{serviceIntro.body}</p>
          </div>
          <div className="proposal-benefit-list">
            {serviceIntro.points.map((point, index) => (
              <div key={point}><span>{String(index + 1).padStart(2, "0")}</span><p>{point}</p></div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="client-proposal-grid">
        <div className="client-proposal-band">
          <section className="surface proposal-scope-section" id="project-scope">
            <div className="proposal-section-label">02 / {ru ? "Объём по замеру" : "Measured scope"}</div>
            <h2 className="surface-title">{ru ? "Проект по помещениям" : "Your project, room by room"}</h2>
            <p className="surface-subtitle">
              {ru ? `Каждая позиция привязана к измеренному стеклу. Дополнительные услуги можно включить или убрать до ${signatureRequired ? "подписания" : "согласования"}.` : `Every line is tied to the measured glass. Optional services can be included or removed before ${signatureRequired ? "signing" : "you approve"}.`}
            </p>

            {roomGroups.map((group) => (
              <div key={group.room} className="client-room-group">
                <div className="client-room-head">
                  <h3 className="client-room-title">{localizeItemText(group.room, language)}</h3>
                  <span className="client-room-count">
                    {group.items.length} {ru ? "поз." : (group.items.length === 1 ? "line" : "lines")}
                  </span>
                </div>

            <div className="client-item-list">
              {group.items.map((item: any) => {
                const fieldSummary = [...new Set([...getMeasurementSummary(item, language), ...getDynamicFieldSummary(item, language)])];
                const addonSummary = getAddonSummary(item.addons_snapshot, language);
                const itemTitle = proposalLineText(ru ? item.title_ru || item.title : item.title_en || item.title, language, ru ? "Услуга" : "Project Service");
                const itemDescription = proposalLineText(ru ? item.description_ru || item.description : item.description_en || item.description, language);
                const serviceName = ru ? item.service_type?.name_ru || item.service_type?.name : item.service_type?.name_en || item.service_type?.name;
                const filmName = item.film
                  ? `${ru ? item.film.brand_name_ru || item.film.brand_name : item.film.brand_name_en || item.film.brand_name} ${ru ? item.film.model_name_ru || item.film.model_name : item.film.model_name_en || item.film.model_name} · ${ru ? item.film.category_name_ru || item.film.category_name : item.film.category_name_en || item.film.category_name}`
                  : null;

                return (
                  <article key={item.proposal_item_id} className="client-item-card">
                    <div className="client-item-top">
                      <div>
                        <div className="row-title">{itemTitle}</div>
                        <div className="row-meta">
                          {localizeItemText(item.room_name ?? (ru ? "Общее" : "General"), language)} · {serviceName ?? (ru ? "Услуга" : "Service")}
                        </div>
                      </div>
                      <div className="chip chip-accent">{itemPriceLabel(item, language)}</div>
                    </div>

                    <div className="row-meta">
                      {(proposalLineText(filmName, language) || itemDescription) || (ru ? "Индивидуальная позиция" : "Custom line item")}
                    </div>

                    {itemSpecChips(item, language).length > 0 && (
                      <div className="proposal-detail-chips" data-item-specs>
                        {itemSpecChips(item, language).map((spec) => (
                          <span key={spec} className="chip chip-spec">
                            {spec}
                          </span>
                        ))}
                      </div>
                    )}

                    {fieldSummary.length > 0 && (
                      <div className="proposal-detail-chips">
                        {fieldSummary.map((summary) => (
                          <span key={summary} className="chip">
                            {summary}
                          </span>
                        ))}
                      </div>
                    )}

                    {snapshotWindows(item).length > 0 && (
                      <div className="proposal-window-drawings" aria-label={ru ? "Схема окон" : "Window drawings"}>
                        {snapshotWindows(item).map((win: any, index: number) => (
                          <WindowDrawing key={win?.window_id || index} win={win} language={language} />
                        ))}
                      </div>
                    )}

                    {addonSummary.length > 0 && (
                      <div className="proposal-detail-list">
                        {addonSummary.map((summary) => (
                          <div key={summary} className="row-meta">
                            {summary}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Раньше здесь при отсутствии площади печаталось unit_label —
                        служебное «window». Клиенту оно ничего не говорит, а в
                        документе на десятки тысяч выглядит как недоделка. */}
                    {item.measurement?.sqft ? (
                      <div className="row-meta">{item.measurement.sqft} sqft</div>
                    ) : null}

                    {choiceGroup(item) ? (
                      <label className="client-item-toggle" data-choice-group={choiceGroup(item)}>
                        <input
                          type="radio"
                          name={`choice-${choiceGroup(item)}`}
                          checked={Boolean(item.client_selected)}
                          disabled={isLocked || saving}
                          onChange={() => pickChoice(item.proposal_item_id)}
                        />
                        <span>{ru ? "Выбрать этот вариант" : "Choose this option"}</span>
                      </label>
                    ) : (
                      <label className="client-item-toggle">
                        <input
                          type="checkbox"
                          checked={Boolean(item.client_selected)}
                          disabled={isLocked || saving}
                          onChange={(event) =>
                            setProposal((current: any) => ({
                              ...current,
                              items: current.items.map((candidate: any) =>
                                candidate.proposal_item_id === item.proposal_item_id
                                  ? { ...candidate, client_selected: event.target.checked }
                                  : candidate,
                              ),
                            }))
                          }
                        />
                        <span>{item.is_optional ? (ru ? "Добавить дополнительную услугу" : "Select optional item") : (ru ? "Оставить эту услугу" : "Keep this service")}</span>
                      </label>
                    )}
                  </article>
                );
              })}
            </div>
              </div>
            ))}
          </section>

          {/* Технический блок: характеристики плёнок, встречающихся в
              предложении. Одна плёнка на десять окон показывается один
              раз, а не под каждой позицией. Плёнки без заполненных
              характеристик сюда не попадают — пустой блок хуже, чем
              его отсутствие. */}
          {filmsWithSpecs.length > 0 && (
            <section className="surface">
              <h2 className="surface-title">{ru ? "Технические характеристики" : "Technical specification"}</h2>
              <p className="surface-subtitle">
                {ru ? "Измеренные характеристики плёнок, выбранных для проекта." : "Measured performance of the films selected for your project."}
              </p>
              <div className="client-item-list">
                {filmsWithSpecs.map((film: any) => (
                  <div key={film.film_id} className="client-item-card">
                    <div className="row-title">
                      {ru ? film.brand_name_ru || film.brand_name : film.brand_name_en || film.brand_name} {ru ? film.model_name_ru || film.model_name : film.model_name_en || film.model_name}
                    </div>
                    <div className="row-meta">{ru ? film.category_name_ru || film.category_name : film.category_name_en || film.category_name}</div>
                    <div className="proposal-detail-chips">
                      {filmSpecChips(film, language).map((spec) => (
                        <span key={spec} className="chip">
                          {spec}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <p className="landing-text">
                {ru
                  ? "Светопропускание показывает, сколько дневного света проходит через стекло. Отражение тепла — какую долю солнечной энергии плёнка не пускает в помещение. Блокировка UV защищает полы, мебель и предметы интерьера от выцветания."
                  : "Visible light is how much daylight passes through. Heat rejected is the share of solar energy kept out of the room. UV blocking protects floors, furniture and artwork from fading."}
              </p>
            </section>
          )}

          <section className="proposal-assurance-section">
            <div className="proposal-section-label">03 / {ru ? "Порядок выполнения" : "Delivery standard"}</div>
            <h2>{ru ? "Что происходит после согласования" : "What happens after approval"}</h2>
            <div className="proposal-process-grid" data-steps={directionSteps ? "direction" : "generic"}>
              {directionSteps ? directionSteps.map((step, index) => (
                <div key={step.title}><span>{String(index + 1).padStart(2, "0")}</span><strong>{step.title}</strong><p>{step.text}</p></div>
              )) : (<>
              <div><span>01</span><strong>{ru ? "Итоговое подтверждение" : "Final confirmation"}</strong><p>{ru ? "Подтверждаем объём, выбранную плёнку и доступ для монтажа." : "We confirm the selected scope, film and installation access."}</p></div>
              <div><span>02</span><strong>{ru ? "Планирование" : "Scheduling"}</strong><p>{ru ? "Менеджер согласует дату монтажа и подготовку объекта." : "Your manager coordinates the installation window and preparation."}</p></div>
              <div><span>03</span><strong>{ru ? "Профессиональный монтаж" : "Professional install"}</strong><p>{ru ? "Бригада защищает рабочую зону, устанавливает плёнку и проверяет каждый элемент." : "The crew protects the work area, installs the film and checks every section."}</p></div>
              <div><span>04</span><strong>{ru ? "Сдача проекта" : "Handover"}</strong><p>{ru ? "Вы получаете инструкции по уходу и применимые условия гарантии." : "You receive care guidance and the applicable product and workmanship terms."}</p></div>
              </>)}
            </div>
          </section>

          <section className="surface proposal-notes-section">
            <div className="proposal-section-label">04 / {ru ? "Вопросы" : "Questions"}</div>
            <h2 className="surface-title">{ru ? "Примечания для менеджера проекта" : "Notes for your project manager"}</h2>
            <label className="calculator-notes">
              <span>{ru ? "Ваше сообщение" : "Your message"}</span>
              <textarea
                value={proposal.client_message ?? ""}
                disabled={isLocked || saving}
                onChange={(event) =>
                  setProposal((current: any) => ({ ...current, client_message: event.target.value }))
                }
              />
            </label>

            <div className="proposal-builder-footer">
              <button type="button" className="accent-button" onClick={saveSelection} disabled={isLocked || saving}>
                {ru ? "Сохранить выбор" : "Update Selection"}
              </button>
              <div className="row-meta">{message}</div>
            </div>
          </section>
        </div>

        <aside className="client-proposal-side">
          {offerBlock}
          {approvalPanel}

        </aside>
      </section>
    </div>
  );
}
