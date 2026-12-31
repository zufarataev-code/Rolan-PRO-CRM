/**
 * КП по направлениям (Owner, 2026-12-12: «Реализуй КП в CRM для каждого направления»).
 *
 * Образец — демо «RolanPRO — КП по услугам» от 10 декабря: у каждого
 * направления своя обложка с фото «до / после», заголовок, три факта и
 * свои шаги работы. У смарт-плёнки сверх того — презентация продукта,
 * техническая часть, стандартный чертёж по размерам и одна из четырёх
 * закреплённых схем подключения (A–D).
 *
 * Здесь только данные и расчёты, без разметки: их проверяют тесты, а
 * страница КП (`ClientProposalView`) их показывает. Тексты постоянные для
 * направления, поэтому живут в коде, а не пишутся менеджером заново.
 *
 * Фото — только фотореалистичные (правило владельца от 10 декабря).
 */

export type ProposalLanguage = "en" | "ru";
export type ProposalDirection = "smart" | "solar" | "decorative" | "safety";

/** Код услуги в базе → направление КП. Приватная плёнка показывается как декоративная. */
const DIRECTION_BY_SERVICE_CODE: Record<string, ProposalDirection> = {
  SMART_FILM: "smart",
  SOLAR_FILM: "solar",
  SAFETY_FILM: "safety",
  DECORATIVE_FILM: "decorative",
  PRIVACY_FILM: "decorative",
};

type ItemLike = Record<string, any>;

function itemText(item: ItemLike) {
  return [
    item?.film?.category_name_en,
    item?.film?.category_name,
    item?.service_type?.name_en,
    item?.service_type?.name,
    item?.title_en,
    item?.title,
  ].filter(Boolean).join(" ").toLowerCase();
}

/**
 * Направление позиции: по коду услуги, а у старых позиций без кода — по
 * названию категории плёнки или услуги. Сопутствующие работы (снятие
 * старой плёнки, силикон, электрика, мойка) направления не имеют.
 */
export function proposalItemDirection(item: ItemLike): ProposalDirection | null {
  const code = String(item?.service_type?.service_code ?? "").toUpperCase();
  if (code) return DIRECTION_BY_SERVICE_CODE[code] ?? null;
  const raw = itemText(item);
  if (/smart|pdlc|switchable|смарт/.test(raw)) return "smart";
  if (/safety|security|protect|защит/.test(raw)) return "safety";
  if (/decor|privacy|frost|декор|приват/.test(raw)) return "decorative";
  if (/solar|sun|heat|солнц/.test(raw)) return "solar";
  return null;
}

/**
 * Направления КП, главное первым (по сумме позиций). Считаем плёночные
 * позиции: прежняя CRM ставит «SOLAR_FILM» по умолчанию строке без
 * направления, и без этого фильтра у смарт-проекта появлялась бы лишняя
 * вкладка «Солнцезащитная».
 */
export function proposalDirections(items: ItemLike[]): ProposalDirection[] {
  const list = Array.isArray(items) ? items : [];
  const films = list.filter((item) => item?.item_kind === "film" || snapshotWindows(item).length > 0);
  const source = films.length ? films : list;
  const totals = new Map<ProposalDirection, number>();
  for (const item of source) {
    const direction = proposalItemDirection(item);
    if (!direction) continue;
    totals.set(direction, (totals.get(direction) ?? 0) + (Number(item?.line_price) || 0));
  }
  return [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([direction]) => direction);
}

export function snapshotWindows(item: ItemLike): any[] {
  const windows = item?.measurement_snapshot?.windows;
  return Array.isArray(windows) ? windows : [];
}

type Localized = { en: string; ru: string };
const L = (en: string, ru: string): Localized => ({ en, ru });

export type DirectionShowcase = {
  direction: ProposalDirection;
  tab: Localized;
  /** Фото обложки: «до» и «после» (без плёнки / с плёнкой, прозрачное / матовое). */
  photos: { before: string; after: string };
  beforeLabel: Localized;
  afterLabel: Localized;
  /** Заголовок: обычная часть и выделенная мятным. */
  title: { lead: Localized; accent: Localized };
  subtitle: Localized;
  facts: Array<{ value: Localized; label: Localized }>;
  steps: Array<{ title: Localized; text: Localized }>;
};

const PHOTO_DIR = "/proposal/services";

