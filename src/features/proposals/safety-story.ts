/**
 * КП по защитной (противоударной) плёнке в порядке смарт-КП
 * (Owner, 2026-12-17: «по этой логике по всем услугам и внедри в срм»).
 * Схема и страница общие — `film-story.ts` и `FilmProposalStory`.
 *
 * Фото только фотореалистичные: витрина в обычный день и после удара, когда
 * плёнка держит разбитое стекло; крупный план — кадры из тех же снимков.
 * Защитная плёнка прозрачная, поэтому «с плёнкой» показано, что будет после
 * удара. Цен, процентов, классов защиты и сроков гарантии здесь нет.
 */

import { FILM_CLOSE_TEXT, FILM_SERVICES_TEXT, L, type FilmBenefit, type FilmPain, type FilmStory } from "./film-story";

const SERVICES = "/proposal/services";
const SAFETY = "/proposal/safety";

export const SAFETY_PAINS: FilmPain[] = [
  {
    key: "break-in",
    title: L("Glass is the easy way in", "Стекло — самый простой вход"),
    problem: L(
      "A smash and grab takes seconds: one hit and the glass falls out, the shop or home is open.",
      "Взлом через стекло занимает секунды: один удар — стекло высыпается, магазин или дом открыт.",
    ),
    solution: L(
      "Security film holds the broken glass in place. Getting through takes much longer, and every second counts.",
      "Защитная плёнка удерживает разбитое стекло на месте. Пробиться выходит намного дольше, а тут важна каждая секунда.",
    ),
    problemPhoto: `${SERVICES}/safety-before.jpg`,
    solutionPhoto: `${SERVICES}/safety-after.jpg`,
  },
  {
    key: "shards",
    title: L("Broken glass hurts people", "Осколки ранят людей"),
    problem: L(
      "A ball, a stone, a fall or an earthquake: the glass breaks and sharp pieces fly into the room, onto kids, pets and staff.",
      "Мяч, камень, падение или землетрясение: стекло бьётся, и острые куски летят в комнату — на детей, животных, сотрудников.",
    ),
    solution: L(
      "With film, the cracked glass stays on the film and in the frame instead of falling on the floor.",
      "С плёнкой треснувшее стекло остаётся на плёнке и в раме, а не падает на пол.",
    ),
    problemPhoto: `${SAFETY}/glass-before.jpg`,
    solutionPhoto: `${SAFETY}/glass-after.jpg`,
  },
];

export const SAFETY_BENEFITS: FilmBenefit[] = [
  {
    key: "clear",
    title: L("Nobody sees it", "Её не видно"),
    text: L(
      "Clear security film looks like plain glass. The view and the light stay as they are.",
      "Прозрачная защитная плёнка выглядит как обычное стекло. Вид и свет остаются прежними.",
    ),
    photo: "/proposal/smart/sun-ok.jpg",
  },
  {
    key: "held",
    title: L("It holds after the hit", "Держит и после удара"),
    text: L(
      "The glass can still crack, but it stays in one sheet on the film. You replace the glass later, without shards on the floor and an open hole in the meantime.",
      "Стекло всё равно может треснуть, но остаётся одним листом на плёнке. Стекло меняете потом, без осколков на полу и без дыры до замены.",
    ),
    photo: `${SAFETY}/glass-after.jpg`,
  },
  {
    key: "anchor",
    big: L("Frame", "Рама"),
    title: L("Film plus frame attachment", "Плёнка плюс крепление к раме"),
    text: L(
      "Film alone keeps the shards together. Attached to the frame, it also keeps the whole sheet from being pushed out. Your package says which one is included.",
      "Плёнка сама по себе держит осколки вместе. С креплением к раме она ещё и не даёт выдавить лист целиком. Что входит в ваш пакет, указано в строках КП.",
    ),
  },
  {
    key: "honest",
    big: L("Slower", "Дольше"),
    title: L("It slows a break-in, it is not bulletproof", "Задерживает взлом, но это не бронестекло"),
    text: L(
      "Security film buys time: a thief needs many hits instead of one. It does not make glass bulletproof, and we never say it does.",
      "Защитная плёнка даёт время: вору нужен не один удар, а много. Бронестеклом она стекло не делает, и мы так не говорим.",
    ),
  },
  {
    key: "day",
    big: L("1 day", "1 день"),
    title: L("No new glass", "Без замены стекла"),
    text: L(
      "Usually one day of work. The film goes on your existing glass, edge to edge.",
      "Обычно один день работы. Плёнка клеится на ваше стекло от края до края.",
    ),
  },
];

export const SAFETY_STORY: FilmStory = {
  direction: "safety",
  demo: { before: `${SERVICES}/safety-before.jpg`, after: `${SERVICES}/safety-after.jpg` },
  demoText: {
    title: { lead: L("Glass that", "Стекло, которое"), accent: L("holds.", "держит удар.") },
    beforeLabel: L("Normal day", "Обычный день"),
    afterLabel: L("After a hit, with film", "После удара, с плёнкой"),
    hint: L("Drag the line and see the same glass after a hit", "Двигайте линию и посмотрите то же стекло после удара"),
    slider: L("Compare a normal day and after a hit", "Сравнить обычный день и после удара"),
    toggle: L("Show after a hit", "Показать после удара"),
    toggleBack: L("Show a normal day", "Показать обычный день"),
    scroll: L("Scroll", "Листайте"),
    promise: L("Clear glass on a normal day. Still in the frame after a hit.", "В обычный день — прозрачное стекло. После удара — всё ещё в раме."),
  },
  pains: SAFETY_PAINS,
  painText: {
    kicker: L("What worries you today", "Что тревожит сейчас"),
    title: L("Glass is the weakest part of a door or a wall", "Стекло — самое слабое место двери и стены"),
    lead: L(
      "Tap «How we solve it» to see the same glass with security film after a hit.",
      "Нажмите «Как решаем», и увидите то же стекло с защитной плёнкой после удара.",
    ),
    problemTag: L("Today", "Сейчас"),
    solvedTag: L("With film, after a hit", "С плёнкой, после удара"),
    solve: L("How we solve it", "Как решаем"),
    back: L("Show today", "Показать как сейчас"),
    quote: L(
      "The film goes on your existing glass. No bars, no new windows, usually one day of work.",
      "Плёнка клеится на ваше стекло. Без решёток и замены окон, обычно за один день.",
    ),
  },
  benefits: SAFETY_BENEFITS,
  benefitText: {
    kicker: L("What clients rarely know", "О чём обычно не знают"),
    title: L("What security film really does", "Что на самом деле делает защитная плёнка"),
  },
  servicesText: FILM_SERVICES_TEXT,
  closeText: FILM_CLOSE_TEXT,
};
