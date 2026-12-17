/**
 * КП по солнцезащитной плёнке в том же продающем порядке, что и смарт-КП
 * (Owner, 2026-12-17: «Первая страница у нас это визуал показывает,
 * интерактив. А потом у нас боль, и на третьей странице у нас то, что она
 * не знает»):
 * 1 — визуал: та же комната без плёнки и с плёнкой, ползунок «до / после»;
 * 2 — боль: жара, блики, выгорание, счета за кондиционер;
 * 3 — о чём клиент не знает: UV, экономия, проверка стекла, приватность днём;
 * 4 — услуги с ценой у каждой и техническая часть;
 * 5 — итог: одобрить → подписать → оплатить.
 *
 * Здесь только тексты и фото, без разметки: их проверяют тесты, а страница
 * (`SolarProposalStory`) их показывает. Фото — только фотореалистичные
 * (правило владельца от 10 декабря): снимки «с плёнкой» сделаны из тех же
 * кадров, стекло затемнено так, как его затемняет плёнка. Процентов и цифр,
 * которые зависят от конкретной плёнки, здесь нет: их показывают
 * характеристики выбранной плёнки в строке КП. Срок гарантии на
 * солнцезащитную плёнку не подтверждён, поэтому он не назван.
 */

import type { ProposalLanguage } from "./service-showcase";

type Localized = { en: string; ru: string };
const L = (en: string, ru: string): Localized => ({ en, ru });

export const SOLAR_PHOTO_DIR = "/proposal/solar";

export const SOLAR_DEMO = {
  before: `${SOLAR_PHOTO_DIR}/demo-before.jpg`,
  after: `${SOLAR_PHOTO_DIR}/demo-after.jpg`,
};

export const SOLAR_DEMO_TEXT = {
  title: { lead: L("Cool rooms.", "Прохладно в доме."), accent: L("Same view.", "Вид тот же.") },
  beforeLabel: L("Without film", "Без плёнки"),
  afterLabel: L("With film", "С плёнкой"),
  hint: L("Drag the line and compare the same room", "Двигайте линию и сравните ту же комнату"),
  slider: L("Compare without and with film", "Сравнить без плёнки и с плёнкой"),
  toggle: L("Show with film", "Показать с плёнкой"),
  toggleBack: L("Show without film", "Показать без плёнки"),
  scroll: L("Scroll", "Листайте"),
  promise: L("The sun stays outside. The view stays yours.", "Солнце остаётся снаружи. Вид остаётся вашим."),
};

export type SolarPain = {
  key: string;
  title: Localized;
  problem: Localized;
  solution: Localized;
  /** Как сейчас: стекло без плёнки. */
  problemPhoto: string;
  /** Тот же кадр с солнцезащитной плёнкой. */
  solutionPhoto: string;
};