export const DIRECTION_SHOWCASES: Record<ProposalDirection, DirectionShowcase> = {
  solar: {
    direction: "solar",
    tab: L("Sun control", "Солнцезащитная"),
    photos: { before: `${PHOTO_DIR}/solar-before.jpg`, after: `${PHOTO_DIR}/solar-after.jpg` },
    beforeLabel: L("Without film", "Без плёнки"),
    afterLabel: L("With film", "С плёнкой"),
    title: { lead: L("Cool rooms.", "Прохладно в доме."), accent: L("Same view.", "Вид тот же.") },
    subtitle: L(
      "Cuts heat and glare from the sun, keeps the view and protects floors and furniture from fading.",
      "Убирает жару и блики от солнца, сохраняет вид из окна и защищает полы и мебель от выгорания.",
    ),
    facts: [
      { value: L("Less heat", "Меньше жары"), label: L("cooler rooms, AC runs less", "кондиционер работает меньше") },
      { value: L("UV", "UV"), label: L("blocked, colors keep longer", "блокирует, цвета не выгорают") },
      { value: L("1 day", "1 день"), label: L("usual install", "обычно идёт монтаж") },
    ],
    steps: [
      { title: L("Measure", "Замер"), text: L("Free visit. We measure every glass and show film samples.", "Бесплатный выезд. Меряем каждое стекло и показываем образцы плёнки.") },
      { title: L("Order", "Заказ"), text: L("You approve, pay the deposit, film is cut to your sizes.", "Вы согласуете КП и вносите аванс, плёнку режем под ваши размеры.") },
      { title: L("Install", "Монтаж"), text: L("Clean install from inside, edges sealed, glass washed. Usually one day.", "Аккуратный монтаж изнутри, края заделаны, стекло вымыто. Обычно за один день.") },
    ],
  },
  decorative: {
    direction: "decorative",
    tab: L("Decorative", "Декоративная"),
    photos: { before: `${PHOTO_DIR}/decorative-before.jpg`, after: `${PHOTO_DIR}/decorative-after.jpg` },
    beforeLabel: L("Plain glass", "Обычное стекло"),
    afterLabel: L("Decor film", "С декором"),
    title: { lead: L("Glass with", "Стекло"), accent: L("character.", "с характером.") },
    subtitle: L(
      "Frosted bands, patterns and logos on office and home glass. Privacy at eye level, daylight stays.",
      "Матовые полосы, узоры и логотипы на стекле офиса и дома. Приватность на уровне глаз, дневной свет остаётся.",
    ),
    facts: [
      { value: L("Privacy", "Приватность"), label: L("where you need it", "там, где нужно") },
      { value: L("Logo", "Логотип"), label: L("cut to order", "вырежем под заказ") },
      { value: L("Removable", "Снимается"), label: L("no glass damage", "без вреда стеклу") },
    ],
    steps: [
      { title: L("Measure", "Замер"), text: L("Free visit. We measure the glass and agree the design and the band height.", "Бесплатный выезд. Меряем стекло, согласуем дизайн и высоту полосы.") },
      { title: L("Order", "Заказ"), text: L("You approve the design and pay the deposit. We cut the film to your layout.", "Вы согласуете дизайн и вносите аванс. Плёнку режем под вашу раскладку.") },
      { title: L("Install", "Монтаж"), text: L("Clean install, edges trimmed, glass washed. Usually one day.", "Аккуратный монтаж, края подрезаны, стекло вымыто. Обычно за один день.") },
    ],
  },
  safety: {
    direction: "safety",
    tab: L("Safety", "Защитная"),
    photos: { before: `${PHOTO_DIR}/safety-before.jpg`, after: `${PHOTO_DIR}/safety-after.jpg` },
    beforeLabel: L("Normal day", "Обычный день"),
    afterLabel: L("After a hit", "После удара"),
    title: { lead: L("Glass that", "Стекло, которое"), accent: L("holds.", "держит удар.") },
    subtitle: L(
      "Clear security film keeps broken glass in the frame. Slows break-ins and protects people from flying shards.",
      "Прозрачная защитная плёнка удерживает разбитое стекло в раме. Замедляет взлом и защищает людей от осколков.",
    ),
    facts: [
      { value: L("Clear", "Прозрачная"), label: L("looks like plain glass", "выглядит как обычное стекло") },
      { value: L("Shards", "Осколки"), label: L("stay in the frame", "остаются в раме") },
      { value: L("Slower", "Дольше"), label: L("smash and grab", "взлом через стекло") },
    ],
    steps: [
      { title: L("Measure", "Замер"), text: L("Free visit. We measure every glass and check the frames.", "Бесплатный выезд. Меряем каждое стекло и осматриваем рамы.") },
      { title: L("Order", "Заказ"), text: L("You approve, pay the deposit, film is cut to your sizes.", "Вы согласуете КП и вносите аванс, плёнку режем под ваши размеры.") },
      { title: L("Install", "Монтаж"), text: L("Film goes edge to edge and is sealed to the frame where the package includes it.", "Плёнка от края до края, по пакету — с креплением к раме.") },
    ],
  },
  smart: {
    direction: "smart",
    tab: L("Smart glass", "Смарт-плёнка"),
    photos: { before: `${PHOTO_DIR}/smart-before.jpg`, after: `${PHOTO_DIR}/smart-after.jpg` },
    beforeLabel: L("Clear", "Прозрачное"),
    afterLabel: L("Private", "Приватное"),
    title: { lead: L("Smart glass:", "Смарт-стекло:"), accent: L("private in one tap.", "приватность одним касанием.") },
    subtitle: L(
      "Clear when you want the view. Private in one tap, day and night.",
      "Прозрачное, когда нужен вид. Приватное одним касанием, днём и ночью.",
    ),
    facts: [
      { value: L("1 tap", "1 касание"), label: L("clear to private", "из прозрачного в приватное") },
      { value: L("No blinds", "Без штор"), label: L("clean glass", "чистое стекло") },
      { value: L("3", "3"), label: L("visits", "выезда") },
    ],
    steps: [
      { title: L("Wiring", "Электрика"), text: L("First visit: the power unit and the cable to each glass.", "Первый выезд: блок питания и кабель к каждому стеклу.") },
      { title: L("Film and start-up", "Плёнка и запуск"), text: L("Second visit: film on the glass, connection and the first switch-on.", "Второй выезд: плёнка на стекле, подключение и первое включение.") },
      { title: L("Edge finishing", "Отделка краёв"), text: L("Third visit: edges and cable finished, handover and how to use it.", "Третий выезд: отделка краёв и кабеля, сдача и обучение управлению.") },
    ],
  },
};

export function localized(text: Localized, language: ProposalLanguage) {
  return language === "ru" ? text.ru : text.en;
}

/* ---------------------------------------------------------------------- */
/* Смарт-плёнка: презентация и техническая часть                          */
/* ---------------------------------------------------------------------- */

