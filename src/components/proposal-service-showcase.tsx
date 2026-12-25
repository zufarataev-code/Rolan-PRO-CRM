"use client";

import { useState, type ReactNode } from "react";

import {
  DIRECTION_SHOWCASES,
  SMART_BENEFITS,
  SMART_HOW_IT_WORKS,
  hasWallSwitch,
  localized,
  proposalDirections,
  smartDrawingSvg,
  smartPassportLinks,
  smartRoomPlans,
  smartSchemesFor,
  type ProposalDirection,
  type ProposalLanguage,
} from "@/features/proposals/service-showcase";
import { SmartGeneralScheme } from "@/components/smart-general-scheme";
import { smartSpecsFor, type SmartOverview } from "@/features/proposals/smart-overview";
import { HolidayGreetingChip, HolidayLogoAccent } from "@/components/holiday-decor";
import type { HolidayDecor } from "@/features/holidays/holiday-calendar";

type Props = {
  items: any[];
  language: ProposalLanguage;
  projectName?: string | null;
  preparedOn?: string | null;
  /** Размеры скрыты: вместо чертежа — общая схема на примере одного офиса (Owner, 2026-12-21). */
  overview?: SmartOverview | null;
};

type ShowcaseProps = Props & {
  /** Выбранное направление: общее у шапки и блока ниже (вкладки в шапке). */
  active?: ProposalDirection | null;
};

/** Что шапка КП показывает о самом предложении. */
export type ProposalCoverMeta = {
  code: string;
  validThrough: string;
  clientName: string;
  address: string;
  summary: ReactNode;
  actions: ReactNode;
};

type CoverProps = {
  items: any[];
  language: ProposalLanguage;
  active: ProposalDirection | null;
  onActive: (direction: ProposalDirection) => void;
  meta: ProposalCoverMeta;
  /** Праздничное оформление (Owner, 2026-12-08): иконка на логотипе и поздравление. */
  holiday?: HolidayDecor | null;
};

/** Общий снимок без направления: только фото настоящего объекта. */
const NEUTRAL_COVER_PHOTO = "/proposal/services/solar-after.jpg";

/** Текущее направление: выбранное, если оно есть в КП, иначе главное. */
export function currentProposalDirection(items: any[], active?: ProposalDirection | null) {
  const directions = proposalDirections(items);
  if (!directions.length) return null;
  return active && directions.includes(active) ? active : directions[0];
}

/**
 * Шапка КП (Owner, 2026-12-13: «шапку замени»). Как в демо от 10 декабря:
 * фото направления на всю ширину с переключателем «до / после», настоящий
 * логотип в своей светлой ячейке, заголовок направления, кому и куда, сумма.
 * Вкладки направлений — здесь же, если их несколько.
 */
