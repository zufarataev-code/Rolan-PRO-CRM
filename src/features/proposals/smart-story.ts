/**
 * КП по смарт-плёнке в продающем порядке (Owner, 2026-12-16: «на первой
 * странице демонстрация… на второй боль… на третьей плюсы, о которых он
 * даже не догадывается… потом лист услуг с ценой за каждой и кнопка
 * „ознакомиться с технической частью“»). Макет одобрен в тот же день.
 *
 * Здесь только тексты и фото, без разметки: их проверяют тесты, а страница
 * (`SmartProposalStory`) их показывает. Фото — только фотореалистичные
 * (правило владельца от 10 декабря). Обещаний, которые ещё не подтвердил
 * производитель (процент UV, потребление), здесь нет.
 *
 * Про фото: «off» — питание выключено, стекло матовое; «on» — питание
 * включено, стекло прозрачное.
 */

import type { ProposalLanguage } from "./service-showcase";

type Localized = { en: string; ru: string };
const L = (en: string, ru: string): Localized => ({ en, ru });

export const SMART_PHOTO_DIR = "/proposal/smart";

export type SmartDemoRoom = {
  key: "living" | "bath" | "office";
  label: Localized;
  /** Питание выключено: матовое стекло. */
  off: string;
  /** Питание включено: прозрачное стекло. */
  on: string;
};

export const SMART_DEMO_ROOMS: SmartDemoRoom[] = [
  { key: "living", label: L("Living room", "Гостиная"), off: `${SMART_PHOTO_DIR}/living-off.jpg`, on: `${SMART_PHOTO_DIR}/living-on.jpg` },
  { key: "bath", label: L("Bathroom", "Ванная"), off: `${SMART_PHOTO_DIR}/bath-off.jpg`, on: `${SMART_PHOTO_DIR}/bath-on.jpg` },
  { key: "office", label: L("Office", "Офис"), off: `${SMART_PHOTO_DIR}/office-off.jpg`, on: `${SMART_PHOTO_DIR}/office-on.jpg` },
];

export const SMART_DEMO_TEXT = {
  title: { lead: L("One tap.", "Одно касание."), accent: L("Clear or private.", "Вид или уединение.") },
  stateOff: L("Power off · frosted glass", "Выключено · матовое стекло"),
  stateOn: L("Power on · clear glass", "Включено · прозрачное стекло"),
  hint: L("Tap and watch the glass", "Нажмите и смотрите на стекло"),
  power: L("Switch the glass", "Переключить стекло"),
  scroll: L("Scroll", "Листайте"),
  future: L("The future is already at home.", "Будущее уже у вас дома."),
};

export type SmartPain = {
  key: string;
  title: Localized;
  problem: Localized;
  solution: Localized;
  /** Как сейчас: прозрачное стекло, всё видно. */
  problemPhoto: string;
  /** Со смарт-плёнкой: то же стекло, матовое. */
  solutionPhoto: string;
};

export const SMART_PAINS: SmartPain[] = [
  {
    key: "neighbors",
    title: L("The neighbors can see in", "Соседи видят, что у вас дома"),
    problem: L(
      "A bathroom or bedroom window faces the street or the house next door. You keep the blinds shut, even on a sunny day.",
      "Окно ванной или спальни смотрит на улицу или на дом соседа. Жалюзи закрыты весь день, даже когда светит солнце.",
    ),
    solution: L(
      "One tap and the glass turns frosted. Daylight still comes in, nobody sees inside.",
      "Одно касание, и стекло матовое. Свет проходит, а внутрь не видно никому.",
    ),
    problemPhoto: `${SMART_PHOTO_DIR}/bath-on.jpg`,
    solutionPhoto: `${SMART_PHOTO_DIR}/bath-off.jpg`,
  },
  {
    key: "office",
    title: L("A glass office in full view", "Стеклянный кабинет у всех на виду"),
    problem: L(
      "Meetings, screens and documents are visible to everyone who walks by. Curtains on a glass wall look out of place.",
      "Встречи, экраны и документы видны каждому, кто идёт мимо. Шторы на стеклянной стене выглядят чужеродно.",
    ),
    solution: L(
      "Private when you meet, open when you don't. The glass wall stays clean and modern.",
      "Закрыто на время встречи, открыто всё остальное время. Стеклянная стена остаётся чистой и современной.",
    ),
    problemPhoto: `${SMART_PHOTO_DIR}/office-on.jpg`,
    solutionPhoto: `${SMART_PHOTO_DIR}/office-off.jpg`,
  },
  {
    key: "curtains",
    title: L("Curtains and blinds everywhere", "Шторы и жалюзи на каждом окне"),
    problem: L(
      "They collect dust, break and hide the view you paid for. In the evening, with the lights on, the street sees everything.",
      "Собирают пыль, ломаются и закрывают вид, за который вы заплатили. Вечером при свете с улицы видно всё.",
    ),
    solution: L(
      "No curtains at all. Clean glass, and privacy at the press of a button, day and night.",
      "Штор больше нет. Чистое стекло, а уединение по кнопке днём и ночью.",
    ),
    problemPhoto: `${SMART_PHOTO_DIR}/living-on.jpg`,
    solutionPhoto: `${SMART_PHOTO_DIR}/living-off.jpg`,
  },
];