export const SMART_HOW_IT_WORKS = [
  {
    photo: `${PHOTO_DIR}/smart-how-off.jpg`,
    title: L("Power off: private", "Питание выключено: приватно"),
    alt: L("Smart glass with power off: milky white, the garden behind it is hidden", "Смарт-стекло без питания: молочно-белое, сад за ним не виден"),
    text: L(
      "Liquid crystals inside the film sit in random directions and scatter light. The glass turns milky white. Light comes in, the view is closed.",
      "Жидкие кристаллы внутри плёнки стоят хаотично и рассеивают свет. Стекло молочно-белое: свет проходит, вид закрыт.",
    ),
  },
  {
    photo: `${PHOTO_DIR}/smart-how-on.jpg`,
    title: L("Power on: clear", "Питание включено: прозрачно"),
    alt: L("The same glass with power on: clear, the garden is visible", "То же стекло с питанием: прозрачное, сад виден"),
    text: L(
      "One tap sends power to the film. The crystals line up and light goes straight through. The glass is clear again.",
      "Одно касание подаёт питание на плёнку. Кристаллы выстраиваются, и свет проходит прямо. Стекло снова прозрачное.",
    ),
  },
];

export const SMART_BENEFITS = [
  { title: L("Privacy in one tap", "Приватность одним касанием"), text: L("Day and night, lights on or off.", "Днём и ночью, со светом и без.") },
  { title: L("No blinds or curtains", "Без жалюзи и штор"), text: L("Clean glass, nothing to dust.", "Чистое стекло, нечему пылиться.") },
  { title: L("Daylight stays", "Дневной свет остаётся"), text: L("Frosted glass still lets light in.", "Матовое стекло пропускает свет.") },
  { title: L("Smart home ready", "Умный дом"), text: L("App, Alexa, Google, Apple.", "Приложение, Alexa, Google, Apple.") },
  { title: L("On your existing glass", "На ваше стекло"), text: L("No new windows needed.", "Новые окна не нужны.") },
  { title: L("Not a heat film", "Не от жары"), text: L("Add sun control film where heat matters.", "От жары добавляем солнцезащитную плёнку.") },
];

/**
 * Технические данные смарт-плёнки. `confirmed: false` — значение ещё
 * не подтвердил поставщик: клиент такую строку не видит. Пустая строка
 * честнее выдуманной (демо помечало их «to confirm»). Когда поставщик
 * подтвердит, достаточно поставить `confirmed: true` и вписать значение.
 */
export const SMART_SPECS: Array<{ label: Localized; value: Localized; confirmed: boolean }> = [
  { label: L("Power off", "Без питания"), value: L("Frosted milky white. Private day and night", "Матовое молочно-белое. Приватно днём и ночью"), confirmed: true },
  { label: L("Power on", "С питанием"), value: L("Clear glass", "Прозрачное стекло"), confirmed: true },
  { label: L("Dimming", "Плавная регулировка"), value: L("No, on and off only", "Нет, только вкл. и выкл."), confirmed: true },
  { label: L("Power in", "Питание"), value: L("110–120V AC, a regular outlet", "110–120 В, обычная розетка"), confirmed: true },
  { label: L("Heat", "Тепло"), value: L("Not a heat film. Add sun control film for heat", "Не защищает от жары. Для этого — солнцезащитная плёнка"), confirmed: true },
  { label: L("Control", "Управление"), value: L("Remote, wall switch, Wi-Fi app, Alexa, Google, Apple", "Пульт, настенный выключатель, приложение, Alexa, Google, Apple"), confirmed: true },
  { label: L("Install", "Монтаж"), value: L("3 visits: wiring, then film and start-up, then edge finishing", "3 выезда: электрика, затем плёнка и запуск, затем отделка краёв"), confirmed: true },
  // Ждут подтверждения поставщика (список от 10 декабря).
  { label: L("Light through, clear state", "Светопропускание, прозрачное"), value: L("", ""), confirmed: false },
  { label: L("Haze, frosted state", "Матовость, без питания"), value: L("", ""), confirmed: false },
  { label: L("Voltage to the film", "Напряжение на плёнку"), value: L("48V AC", "48 В переменного тока"), confirmed: false },
  { label: L("Power use", "Потребление"), value: L("About 6 W per m², 0.6 W per sq ft", "Около 6 Вт на м²"), confirmed: false },
  { label: L("Switching time", "Время переключения"), value: L("", ""), confirmed: false },
  { label: L("UV blocking", "Защита от UV"), value: L("", ""), confirmed: false },
  { label: L("Lifespan", "Срок службы"), value: L("", ""), confirmed: false },
  { label: L("Warranty", "Гарантия"), value: L("", ""), confirmed: false },
  { label: L("Working temperature", "Рабочая температура"), value: L("", ""), confirmed: false },
];

export function confirmedSmartSpecs() {
  return SMART_SPECS.filter((spec) => spec.confirmed && spec.value.en.trim());
}

/**
 * Паспорта смарт-плёнки (PDF), по цвету. КП ссылается на паспорт, а не
 * вкладывает его в себя (Owner, 2026-12-10). Ссылки — одно место: когда
 * паспорта переедут на сайт или портал, меняется только `SMART_PASSPORT_BASE`.
 */
export const SMART_PASSPORT_BASE = "https://claude.ai/artifact/AnkdhL2TNoK1gPVwDrJPBe";
export type SmartFilmColor = "white" | "gray" | "black" | "hd-black";

export function smartFilmColor(text: string): SmartFilmColor {
  const value = text.toLowerCase();
  if (/\bhd\b/.test(value)) return "hd-black";
  if (/black|ч[её]рн/.test(value)) return "black";
  if (/gr[ae]y|сер/.test(value)) return "gray";
  return "white";
}

