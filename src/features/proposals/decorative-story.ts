/**
 * КП по декоративной (матовой, приватной) плёнке в порядке смарт-КП
 * (Owner, 2026-12-17: «по этой логике по всем услугам и внедри в срм»).
 * Схема и страница общие — `film-story.ts` и `FilmProposalStory`.
 *
 * Фото только фотореалистичные. Матовое стекло на снимках ванной и кабинета —
 * кадры смарт-КП в выключенном виде: матовая плёнка выглядит так же, только
 * не переключается. Цен, процентов и сроков гарантии здесь нет.
 */

import { FILM_CLOSE_TEXT, FILM_SERVICES_TEXT, L, type FilmBenefit, type FilmPain, type FilmStory } from "./film-story";

const SERVICES = "/proposal/services";
const SMART = "/proposal/smart";

export const DECORATIVE_PAINS: FilmPain[] = [
  {
    key: "meeting",
    title: L("Everyone sees into the room", "Всё видно из коридора"),
    problem: L(
      "A glass meeting room or office is on display. People walk by and look at the screen, the papers and the faces.",
      "Стеклянная переговорная или кабинет как витрина. Мимо ходят и видят экран, бумаги и лица.",
    ),
    solution: L(
      "A frosted band at eye level hides what happens inside. Daylight still comes through, the room still feels open.",
      "Матовая полоса на уровне глаз закрывает то, что внутри. Дневной свет проходит, комната остаётся открытой.",
    ),
    problemPhoto: `${SERVICES}/decorative-before.jpg`,
    solutionPhoto: `${SERVICES}/decorative-after.jpg`,
  },
  {
    key: "bath",
    title: L("The bathroom window faces the neighbors", "Окно ванной смотрит на соседей"),
    problem: L(
      "A clear window in the bathroom or bedroom means blinds closed all day, and the room loses its light.",
      "Прозрачное окно в ванной или спальне — значит шторы закрыты весь день, и в комнате темно.",
    ),
    solution: L(
      "Frosted film hides the view, not the light. No blinds to keep closed, and the room stays bright.",
      "Матовая плёнка закрывает вид, а не свет. Шторы держать закрытыми не нужно, в комнате светло.",
    ),
    problemPhoto: `${SMART}/bath-on.jpg`,
    solutionPhoto: `${SMART}/bath-off.jpg`,
  },
  {
    key: "office",
    title: L("A private office in plain view", "Кабинет на виду у всех"),
    problem: L(
      "Glass walls look great, but a manager's office needs quiet talks and closed doors that really feel closed.",
      "Стеклянные стены выглядят отлично, но кабинету руководителя нужны разговоры без свидетелей.",
    ),
    solution: L(
      "Full frost or a wide band: the wall stays glass, but nobody sees in.",
      "Матовое стекло целиком или широкая полоса: стена остаётся стеклянной, но внутрь не видно.",
    ),
    problemPhoto: `${SMART}/office-on.jpg`,
    solutionPhoto: `${SMART}/office-off.jpg`,
  },
];

export const DECORATIVE_BENEFITS: FilmBenefit[] = [
  {
    key: "light",
    title: L("Privacy without darkness", "Приватность без темноты"),
    text: L(
      "Frosted film lets daylight in. You close the view, not the light, so the room does not need lamps in the daytime.",
      "Матовая плёнка пропускает дневной свет. Закрываете вид, а не свет, и днём не нужно включать лампы.",
    ),
    photo: `${SMART}/bath-off.jpg`,
  },
  {
    key: "mirror",
    title: L("Mirror film works in daylight", "Зеркальная плёнка работает днём"),
    text: L(
      "Reflective film looks like a mirror from outside on a sunny day, while you see out. At night, with lights on inside, it works the other way, so curtains are still needed then.",
      "Зеркальная плёнка снаружи в солнечный день выглядит как зеркало, а вы видите улицу. Вечером, когда внутри горит свет, всё наоборот, поэтому шторы тогда всё равно нужны.",
    ),
    photo: "/brand/directions/privacy.jpg",
  },
  {
    key: "band",
    title: L("You choose how much to hide", "Сколько закрыть, решаете вы"),
    text: L(
      "A band at seated eye level, at standing eye level, or the whole glass. We agree the height at the measurement.",
      "Полоса на уровне глаз сидя, стоя или стекло целиком. Высоту согласуем на замере.",
    ),
    photo: `${SMART}/office-off.jpg`,
  },
  {
    key: "logo",
    big: L("Logo", "Логотип"),
    title: L("Your brand on the glass", "Ваш бренд на стекле"),
    text: L(
      "Logos, patterns and lettering are cut from film to your design, so the glass works as a sign too.",
      "Логотип, узор или надпись вырезаем из плёнки по вашему макету, и стекло работает как вывеска.",
    ),
  },
  {
    key: "removable",
    big: L("Removable", "Снимается"),
    title: L("Easy to change later", "Легко поменять потом"),
    text: L(
      "When you move or change the design, the film comes off without harming the glass.",
      "Если переезжаете или меняете дизайн, плёнку снимают без вреда стеклу.",
    ),
  },
  {
    key: "day",
    big: L("1 day", "1 день"),
    title: L("No construction", "Без стройки"),
    text: L(
      "Usually one day of work. No new glass, no walls, no dust. We trim the edges and wash the glass.",
      "Обычно один день работы. Без замены стекла, без стен и пыли. Подрезаем края и моем стекло.",
    ),
  },
];

export const DECORATIVE_STORY: FilmStory = {
  direction: "decorative",
  demo: { before: `${SERVICES}/decorative-before.jpg`, after: `${SERVICES}/decorative-after.jpg` },
  demoText: {
    title: { lead: L("Glass with", "Стекло"), accent: L("character.", "с характером.") },
    beforeLabel: L("Plain glass", "Обычное стекло"),
    afterLabel: L("With film", "С плёнкой"),
    hint: L("Drag the line and compare the same room", "Двигайте линию и сравните ту же комнату"),
    slider: L("Compare without and with film", "Сравнить без плёнки и с плёнкой"),
    toggle: L("Show with film", "Показать с плёнкой"),
    toggleBack: L("Show without film", "Показать без плёнки"),
    scroll: L("Scroll", "Листайте"),
    promise: L("Privacy where you need it. Light everywhere.", "Приватность там, где нужна. Свет везде."),
  },
  pains: DECORATIVE_PAINS,
  painText: {
    kicker: L("What bothers you today", "Что мешает сейчас"),
    title: L("Glass is beautiful until everyone looks in", "Стекло красиво, пока в него не смотрят все"),
    lead: L(
      "Tap «How we solve it» to see the same glass with decorative film.",
      "Нажмите «Как решаем», и увидите то же стекло с декоративной плёнкой.",
    ),
    problemTag: L("Problem", "Проблема"),
    solvedTag: L("With film", "С плёнкой"),
    solve: L("How we solve it", "Как решаем"),
    back: L("Show the problem", "Показать проблему"),
    quote: L(
      "The film goes on your existing glass. No new walls or doors, usually one day of work.",
      "Плёнка клеится на ваше стекло. Без новых стен и дверей, обычно за один день.",
    ),
  },
  benefits: DECORATIVE_BENEFITS,
  benefitText: {
    kicker: L("What clients rarely know", "О чём обычно не знают"),
    title: L("Film does more than frost", "Плёнка делает больше, чем просто матовое стекло"),
  },
  servicesText: FILM_SERVICES_TEXT,
  closeText: FILM_CLOSE_TEXT,
};
