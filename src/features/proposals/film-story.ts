/**
 * Общая схема продающего КП для направлений «солнцезащитная», «декоративная»
 * и «защитная» плёнка — тот же порядок, что у смарт-КП (Owner, 2026-12-17:
 * «по этой логике по всем услугам и внедри в срм»):
 * 1 — визуал: то же стекло без плёнки и с плёнкой, ползунок «до / после»;
 * 2 — боль и как её решаем; 3 — о чём клиент не знает;
 * 4 — услуги с ценой и техническая часть; 5 — итог: одобрить → подписать → оплатить.
 *
 * Каждое направление даёт свои тексты и фото (`solar-story.ts`,
 * `decorative-story.ts`, `safety-story.ts`), страница одна —
 * `FilmProposalStory`. Фото — только фотореалистичные (правило владельца
 * от 10 декабря). Цен, процентов и сроков гарантии в текстах нет: цены —
 * в строках КП, характеристики — у выбранной плёнки, срок гарантии — в договоре.
 */

import type { ProposalDirection, ProposalLanguage } from "./service-showcase";

export type Localized = { en: string; ru: string };
export const L = (en: string, ru: string): Localized => ({ en, ru });

export type FilmPain = {
  key: string;
  title: Localized;
  problem: Localized;
  solution: Localized;
  /** Как сейчас: стекло без плёнки. */
  problemPhoto: string;
  /** То же стекло с плёнкой. */
  solutionPhoto: string;
};

export type FilmBenefit = {
  key: string;
  title: Localized;
  text: Localized;
  /** Фото; у карточки без фото — крупное слово. */
  photo?: string;
  big?: Localized;
};

export type FilmDemoText = {
  title: { lead: Localized; accent: Localized };
  beforeLabel: Localized;
  afterLabel: Localized;
  hint: Localized;
  slider: Localized;
  toggle: Localized;
  toggleBack: Localized;
  scroll: Localized;
  promise: Localized;
};

export type FilmPainText = {
  kicker: Localized;
  title: Localized;
  lead: Localized;
  problemTag: Localized;
  solvedTag: Localized;
  solve: Localized;
  back: Localized;
  quote: Localized;
};

export const FILM_SERVICES_TEXT = {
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

export const FILM_CLOSE_TEXT = {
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
  // Сроки гарантии по плёнкам владелец ещё не подтвердил.
  warranty: L(
    "Warranty depends on the film you choose; its term is written in your agreement.",
    "Гарантия зависит от выбранной плёнки; её срок указан в договоре.",
  ),
};

export type FilmStory = {
  direction: Exclude<ProposalDirection, "smart">;
  demo: { before: string; after: string };
  demoText: FilmDemoText;
  pains: FilmPain[];
  painText: FilmPainText;
  benefits: FilmBenefit[];
  benefitText: { kicker: Localized; title: Localized };
  servicesText: typeof FILM_SERVICES_TEXT;
  closeText: typeof FILM_CLOSE_TEXT;
};

export function storyText(text: Localized, language: ProposalLanguage) {
  return language === "ru" ? text.ru : text.en;
}

/** Все фото КП направления — для проверки, что файлы на месте. */
export function filmStoryPhotos(story: FilmStory): string[] {
  return [
    story.demo.before,
    story.demo.after,
    ...story.pains.flatMap((pain) => [pain.problemPhoto, pain.solutionPhoto]),
    ...story.benefits.flatMap((benefit) => (benefit.photo ? [benefit.photo] : [])),
  ];
}

/** Все тексты КП направления — для проверки языков и обещаний. */
export function filmStoryTexts(story: FilmStory): unknown[] {
  return [story.demoText, story.painText, story.benefitText, story.servicesText, story.closeText, ...story.pains, ...story.benefits];
}