export function smartPassportLinks(items: ItemLike[]) {
  const text = (Array.isArray(items) ? items : [])
    .filter((item) => proposalItemDirection(item) === "smart")
    .map((item) => [
      itemText(item),
      item?.description_en,
      item?.description,
      item?.film?.brand_name_en,
      item?.film?.model_name_en,
      item?.film?.model_name,
      ...(Array.isArray(item?.dynamic_fields?.materials) ? item.dynamic_fields.materials : []),
    ].filter(Boolean).join(" ").toLowerCase())
    .join(" ");
  const color = smartFilmColor(text);
  const others = (["white", "gray", "black", "hd-black"] as SmartFilmColor[]).filter((candidate) => candidate !== color);
  return {
    color,
    main: `${SMART_PASSPORT_BASE}#${color}`,
    others: others.map((candidate) => ({ color: candidate, href: `${SMART_PASSPORT_BASE}#${candidate}` })),
    overview: `${SMART_PASSPORT_BASE}#overview`,
  };
}

/* ---------------------------------------------------------------------- */
/* Смарт-плёнка: стандартный чертёж и схема подключения                  */
/* ---------------------------------------------------------------------- */

/**
 * Стандарт подключения (Owner, 2026-12-10: «схема подключения у нас
 * одинакова, не меняется»). Блок управляет одной зоной или несколькими;
 * выключатель проводной или Wi-Fi. Итого ровно четыре схемы.
 *
 * A — один блок, одна зона (все стёкла помещения включаются вместе), проводной выключатель
 * B — то же, Wi-Fi выключатель
 * C — один блок, несколько зон (каждое стекло отдельно), проводной выключатель
 * D — то же, Wi-Fi выключатель
 *
 * Нагрузка — по правилам CRM: 6 Вт на м² плёнки и запас 20 %, на плёнку 48 В.
 */
export const SMART_STANDARD = {
  wattsPerSquareMetre: 6,
  reserve: 1.2,
  outputVolts: 48,
  inputVolts: "110–120V AC",
  unitSizes: [50, 100, 200, 300, 500, 1000],
} as const;

export type SmartControlMode = "group" | "multi";
export type SmartSwitch = "wired" | "wifi";
export type SmartSchemeCode = "A" | "B" | "C" | "D";

export const SMART_SCHEMES: Array<{ code: SmartSchemeCode; mode: SmartControlMode; control: SmartSwitch; unit: Localized; switchName: Localized }> = [
  { code: "A", mode: "group", control: "wired", unit: L("One unit, one zone", "Один блок, одна зона"), switchName: L("Wired wall switch", "Проводной выключатель") },
  { code: "B", mode: "group", control: "wifi", unit: L("One unit, one zone", "Один блок, одна зона"), switchName: L("Wi-Fi switch", "Wi-Fi выключатель") },
  { code: "C", mode: "multi", control: "wired", unit: L("One unit, several zones", "Один блок, несколько зон"), switchName: L("Wired wall switch", "Проводной выключатель") },
  { code: "D", mode: "multi", control: "wifi", unit: L("One unit, several zones", "Один блок, несколько зон"), switchName: L("Wi-Fi switch", "Wi-Fi выключатель") },
];

/** Чем управляет помещение без выключателя в КП: пульт идёт в комплекте с блоком питания. */
export const SMART_REMOTE_ONLY = L("Remote control", "Пульт");

/** Схемы для подписи под чертежами; без выключателя в КП их две, и обе с пультом. */
export function smartSchemesFor(wallSwitch: boolean) {
  return wallSwitch ? SMART_SCHEMES : SMART_SCHEMES.filter((scheme) => scheme.control === "wired").map((scheme) => ({ ...scheme, switchName: SMART_REMOTE_ONLY }));
}

export function smartSchemeCode(mode: SmartControlMode, control: SmartSwitch): SmartSchemeCode {
  return SMART_SCHEMES.find((scheme) => scheme.mode === mode && scheme.control === control)!.code;
}

export type SmartGlass = { code: string; name: string; widthIn: number; heightIn: number; sqft: number; door: boolean };

export type SmartRoomPlan = {
  room: string;
  glasses: SmartGlass[];
  mode: SmartControlMode;
  control: SmartSwitch;
  /** Есть ли в КП выключатель на стену; без него помещением управляет только пульт. */
  wallSwitch: boolean;
  code: SmartSchemeCode;
  /** Сколько зон управления: «группа» — одна, мультизона — по стеклу. */
  zones: number;
  sqft: number;
  loadW: number;
  requiredW: number;
  /** Мощность блока; `null` — нагрузка больше самого большого блока, нужен инженерный расчёт. */
  unitW: number | null;
  /** Как в прежней CRM (`syncSmartRoomPlan`): больше 1000 Вт — не подбираем блок, а считает инженер. */
  engineeringRequired: boolean;
  /** Модель блока из замера, если менеджер её выбрал. */
  unitModel: string | null;
};

const MM_PER_INCH = 25.4;
const SQFT_TO_M2 = 0.09290304;

function inches(win: any, key: "width" | "height") {
  const direct = Number(win?.[`${key}_in`]);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const mm = Number(win?.[key]);
  return Number.isFinite(mm) && mm > 0 ? mm / MM_PER_INCH : 0;
}

/** Модель блока «Rolan Control 300W» → 300. */
function unitWattsFromModel(model: string | null) {
  const match = String(model ?? "").match(/(\d{2,4})\s*w/i);
  return match ? Number(match[1]) : 0;
}

export function inferredMode(items: ItemLike[]): SmartControlMode {
  return items.some((item) => /multi-?zone|мультизон/i.test(`${item?.title_en ?? ""} ${item?.title ?? ""} ${item?.title_ru ?? ""}`))
    ? "multi"
    : "group";
}