export const SMART_PAIN_TEXT = {
  kicker: L("What bothers you today", "Что мешает сейчас"),
  title: L("Today you choose: the view or your privacy", "Сейчас приходится выбирать: вид или уединение"),
  lead: L(
    "Tap «How we solve it» to see the same glass with smart film.",
    "Нажмите «Как решаем», и увидите то же стекло со смарт-плёнкой.",
  ),
  problemTag: L("Problem", "Проблема"),
  solvedTag: L("Solved", "Решение"),
  solve: L("How we solve it", "Как решаем"),
  back: L("Show the problem", "Показать проблему"),
  quote: L(
    "Smart film goes on your existing glass. No new windows, no construction: three visits and it works.",
    "Плёнка клеится на ваше стекло. Без замены окон и без стройки: три визита, и всё работает.",
  ),
};

export type SmartBenefit = {
  key: string;
  title: Localized;
  text: Localized;
  /** Фото; у карточки без фото — крупная цифра или слово. */
  photo?: string;
  big?: Localized;
};

export const SMART_HIDDEN_BENEFITS: SmartBenefit[] = [
  {
    key: "voice",
    title: L("Your phone and your voice", "Телефон и голос"),
    text: L(
      "With Wi-Fi control: switch from the app from anywhere, set a schedule, or just ask Alexa, Google Assistant or Siri.",
      "С Wi-Fi управлением: включайте из приложения откуда угодно, ставьте расписание или просто скажите Alexa, Google Assistant или Siri.",
    ),
    photo: `${SMART_PHOTO_DIR}/switch-on.jpg`,
  },
  {
    key: "shards",
    title: L("Glass holds together", "Осколки держатся на плёнке"),
    text: L(
      "The film is bonded to the whole glass. If the glass breaks, it helps hold the pieces instead of letting them fall into the room.",
      "Плёнка приклеена ко всему стеклу. Если стекло разобьётся, она помогает удержать осколки, и они не летят в комнату.",
    ),
    photo: `${SMART_PHOTO_DIR}/shatter.jpg`,
  },
  {
    key: "sun",
    title: L("Black films also tame the sun", "Чёрная плёнка ещё и от солнца"),
    text: L(
      "Black and HD black smart films let through less light and cut glare. White and gray are about privacy, for heat we add sun control film.",
      "Чёрная и HD black пропускают меньше света и убирают блики. Белая и серая — для уединения, от жары добавляем солнцезащитную плёнку.",
    ),
    photo: `${SMART_PHOTO_DIR}/sun-ok.jpg`,
  },
  {
    key: "screen",
    title: L("A screen for a projector", "Экран для проектора"),
    text: L(
      "In frosted mode the glass can work as a projection surface: a presentation in the office or a movie at home.",
      "В матовом режиме стекло может работать как экран: презентация в офисе или фильм дома.",
    ),
    photo: `${SMART_PHOTO_DIR}/office-off.jpg`,
  },
  {
    key: "warranty",
    big: L("5 years", "5 лет"),
    title: L("Warranty", "Гарантия"),
    text: L(
      "3 years from the manufacturer and 2 more from Rolan PRO. It can be extended.",
      "3 года от производителя и ещё 2 от Rolan PRO. Её можно продлить.",
    ),
  },
  {
    key: "zones",
    big: L("Zones", "Зоны"),
    title: L("Each window on its own", "Каждое окно отдельно"),
    text: L(
      "Close the bathroom and keep the living room open. With several zones each one has its own control.",
      "Закройте ванную, а гостиную оставьте открытой. При нескольких зонах у каждой своё управление.",
    ),
  },
];

export const SMART_BENEFIT_TEXT = {
  kicker: L("What clients rarely know", "О чём обычно не знают"),
  title: L("It does more than switch", "Плёнка умеет больше, чем кажется"),
};

