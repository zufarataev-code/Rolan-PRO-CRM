"use client";

import { useState } from "react";

import {
  DIRECTION_SHOWCASES,
  SMART_BENEFITS,
  SMART_HOW_IT_WORKS,
  SMART_SCHEMES,
  confirmedSmartSpecs,
  localized,
  proposalDirections,
  smartDrawingSvg,
  smartPassportLinks,
  smartRoomPlans,
  type ProposalDirection,
  type ProposalLanguage,
} from "@/features/proposals/service-showcase";

type Props = {
  items: any[];
  language: ProposalLanguage;
  projectName?: string | null;
  preparedOn?: string | null;
};

/**
 * Первый экран КП клиента по направлениям (образец — демо от 10 декабря).
 * Одно направление — одна обложка; несколько — вкладки, главное первым.
 */
export function ProposalServiceShowcase({ items, language, projectName, preparedOn }: Props) {
  const directions = proposalDirections(items);
  const [active, setActive] = useState<ProposalDirection | null>(directions[0] ?? null);
  const [showAfter, setShowAfter] = useState(true);
  if (!directions.length) return null;

  const current = active && directions.includes(active) ? active : directions[0];
  const showcase = DIRECTION_SHOWCASES[current];
  const ru = language === "ru";
  const t = (text: { en: string; ru: string }) => localized(text, language);

  return (
    <section className="pss" id="proposal-services" data-direction={current} aria-label={ru ? "Решение по направлению" : "Recommended solution"}>
      {directions.length > 1 ? (
        <div className="pss-tabs" role="tablist" aria-label={ru ? "Направления" : "Services"}>
          {directions.map((direction) => (
            <button
              key={direction}
              type="button"
              role="tab"
              aria-selected={direction === current}
              className={direction === current ? "is-active" : undefined}
              onClick={() => {
                setActive(direction);
                setShowAfter(true);
              }}
            >
              {t(DIRECTION_SHOWCASES[direction].tab)}
            </button>
          ))}
        </div>
      ) : null}

      <div className="pss-hero">
        <figure className="pss-photo">
          <img
            src={showAfter ? showcase.photos.after : showcase.photos.before}
            alt={`${t(showcase.tab)}: ${t(showAfter ? showcase.afterLabel : showcase.beforeLabel)}`}
            loading="eager"
          />
          <div className="pss-toggle" role="group" aria-label={ru ? "До и после" : "Before and after"}>
            <button type="button" aria-pressed={!showAfter} className={!showAfter ? "is-active" : undefined} onClick={() => setShowAfter(false)}>
              {t(showcase.beforeLabel)}
            </button>
            <button type="button" aria-pressed={showAfter} className={showAfter ? "is-active" : undefined} onClick={() => setShowAfter(true)}>
              {t(showcase.afterLabel)}
            </button>
          </div>
        </figure>

        <div className="pss-copy">
          <div className="proposal-section-label">01 / {ru ? "Рекомендуемое решение" : "Recommended solution"}</div>
          <h2>
            {t(showcase.title.lead)} <em>{t(showcase.title.accent)}</em>
          </h2>
          <p>{t(showcase.subtitle)}</p>
          <div className="pss-facts">
            {smartAwareFacts(current, items, language).map((fact) => (
              <div key={fact.value}>
                <strong>{fact.value}</strong>
                <span>{fact.label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {current === "smart" ? (
        <SmartPresentation items={items} language={language} projectName={projectName} preparedOn={preparedOn} />
      ) : null}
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

function SmartPresentation({ items, language, projectName, preparedOn }: Props) {
  const ru = language === "ru";
  const t = (text: { en: string; ru: string }) => localized(text, language);
  const specs = confirmedSmartSpecs();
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
            {SMART_SCHEMES.map((scheme) => (
              <div key={scheme.code} className={usedSchemes.has(scheme.code) ? "is-used" : undefined}>
                <strong>{scheme.code}</strong>
                <span>{t(scheme.unit)}</span>
                <span>{t(scheme.switchName)}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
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