export function ProposalCover({ items, language, active, onActive, meta, holiday = null }: CoverProps) {
  const directions = proposalDirections(items);
  const current = currentProposalDirection(items, active);
  const [showAfter, setShowAfter] = useState(true);
  const ru = language === "ru";
  const t = (text: { en: string; ru: string }) => localized(text, language);
  const showcase = current ? DIRECTION_SHOWCASES[current] : null;
  const photo = showcase ? (showAfter ? showcase.photos.after : showcase.photos.before) : NEUTRAL_COVER_PHOTO;

  return (
    <header className="pss-cover" data-direction={current ?? "none"}>
      <img className="pss-cover-photo" src={photo} alt="" loading="eager" />
      <div className="pss-cover-shade" aria-hidden="true" />

      <div className="pss-cover-top">
        <span className="holiday-logo-wrap">
          <span className="pss-logo-cell">
            <img src="/brand/rolan-pro-logo-dark.svg" alt="RolanPRO" />
          </span>
          {holiday ? <HolidayLogoAccent holiday={holiday} /> : null}
        </span>
        <div className="pss-cover-code">
          <strong>{meta.code}</strong>
          {meta.validThrough ? <span>{ru ? "Действительно до" : "Valid through"} {meta.validThrough}</span> : null}
        </div>
      </div>

      {directions.length > 1 ? (
        <div className="pss-tabs pss-cover-tabs" role="tablist" aria-label={ru ? "Направления" : "Services"}>
          {directions.map((direction) => (
            <button
              key={direction}
              type="button"
              role="tab"
              aria-selected={direction === current}
              className={direction === current ? "is-active" : undefined}
              onClick={() => {
                onActive(direction);
                setShowAfter(true);
              }}
            >
              {t(DIRECTION_SHOWCASES[direction].tab)}
            </button>
          ))}
        </div>
      ) : null}

      <div className="pss-cover-body">
        <div className="pss-cover-copy">
          {holiday ? <HolidayGreetingChip holiday={holiday} language={language} /> : null}
          <div className="pss-cover-kicker">
            {ru ? "Предложение подготовлено для" : "Proposal prepared for"} {meta.clientName}
          </div>
          {showcase ? (
            <h1>
              {t(showcase.title.lead)} <em>{t(showcase.title.accent)}</em>
            </h1>
          ) : (
            <h1>
              {ru ? "Плёнка для вашего стекла." : "Window film for"} <em>{ru ? "Под ваш объект." : "your glass."}</em>
            </h1>
          )}
          <p className="pss-cover-address">{meta.address}</p>
          <p className="pss-cover-sub">
            {showcase
              ? t(showcase.subtitle)
              : ru
                ? "Индивидуальное решение по замеру: материалы, объём работ и стоимость в одном документе."
                : "A measured, project-specific solution: materials, scope and investment in one document."}
          </p>
          {showcase ? (
            <div className="pss-toggle pss-cover-toggle" role="group" aria-label={ru ? "До и после" : "Before and after"}>
              <button type="button" aria-pressed={!showAfter} className={!showAfter ? "is-active" : undefined} onClick={() => setShowAfter(false)}>
                {t(showcase.beforeLabel)}
              </button>
              <button type="button" aria-pressed={showAfter} className={showAfter ? "is-active" : undefined} onClick={() => setShowAfter(true)}>
                {t(showcase.afterLabel)}
              </button>
            </div>
          ) : null}
          <div className="pss-cover-actions">{meta.actions}</div>
        </div>
        <div className="pss-cover-summary">{meta.summary}</div>
      </div>

      {current ? (
        <div className="pss-facts pss-cover-facts">
          {smartAwareFacts(current, items, language).map((fact) => (
            <div key={fact.value}>
              <strong>{fact.value}</strong>
              <span>{fact.label}</span>
            </div>
          ))}
        </div>
      ) : null}
    </header>
  );
}

/**
 * Блок направления под шапкой КП: у смарт-плёнки — презентация продукта,
 * техническая часть, чертёж и схема подключения. Обложка направления
 * теперь в шапке (`ProposalCover`), здесь она не повторяется.
 */
export function ProposalServiceShowcase({ items, language, projectName, preparedOn, active, overview }: ShowcaseProps) {
  const current = currentProposalDirection(items, active);
  if (current !== "smart") return null;
  const ru = language === "ru";

  return (
    <section className="pss" id="proposal-services" data-direction={current} aria-label={ru ? "Решение по направлению" : "Recommended solution"}>
      <SmartPresentation items={items} language={language} projectName={projectName} preparedOn={preparedOn} overview={overview} />
    </section>
  );
}

/** У смарт-проекта второй факт — сколько зон управления по замеру. */
function smartAwareFacts(direction: ProposalDirection, items: any[], language: ProposalLanguage) {
  const facts = DIRECTION_SHOWCASES[direction].facts.map((fact) => ({
    value: localized(fact.value, language),
    label: localized(fact.label, language),
  }));
  if (direction !== "smart") return facts;
  const zones = smartRoomPlans(items).reduce((sum, plan) => sum + plan.zones, 0);
  if (zones > 0) {
    facts[1] = {
      value: String(zones),
      label: language === "ru" ? (zones === 1 ? "зона управления" : "зон управления") : zones === 1 ? "control zone" : "control zones",
    };
  }
  return facts;
}