export type SmartFilmColorKey = "white" | "gray" | "black" | "hd-black";

export const SMART_FILM_LOOKS: Record<SmartFilmColorKey, { name: Localized; note: Localized; off: string; on: string }> = {
  white: { name: L("White", "Белая"), note: L("Bright frost, clear when on", "Светлый мат, прозрачная при включении"), off: `${SMART_PHOTO_DIR}/film-white-off.jpg`, on: `${SMART_PHOTO_DIR}/film-white-on.jpg` },
  gray: { name: L("Gray", "Серая"), note: L("Calm gray frost", "Спокойный серый мат"), off: `${SMART_PHOTO_DIR}/film-gray-off.jpg`, on: `${SMART_PHOTO_DIR}/film-gray-on.jpg` },
  black: { name: L("Black", "Чёрная"), note: L("Dark, with sun protection", "Тёмная, защищает от солнца"), off: `${SMART_PHOTO_DIR}/film-black-off.jpg`, on: `${SMART_PHOTO_DIR}/film-black-on.jpg` },
  "hd-black": { name: L("HD black", "HD black"), note: L("Dark, sharp view when on", "Тёмная, чёткий вид при включении"), off: `${SMART_PHOTO_DIR}/film-hd-off.jpg`, on: `${SMART_PHOTO_DIR}/film-hd-on.jpg` },
};

export const SMART_SERVICES_TEXT = {
  kicker: L("Your project", "Ваш проект"),
  title: L("What's included and what it costs", "Что входит и сколько стоит"),
  filmChoice: L("Choose the film", "Выберите плёнку"),
  included: L("Included", "Входит в проект"),
  options: L("Add if you like", "Добавьте, если нужно"),
  switchOn: L("Switch on", "Включить"),
  switchOff: L("Switch off", "Выключить"),
  techTitle: L("Technical part", "Техническая часть"),
  techText: L(
    "Your glass sizes, the wiring diagram, the power unit and the film specs.",
    "Размеры ваших стёкол, схема подключения, блок питания и характеристики плёнки.",
  ),
  // Размеры скрыты до согласования (Owner, 2026-12-21).
  techTextHidden: L(
    "The general wiring scheme, the power supply and the film specs. Exact glass sizes open after you approve.",
    "Общая схема подключения, блок питания и характеристики плёнки. Точные размеры стёкол откроются после согласования.",
  ),
  techButton: L("View technical part", "Ознакомиться с технической частью"),
};

export const SMART_CLOSE_TEXT = {
  kicker: L("Your total", "Итого"),
  title: L("Your investment", "Ваша инвестиция"),
  note: L("everything selected above", "всё, что выбрано выше"),
  steps: [
    { title: L("1. Approve", "1. Одобрить"), text: L("your choice", "ваш выбор") },
    { title: L("2. Sign", "2. Подписать"), text: L("the agreement", "договор") },
    { title: L("3. Pay", "3. Оплатить"), text: L("the deposit", "аванс") },
  ],
  approve: L("Approve proposal", "Одобрить предложение"),
  approved: L("Proposal approved", "Предложение одобрено"),
  pay: L("Go to payment", "Перейти к оплате"),
  pdf: L("Download presentation (PDF)", "Скачать презентацию (PDF)"),
  warranty: L(
    "5-year warranty: 3 years from the manufacturer + 2 years from Rolan PRO.",
    "Гарантия 5 лет: 3 года производителя + 2 года Rolan PRO.",
  ),
};

/** Строк стоимости на листе PDF; на последнем листе ещё место под итог. */
export const PRICE_LINES_PER_PAGE = 8;
export const PRICE_LINES_WITH_TOTAL = 5;

/**
 * Делит выбранные строки на листы так, чтобы ни одна строка и итог не
 * обрезались: полные листы по 10 строк, а итог встаёт на лист, где не больше
 * 6 строк (иначе — на отдельный лист после них).
 */
export function paginatePriceLines<T>(lines: T[]): T[][] {
  const pages: T[][] = [];
  for (let index = 0; index < lines.length; index += PRICE_LINES_PER_PAGE) {
    pages.push(lines.slice(index, index + PRICE_LINES_PER_PAGE));
  }
  if (!pages.length || pages[pages.length - 1].length > PRICE_LINES_WITH_TOTAL) pages.push([]);
  return pages;
}

export function storyText(text: Localized, language: ProposalLanguage) {
  return language === "ru" ? text.ru : text.en;
}