export const SOLAR_PAINS: SolarPain[] = [
  {
    key: "heat",
    title: L("The room heats up", "В комнате жарко"),
    problem: L(
      "By afternoon the sun turns the room by the glass into a greenhouse. Blinds help, but then there is no view.",
      "К обеду солнце превращает комнату у стекла в теплицу. Шторы спасают, но тогда пропадает вид.",
    ),
    solution: L(
      "The film reflects part of the sun's heat before it gets inside. The room stays cooler and the blinds stay open.",
      "Плёнка отражает часть солнечного тепла ещё до того, как оно попало внутрь. В комнате прохладнее, шторы можно не закрывать.",
    ),
    problemPhoto: `${SOLAR_PHOTO_DIR}/heat-before.jpg`,
    solutionPhoto: `${SOLAR_PHOTO_DIR}/heat-after.jpg`,
  },
  {
    key: "glare",
    title: L("Glare on screens and floors", "Блики на экране и на полу"),
    problem: L(
      "Bright glare on the TV, the laptop and a glossy floor. You squint or move to another seat.",
      "Яркий блик на телевизоре, ноутбуке и глянцевом полу. Приходится щуриться или пересаживаться.",
    ),
    solution: L(
      "The film softens the bright light. The room stays light, but the glare goes away.",
      "Плёнка смягчает яркий свет. В комнате по-прежнему светло, а блики уходят.",
    ),
    problemPhoto: `${SOLAR_PHOTO_DIR}/glare-before.jpg`,
    solutionPhoto: `${SOLAR_PHOTO_DIR}/glare-after.jpg`,
  },
  {
    key: "fading",
    title: L("Furniture and floors fade", "Мебель и пол выгорают"),
    problem: L(
      "Sofa, rug, wood floor and art lose their color where the sun hits them every day.",
      "Диван, ковёр, паркет и картины теряют цвет там, где на них каждый день падает солнце.",
    ),
    solution: L(
      "Sun control film blocks UV, the main cause of fading. Colors keep much longer.",
      "Солнцезащитная плёнка блокирует ультрафиолет — главную причину выгорания. Цвета держатся намного дольше.",
    ),
    problemPhoto: `${SOLAR_PHOTO_DIR}/fading-before.jpg`,
    solutionPhoto: `${SOLAR_PHOTO_DIR}/fading-after.jpg`,
  },
  {
    key: "bills",
    title: L("The AC never stops", "Кондиционер работает без остановки"),
    problem: L(
      "Sunny glass makes the AC fight the sun all day, and the summer power bills show it.",
      "Солнечное стекло заставляет кондиционер весь день бороться с солнцем, и это видно по летним счетам.",
    ),
    solution: L(
      "Less heat comes through the glass, so the AC runs less to keep the same temperature.",
      "Через стекло проходит меньше тепла, и кондиционеру нужно меньше работать, чтобы держать ту же температуру.",
    ),
    problemPhoto: `${SOLAR_PHOTO_DIR}/bills-before.jpg`,
    solutionPhoto: `${SOLAR_PHOTO_DIR}/bills-after.jpg`,
  },
];

export const SOLAR_PAIN_TEXT = {
  kicker: L("What bothers you today", "Что мешает сейчас"),
  title: L("The sun is great outside, not on your sofa", "Солнце хорошо снаружи, а не на вашем диване"),
  lead: L(
    "Tap «How we solve it» to see the same room with sun control film.",
    "Нажмите «Как решаем», и увидите ту же комнату с солнцезащитной плёнкой.",
  ),
  problemTag: L("Problem", "Проблема"),
  solvedTag: L("With film", "С плёнкой"),
  solve: L("How we solve it", "Как решаем"),
  back: L("Show the problem", "Показать проблему"),
  quote: L(
    "The film goes on your existing glass from inside. No new windows, no construction, usually one day of work.",
    "Плёнка клеится изнутри на ваше стекло. Без замены окон и без стройки, обычно за один день.",
  ),
};

export type SolarBenefit = {
  key: string;
  title: Localized;
  text: Localized;
  /** Фото; у карточки без фото — крупное слово. */
  photo?: string;
  big?: Localized;
};