export function inferredSwitch(items: ItemLike[]): SmartSwitch {
  return items.some((item) => /wi-?fi|lutron|alexa|google home|apple home/i.test(`${item?.title_en ?? ""} ${item?.title ?? ""} ${item?.description_en ?? ""}`))
    ? "wifi"
    : "wired";
}

const WALL_SWITCH = /(wall|wi-?fi|smart|lutron|extra|additional)[\s-]*(mounted\s*)?(light\s*)?switch(es)?\b|выключател/i;

/**
 * В КП есть выключатель на стену (Owner, 2026-12-20: «один доп выключатель на стену к пульту (пульт идёт
 * в комплекте с блоком)»). Строка из замера помечена ролью `switch`; добавленную руками узнаём по названию.
 * Опция, которую клиент не отметил, не считается.
 */
export function hasWallSwitch(items: ItemLike[] | null | undefined): boolean {
  return (Array.isArray(items) ? items : []).some((item) =>
    item?.client_selected !== false
    && (item?.dynamic_fields?.smart_role === "switch" || [item?.title_en, item?.title_ru, item?.title].some((title) => WALL_SWITCH.test(String(title ?? "")))));
}

/**
 * План смарт-проекта по помещениям: стёкла из замера, схема и блок.
 *
 * Схему берём из снимка замера (`window.smart.control_mode` и
 * `window.smart.control` — их пишет прежняя CRM при публикации КП), а у
 * старых КП без них — по позициям: «Multi-Zone Power Supply» значит
 * мультизону, Wi-Fi/Lutron/голосовое управление — Wi-Fi выключатель.
 * Без строки выключателя в КП (`hasWallSwitch`) помещением управляет пульт из комплекта блока:
 * остаётся буква по блоку, A или C, а выключателя, приложения и голоса на чертеже нет.
 */
export function smartRoomPlans(items: ItemLike[]): SmartRoomPlan[] {
  const list = Array.isArray(items) ? items : [];
  const smartItems = list.filter((item) => proposalItemDirection(item) === "smart");
  const fallbackMode = inferredMode(smartItems);
  const fallbackSwitch = inferredSwitch(smartItems);
  const wallSwitch = hasWallSwitch(list);
  const rooms = new Map<string, { glasses: Array<Omit<SmartGlass, "code">>; modes: string[]; controls: string[]; models: string[] }>();

  for (const item of smartItems) {
    if (item?.client_selected === false) continue;
    for (const win of snapshotWindows(item)) {
      const widthIn = inches(win, "width");
      const heightIn = inches(win, "height");
      if (!(widthIn > 0 && heightIn > 0)) continue;
      const room = String(win?.room_name || item?.room_name || "Project").trim() || "Project";
      const entry = rooms.get(room) ?? { glasses: [], modes: [], controls: [], models: [] };
      const qty = Math.max(1, Math.round(Number(win?.quantity) || 1));
      const name = String(win?.window_name || "Glass").trim() || "Glass";
      const door = /door|двер/i.test(`${win?.window_type ?? ""} ${name}`);
      // Плёнка клеится на каждое стекло отдельно: у окна из нескольких стёкол
      // берём размеры стёкол (`panels` из замера), а не всего проёма.
      const panes = (Array.isArray(win?.panels) ? win.panels : [])
        .map((pane: any) => ({ widthIn: Number(pane?.width_in) || 0, heightIn: Number(pane?.height_in) || 0 }))
        .filter((pane: { widthIn: number; heightIn: number }) => pane.widthIn > 0 && pane.heightIn > 0);
      const sheets = panes.length > 1 ? panes : [{ widthIn, heightIn }];
      for (let index = 0; index < qty; index += 1) {
        sheets.forEach((sheet: { widthIn: number; heightIn: number }, paneIndex: number) => {
          const base = qty > 1 ? `${name} ${index + 1}` : name;
          entry.glasses.push({
            name: sheets.length > 1 ? `${base} · ${paneIndex + 1}` : base,
            widthIn: sheet.widthIn,
            heightIn: sheet.heightIn,
            sqft: (sheet.widthIn * sheet.heightIn) / 144,
            door,
          });
        });
      }
      if (win?.smart?.control_mode) entry.modes.push(String(win.smart.control_mode));
      if (win?.smart?.control) entry.controls.push(String(win.smart.control));
      if (win?.smart?.power_supply_model) entry.models.push(String(win.smart.power_supply_model));
      rooms.set(room, entry);
    }
  }

  return [...rooms.entries()].map(([room, entry]) => {
    const mode: SmartControlMode = entry.modes.length ? (entry.modes.includes("multi") ? "multi" : "group") : fallbackMode;
    const measured: SmartSwitch = entry.controls.length ? (entry.controls.includes("wifi") ? "wifi" : "wired") : fallbackSwitch;
    const control: SmartSwitch = wallSwitch ? measured : "wired";
    const glasses = entry.glasses.map((glass, index) => ({ ...glass, code: `Z${mode === "multi" ? index + 1 : 1}` }));
    const sqft = glasses.reduce((sum, glass) => sum + glass.sqft, 0);
    const loadW = sqft * SQFT_TO_M2 * SMART_STANDARD.wattsPerSquareMetre;
    const requiredW = Math.ceil(loadW * SMART_STANDARD.reserve);
    const unitModel = entry.models[0] ?? null;
    const fromModel = unitWattsFromModel(unitModel);
    const sizes = SMART_STANDARD.unitSizes as readonly number[];
    const modelFits = fromModel >= requiredW && fromModel > 0;
    const unitW = modelFits ? fromModel : sizes.find((size) => size >= requiredW) ?? null;
    return {
      room,
      glasses,
      mode,
      control,
      wallSwitch,
      code: smartSchemeCode(mode, control),
      zones: mode === "multi" ? glasses.length : 1,
      sqft,
      loadW,
      requiredW,
      unitW,
      engineeringRequired: unitW === null,
      unitModel: modelFits ? unitModel : null,
    };
  });
}