function SmartPresentation({ items, language, projectName, preparedOn, overview }: Props) {
  const ru = language === "ru";
  const t = (text: { en: string; ru: string }) => localized(text, language);

  return (
    <div className="pss-smart">
      <div className="pss-block">
        <div className="proposal-section-label">{ru ? "Как это работает" : "How it works"}</div>
        <div className="pss-how">
          {SMART_HOW_IT_WORKS.map((state) => (
            <figure key={state.photo}>
              <img src={state.photo} alt={t(state.alt)} loading="lazy" />
              <figcaption>
                <strong>{t(state.title)}</strong>
                <span>{t(state.text)}</span>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>

      <div className="pss-block">
        <div className="proposal-section-label">{ru ? "Почему смарт-плёнка" : "Why smart film"}</div>
        <div className="pss-benefits">
          {SMART_BENEFITS.map((benefit) => (
            <div key={benefit.title.en}>
              <strong>{t(benefit.title)}</strong>
              <span>{t(benefit.text)}</span>
            </div>
          ))}
        </div>
      </div>

      <SmartTechnicalPart items={items} language={language} projectName={projectName} preparedOn={preparedOn} overview={overview} />
    </div>
  );
}

/**
 * Техническая часть смарт-КП: данные плёнки, паспорт, чертёж по замеру и
 * схема подключения. В новом КП (Owner, 2026-12-16) открывается кнопкой
 * «Ознакомиться с технической частью».
 */
export function SmartTechnicalPart({ items, language, projectName, preparedOn, overview }: Props) {
  const ru = language === "ru";
  const t = (text: { en: string; ru: string }) => localized(text, language);
  const wallSwitch = overview ? overview.wallSwitch : hasWallSwitch(items);
  const specs = smartSpecsFor(wallSwitch);
  const passports = smartPassportLinks(items);
  const plans = smartRoomPlans(items);
  const usedSchemes = new Set(plans.map((plan) => plan.code));
  const colorName: Record<string, { en: string; ru: string }> = {
    white: { en: "White", ru: "Белая" },
    gray: { en: "Gray", ru: "Серая" },
    black: { en: "Black", ru: "Чёрная" },
    "hd-black": { en: "HD Black", ru: "HD чёрная" },
  };

  return (
    <>
      <div className="pss-block pss-tech">
        <div>
          <div className="proposal-section-label">{ru ? "Технические данные" : "Technical data"}</div>
          <dl className="pss-specs">
            {specs.map((spec) => (
              <div key={spec.label.en}>
                <dt>{t(spec.label)}</dt>
                <dd>{t(spec.value)}</dd>
              </div>
            ))}
          </dl>
        </div>
        <aside className="pss-passport">
          <span>{ru ? "Паспорт продукта" : "Product passport"}</span>
          <strong>{ru ? `Смарт-плёнка, ${t(colorName[passports.color]).toLowerCase()}` : `Smart film, ${t(colorName[passports.color])}`}</strong>
          <p>{ru ? "Описание, технология, гарантия и характеристики. Можно скачать PDF." : "Description, technology, warranty and specs. PDF to download."}</p>
          <a href={passports.main} target="_blank" rel="noreferrer" className="pss-passport-main">
            {ru ? "Открыть паспорт" : "Open passport"}
          </a>
          <div className="pss-passport-others">
            {passports.others.map((other) => (
              <a key={other.color} href={other.href} target="_blank" rel="noreferrer">
                {t(colorName[other.color])}
              </a>
            ))}
            <a href={passports.overview} target="_blank" rel="noreferrer">{ru ? "Сравнить все" : "Compare all"}</a>
          </div>
        </aside>
      </div>

      {overview ? (
        <div className="pss-block">
          <SmartGeneralScheme overview={overview} language={language} />
        </div>
      ) : null}

      {plans.length ? (
        <div className="pss-block">
          <div className="proposal-section-label">{ru ? "Чертёж и подключение" : "Drawing and wiring"}</div>
          <p className="pss-note">
            {ru
              ? "Стандартный чертёж по вашему замеру: стёкла с размерами, схема подключения и блок питания. По нему работает монтажная бригада."
              : "Standard drawing from your measurements: glass sizes, the wiring scheme and the power unit. The install crew works from it."}
          </p>
          {plans.map((plan, index) => (
            <figure key={plan.room} className="pss-drawing">
              <div
                className="pss-drawing-svg"
                // SVG собран из чисел замера; все строки экранированы в smartDrawingSvg.
                dangerouslySetInnerHTML={{
                  __html: smartDrawingSvg(plan, {
                    project: projectName ?? undefined,
                    date: preparedOn ?? undefined,
                    language,
                    sheet: `${index + 1}/${plans.length}`,
                  }),
                }}
              />
            </figure>
          ))}
          <div className="pss-schemes" aria-label={ru ? "Схемы подключения" : "Wiring schemes"}>
            {smartSchemesFor(wallSwitch).map((scheme) => (
              <div key={scheme.code} className={usedSchemes.has(scheme.code) ? "is-used" : undefined}>
                <strong>{scheme.code}</strong>
                <span>{t(scheme.unit)}</span>
                <span>{t(scheme.switchName)}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}

/** Шаги работы для блока «Что происходит после согласования». */
export function proposalDirectionSteps(items: any[], language: ProposalLanguage) {
  const main = proposalDirections(items)[0];
  if (!main) return null;
  return DIRECTION_SHOWCASES[main].steps.map((step) => ({
    title: localized(step.title, language),
    text: localized(step.text, language),
  }));
}