export const SOLAR_HIDDEN_BENEFITS: SolarBenefit[] = [
  {
    key: "uv",
    title: L("UV comes through closed windows", "Ультрафиолет проходит через закрытое окно"),
    text: L(
      "Ordinary glass lets part of the UV through. That is why things fade even with the windows shut. The film stops it at the glass.",
      "Обычное стекло пропускает часть ультрафиолета. Поэтому вещи выгорают даже при закрытых окнах. Плёнка останавливает его на стекле.",
    ),
    photo: `${SOLAR_PHOTO_DIR}/fading-after.jpg`,
  },
  {
    key: "privacy",
    title: L("Privacy in the daytime", "Днём вас не видно с улицы"),
    text: L(
      "Reflective films look like a mirror from outside on a sunny day, while you see out. At night, with lights on inside, it works the other way, so curtains are still needed then.",
      "Зеркальные плёнки снаружи в солнечный день выглядят как зеркало, а вы видите улицу. Вечером, когда внутри горит свет, всё наоборот, поэтому шторы тогда всё равно нужны.",
    ),
    photo: `${SOLAR_PHOTO_DIR}/privacy-day.jpg`,
  },
  {
    key: "view",
    title: L("The view stays", "Вид из окна остаётся"),
    text: L(
      "You choose how dark the film is. There are films that are barely visible and still cut the heat.",
      "Насколько тёмная будет плёнка, выбираете вы. Есть плёнки, которые почти незаметны и всё равно снижают жару.",
    ),
    photo: `${SOLAR_PHOTO_DIR}/view-stays.jpg`,
  },
  {
    key: "glass",
    big: L("Glass check", "Проверка стекла"),
    title: L("Not every film fits every glass", "Не всякая плёнка подходит к любому стеклу"),
    text: L(
      "Dual-pane, tinted and large glass on the sunny side can crack from heat with the wrong film. At the measurement we note the glass type and sun side and offer only films that fit it.",
      "Стеклопакет, тонированное и большое стекло на солнечной стороне может треснуть от перегрева с неподходящей плёнкой. На замере мы записываем тип стекла и сторону света и предлагаем только подходящие плёнки.",
    ),
  },
  {
    key: "savings",
    big: L("Savings", "Экономия"),
    title: L("It keeps paying back", "Она окупается каждое лето"),
    text: L(
      "Less heat through the glass means the AC works less every sunny day, year after year. How much depends on your glass, sun side and film.",
      "Меньше тепла через стекло — меньше работы кондиционера в каждый солнечный день, год за годом. Насколько меньше, зависит от стекла, стороны света и плёнки.",
    ),
  },
  {
    key: "day",
    big: L("1 day", "1 день"),
    title: L("No construction", "Без стройки"),
    text: L(
      "Usually one day of work. We install from inside, seal the edges and wash the glass.",
      "Обычно один день работы. Клеим изнутри, заделываем края и моем стекло.",
    ),
  },
];

export const SOLAR_BENEFIT_TEXT = {
  kicker: L("What clients rarely know", "О чём обычно не знают"),
  title: L("Film does more than shade", "Плёнка делает больше, чем просто тень"),
};

export const SOLAR_SERVICES_TEXT = {
  kicker: L("Your project", "Ваш проект"),
  title: L("What's included and what it costs", "Что входит и сколько стоит"),
  filmChoice: L("Choose the film", "Выберите плёнку"),
  included: L("Included", "Входит в проект"),
  options: L("Add if you like", "Добавьте, если нужно"),
  techTitle: L("Technical part", "Техническая часть"),
  techText: L(
    "Your glass by room, glass type and the specs of each film.",
    "Ваши стёкла по комнатам, тип стекла и характеристики каждой плёнки.",
  ),
  techButton: L("View technical part", "Ознакомиться с технической частью"),
  noSpecs: L(
    "Specs of this film are not in the catalog yet. Your manager will send them.",
    "Характеристик этой плёнки пока нет в каталоге. Менеджер пришлёт их отдельно.",
  ),
};

export const SOLAR_CLOSE_TEXT = {
  kicker: L("Your total", "Итого"),
  title: L("Your investment", "Ваша инвестиция"),
  note: L("everything selected above", "всё, что выбрано выше"),
  steps: [
    { title: L("1. Approve", "1. Одобрить"), text: L("your choice", "ваш выбор") },
    { title: L("2. Sign", "2. Подписать"), text: L("the agreement", "договор") },
    { title: L("3. Pay", "3. Оплатить"), text: L("the deposit", "аванс") },
  ],
  approve: L("Approve proposal", "Одобрить предложение"),
  pay: L("Go to payment", "Перейти к оплате"),
  pdf: L("Download presentation (PDF)", "Скачать презентацию (PDF)"),
  // Срок гарантии на солнцезащитную плёнку владелец ещё не подтвердил.
  warranty: L(
    "Warranty depends on the film you choose; its term is written in your agreement.",
    "Гарантия зависит от выбранной плёнки; её срок указан в договоре.",
  ),
};

export function solarText(text: Localized, language: ProposalLanguage) {
  return language === "ru" ? text.ru : text.en;
}

/** Все фото солнцезащитного КП — для проверки, что файлы на месте. */
export function solarStoryPhotos(): string[] {
  return [
    SOLAR_DEMO.before,
    SOLAR_DEMO.after,
    ...SOLAR_PAINS.flatMap((pain) => [pain.problemPhoto, pain.solutionPhoto]),
    ...SOLAR_HIDDEN_BENEFITS.flatMap((benefit) => (benefit.photo ? [benefit.photo] : [])),
  ];
}