function escapeXml(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]!));
}

function oneDecimal(value: number) {
  return (Math.round(value * 10) / 10).toLocaleString("en-US");
}

const DRAWING_COLORS = {
  emerald: "#002E32",
  mid: "#004D4F",
  mint: "#D2E3DA",
  offWhite: "#F7F8F9",
  ink: "#3C3C3B",
  muted: "#5f6b66",
  copper: "#B8732E",
  glass: "#E3E8EA",
};

const MAX_DRAWN_GLASSES = 8;

/** Настоящий логотип (файл из брендбука 2026, не перерисован и не перекрашен). */
export const RP_LOGO_SRC = "/brand/rolan-pro-logo-dark.svg";

/**
 * Стандартный чертёж смарт-помещения «SG-1»: всегда один и тот же лист.
 * A — стёкла с размерами в дюймах и зонами, B — схема подключения по
 * одной из четырёх закреплённых схем, C — штамп с данными проекта.
 * Порт генератора из демо от 10 декабря, слово в слово по смыслу.
 */
export function smartDrawingSvg(plan: SmartRoomPlan, options: { project?: string; date?: string; language?: ProposalLanguage; sheet?: string } = {}) {
  const ru = options.language === "ru";
  const C = DRAWING_COLORS;
  const glasses = plan.glasses;
  const count = glasses.length;
  const out: string[] = [];
  const text = (x: number, y: number, value: string, cls: string, extra = "") => out.push(`<text x="${x}" y="${y}" class="${cls}" ${extra}>${value}</text>`);
  const scheme = smartSchemesFor(plan.wallSwitch).find((candidate) => candidate.code === plan.code)!;
  const schemeName = `${localized(scheme.unit, options.language ?? "en")} · ${localized(scheme.switchName, options.language ?? "en")}`;

  out.push(`<svg viewBox="0 0 1000 720" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escapeXml(`${ru ? "Чертёж смарт-стекла" : "Smart glass drawing"} ${plan.room}`)}">
<style>.t{font:500 13px 'Wix Madefor Display',system-ui,sans-serif;fill:${C.ink}}.tb{font:600 13px 'Wix Madefor Display',system-ui,sans-serif;fill:${C.emerald}}
.ts{font:400 11px 'Wix Madefor Display',system-ui,sans-serif;fill:${C.muted}}.th{font:500 13px Unbounded,system-ui,sans-serif;fill:${C.emerald};letter-spacing:.04em}
.tw{font:500 13px Unbounded,system-ui,sans-serif;fill:${C.offWhite};letter-spacing:.06em}.tz{font:700 12px 'Wix Madefor Display',sans-serif;fill:${C.offWhite}}
.d{stroke:${C.mid};stroke-width:1}.cu{stroke:${C.copper};stroke-width:2;fill:none}</style>
<defs><marker id="sxa" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1L9 5L0 9z" fill="${C.mid}"/></marker>
<pattern id="sxh" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="${C.glass}"/><line x1="0" y1="0" x2="0" y2="8" stroke="#fff" stroke-width="2"/></pattern></defs>
<rect x="10" y="10" width="980" height="700" rx="6" fill="#fff" stroke="${C.emerald}" stroke-width="2"/>
<rect x="10" y="10" width="980" height="40" rx="6" fill="${C.emerald}"/><rect x="10" y="40" width="980" height="10" fill="${C.emerald}"/>`);
  text(30, 36, ru ? "СМАРТ-СТЕКЛО · СТАНДАРТНЫЙ ЧЕРТЁЖ" : "SMART GLASS · STANDARD DRAWING", "tw");
  text(970, 36, `${ru ? "СХЕМА" : "SCHEME"} ${plan.code} · ${ru ? "ЛИСТ" : "SHEET"} ${escapeXml(options.sheet ?? "1/1")}`, "tw", 'text-anchor="end"');

  // ---- A. Стёкла ----
  const zonesWord = ru ? `зон: ${plan.zones}` : `${plan.zones} zone${plan.zones === 1 ? "" : "s"}`;
  text(30, 78, "A", "th");
  text(50, 78, ru
    ? `Стёкла · плёнка на каждом стекле · размеры в дюймах · ${zonesWord}`
    : `Glass elevation · film on each glass · sizes in inches · ${zonesWord}`, "t");
  if (count) {
    // На листе помещается до 8 стёкол; остальные перечислены строкой ниже,
    // иначе промежутки съедают ширину и масштаб уходит в минус.
    const drawn = glasses.slice(0, MAX_DRAWN_GLASSES);
    const shown = drawn.length;
    const gap = shown > 6 ? 30 : 56;
    const availW = 860 - gap * (shown - 1);
    const sumW = drawn.reduce((sum, glass) => sum + glass.widthIn, 0);
    const maxH = Math.max(...drawn.map((glass) => glass.heightIn));
    const scale = Math.min(availW / sumW, 170 / maxH);
    const top = 118;
    let x = 80 + (860 - (sumW * scale + gap * (shown - 1))) / 2;
    for (const glass of drawn) {
      const w = glass.widthIn * scale;
      const h = glass.heightIn * scale;
      const yb = top + h;
      out.push(`<rect x="${x}" y="${top}" width="${w}" height="${h}" fill="url(#sxh)" stroke="${C.emerald}" stroke-width="1.6"/>`);
      if (glass.door) out.push(`<rect x="${x + w - 11}" y="${top + h * 0.5}" width="5" height="${Math.max(14, h * 0.14)}" rx="2.5" fill="${C.ink}"/>`);
      out.push(`<line x1="${x + 3}" y1="${top + 3}" x2="${x + w - 3}" y2="${top + 3}" stroke="${C.emerald}" stroke-width="3"/>`);
      out.push(`<path d="M${x + w - 8} ${top} V${top - 20} H${x + w + Math.min(18, gap / 2)}" class="cu"/>`);
      out.push(`<circle cx="${x + w / 2}" cy="${top + h / 2}" r="15" fill="${C.emerald}"/>`);
      text(x + w / 2, top + h / 2 + 4, glass.code, "tz", 'text-anchor="middle"');
      const hx = x - 12;
      out.push(`<line x1="${hx}" y1="${top}" x2="${hx}" y2="${yb}" class="d" marker-start="url(#sxa)" marker-end="url(#sxa)"/>`);
      text(hx - 5, top + h / 2, oneDecimal(glass.heightIn), "ts", `text-anchor="middle" transform="rotate(-90 ${hx - 5} ${top + h / 2})"`);
      const dy = yb + 16;
      out.push(`<line x1="${x}" y1="${dy}" x2="${x + w}" y2="${dy}" class="d" marker-start="url(#sxa)" marker-end="url(#sxa)"/>`);
      text(x + w / 2, dy + 15, `${oneDecimal(glass.widthIn)} × ${oneDecimal(glass.heightIn)}`, "tb", 'text-anchor="middle"');
      text(x + w / 2, dy + 31, `${escapeXml(glass.name.slice(0, 24))} · ${oneDecimal(glass.sqft)} sq ft`, "ts", 'text-anchor="middle"');
      x += w + gap;
    }
    if (count > shown) {
      const rest = glasses.slice(shown).map((glass) => `${glass.code} ${oneDecimal(glass.widthIn)}×${oneDecimal(glass.heightIn)}`).join(", ");
      text(80, 358, escapeXml(`${ru ? `Ещё ${count - shown} стёкол` : `${count - shown} more glass`}: ${rest}`.slice(0, 150)), "ts");
    }
    text(80, 374, ru
      ? "Тёмная линия сверху стекла — шина (busbar). Медная линия — выход кабеля к блоку питания."
      : "Dark line on top of each glass: busbar. Copper line: cable exit to the power unit.", "ts");
  }
  out.push(`<line x1="30" y1="388" x2="970" y2="388" stroke="${C.glass}" stroke-width="2"/>`);

  // ---- B. Схема подключения (закреплённый шаблон) ----
  text(30, 418, "B", "th");
  text(50, 418, `${ru ? "Подключение · схема" : "Wiring · scheme"} ${plan.code}: ${escapeXml(schemeName.toLowerCase())}`, "t");
  out.push(`<rect x="44" y="500" width="46" height="62" rx="8" fill="${C.offWhite}" stroke="${C.emerald}" stroke-width="1.6"/><rect x="58" y="514" width="5" height="14" rx="2" fill="${C.emerald}"/><rect x="71" y="514" width="5" height="14" rx="2" fill="${C.emerald}"/><circle cx="67" cy="544" r="4" fill="${C.emerald}"/>`);
  text(67, 580, ru ? "Розетка" : "Outlet", "tb", 'text-anchor="middle"');
  text(67, 595, escapeXml(SMART_STANDARD.inputVolts), "ts", 'text-anchor="middle"');
  out.push(`<path d="M90 522 H170 M90 540 H170" stroke="${C.ink}" stroke-width="1.6"/>`);
  out.push(`<rect x="170" y="466" width="160" height="118" rx="12" fill="${C.emerald}"/>`);
  text(250, 494, ru ? "БЛОК ПИТАНИЯ" : "POWER UNIT", "tw", 'text-anchor="middle"');
  text(250, 516, plan.unitW ? `${plan.unitW} W` : (ru ? "расчёт инженера" : "engineering"), "tz", 'text-anchor="middle" style="font-size:15px"');
  text(250, 534, `out ${SMART_STANDARD.outputVolts}V AC`, "tz", 'text-anchor="middle" style="font-weight:500"');
  text(178, 527, "IN", "tz", 'style="font-size:9px"');
  if (plan.wallSwitch) {
    out.push(`<rect x="236" y="578" width="28" height="12" rx="2" fill="${C.offWhite}" stroke="${C.emerald}"/>`);
    text(250, 572, "SW", "tz", 'text-anchor="middle" style="font-size:9px"');
  }
  const wifi = plan.control === "wifi";
  if (wifi) out.push(`<path d="M300 482 a14 14 0 0 1 20 0 M304 487 a8 8 0 0 1 12 0" stroke="${C.mint}" stroke-width="2" fill="none"/><circle cx="310" cy="492" r="2" fill="${C.mint}"/>`);

  // Выходы блока: «группа» — один выход на все стёкла, мультизона — по выходу на зону.
  const outputs = plan.mode === "multi" ? Math.max(1, count) : 1;
  const visible = Math.min(outputs, 5);
  const zSpan = 236;
  const step = Math.min(46, zSpan / Math.max(1, visible));
  const z0 = 446 + (zSpan - step * (visible - 1)) / 2;
  for (let index = 0; index < visible; index += 1) {
    const ty = 478 + (visible === 1 ? 47 : (94 * index) / (visible - 1));
    const zy = visible === 1 ? 525 : z0 + step * index;
    const label = plan.mode === "multi"
      ? (index === visible - 1 && outputs > visible
        ? (ru ? `ещё ${outputs - visible + 1} зон` : `+${outputs - visible + 1} more zones`)
        : `${glasses[index].code} · ${escapeXml(glasses[index].name.slice(0, 16))}`)
      : (ru ? `Z1 · все стёкла (${count})` : `Z1 · all glass (${count})`);
    out.push(`<circle cx="330" cy="${ty}" r="3" fill="${C.copper}"/><path d="M330 ${ty} H${376 + index * 4} V${zy} H452" class="cu"/>`);
    out.push(`<rect x="452" y="${zy - 13}" width="176" height="26" rx="6" fill="url(#sxh)" stroke="${C.emerald}" stroke-width="1.2"/>`);
    text(462, zy + 4, label, "tb");
  }
  text(452, 690, plan.mode === "multi"
    ? (ru ? "У каждой зоны свой кабель от блока." : "Each zone has its own cable from the unit.")
    : (ru ? "Все стёкла помещения включаются вместе." : "All glass in the room switches together."), "ts");
  const switchBox = `<rect x="222" y="632" width="56" height="50" rx="8" fill="${C.offWhite}" stroke="${C.emerald}" stroke-width="1.6"/>`;
  if (!plan.wallSwitch) {
    // Пульт: кнопка питания и три клавиши, связь с блоком по радио (пунктир).
    out.push(`<rect x="235" y="620" width="30" height="66" rx="9" fill="${C.emerald}"/><circle cx="250" cy="635" r="6" fill="${C.offWhite}"/><path d="M243 652 H257 M243 662 H257 M243 672 H257" stroke="${C.mint}" stroke-width="4" stroke-linecap="round"/>`);
    out.push(`<path d="M250 614 V590" stroke="${C.mid}" stroke-width="1.5" stroke-dasharray="4 4" fill="none"/>`);
    text(290, 650, ru ? "Пульт" : "Remote control", "tb");
    text(290, 666, ru ? "в комплекте с блоком" : "comes with the power unit", "ts");
    text(290, 681, ru ? "без проводов к блоку" : "no wires to the unit", "ts");
  } else if (wifi) {
    out.push(switchBox);
    out.push(`<path d="M236 664 a20 20 0 0 1 28 0 M241 670 a13 13 0 0 1 18 0" stroke="${C.emerald}" stroke-width="2" fill="none"/><circle cx="250" cy="675" r="2.5" fill="${C.emerald}"/><rect x="238" y="641" width="24" height="12" rx="3" fill="${C.emerald}"/>`);
    out.push(`<path d="M262 630 L300 590" stroke="${C.mid}" stroke-width="1.5" stroke-dasharray="4 4" fill="none"/>`);
    text(290, 650, ru ? "Wi-Fi выключатель / Lutron" : "Wi-Fi switch / Lutron", "tb");
    text(290, 666, ru ? "приложение · Alexa · Google · Apple" : "app · Alexa · Google · Apple", "ts");
    text(290, 681, ru ? "без проводов к блоку" : "no wires to the unit", "ts");
  } else {
    out.push(switchBox);
    out.push(`<rect x="240" y="640" width="20" height="34" rx="4" fill="${C.emerald}"/><path d="M244 640 V590 M256 640 V590" stroke="${C.ink}" stroke-width="1.6"/>`);
    text(290, 650, ru ? "Настенный выключатель" : "Wall switch", "tb");
    text(290, 666, ru ? "2 провода к клеммам SW" : "2 wires to SW terminals", "ts");
    text(290, 681, ru ? "пульт тоже работает" : "the remote still works", "ts");
  }

  // ---- C. Штамп ----
  out.push(`<rect x="660" y="402" width="310" height="290" rx="8" fill="#fff" stroke="${C.emerald}" stroke-width="1.2"/>`);
  out.push(`<rect x="661" y="403" width="308" height="62" rx="7" fill="${C.offWhite}"/>`);
  out.push(`<image href="${RP_LOGO_SRC}" x="676" y="414" width="160" height="40" preserveAspectRatio="xMinYMid meet"/>`);
  text(956, 440, ru ? "Стандарт SG-1" : "Standard SG-1", "ts", 'text-anchor="end"');
  const unit = plan.engineeringRequired
    ? `${ru ? "нужен инженерный расчёт" : "engineering required"} · ${plan.requiredW} W`
    : `${plan.unitModel ? escapeXml(plan.unitModel) : `${plan.unitW} W`} · ${ru ? "нагрузка" : "load"} ${Math.round(plan.loadW)} W + 20%`;
  const rows: Array<[string, string]> = [
    [ru ? "Объект" : "Project", escapeXml(String(options.project || plan.room || "—").slice(0, 26))],
    [ru ? "Помещение" : "Room", escapeXml(plan.room.slice(0, 26))],
    [ru ? "Схема" : "Scheme", `${plan.code} · ${plan.mode === "multi" ? (ru ? `1 блок, зон: ${plan.zones}` : `one unit, ${plan.zones} zones`) : (ru ? "1 блок, 1 зона" : "one unit, one zone")}`],
    [ru ? "Стёкла" : "Glass", ru ? `${count} шт.` : `${count} piece${count === 1 ? "" : "s"}`],
    [ru ? "Площадь плёнки" : "Film area", `${oneDecimal(plan.sqft)} sq ft`],
    [ru ? "Блок питания" : "Power unit", unit],
    [ru ? "Управление" : "Control", !plan.wallSwitch ? localized(SMART_REMOTE_ONLY, options.language ?? "en") : wifi ? (ru ? "Wi-Fi, приложение, голос" : "Wi-Fi switch, app, voice") : (ru ? "Настенный выключатель + пульт" : "Wired wall switch + remote")],
    [ru ? "Дата" : "Date", escapeXml(options.date ?? "")],
  ];
  rows.forEach(([label, value], index) => {
    const y = 490 + index * 25.5;
    if (index) out.push(`<line x1="672" y1="${y - 16}" x2="958" y2="${y - 16}" stroke="${C.mint}"/>`);
    text(674, y, label, "ts");
    text(764, y, value, "tb");
  });
  out.push("</svg>");
  return out.join("");
}
