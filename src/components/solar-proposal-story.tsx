"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import type { SmartStoryLine } from "@/components/smart-proposal-story";
import { DIRECTION_SHOWCASES, RP_LOGO_SRC, type ProposalLanguage } from "@/features/proposals/service-showcase";
import { paginatePriceLines } from "@/features/proposals/smart-story";
import {
  SOLAR_BENEFIT_TEXT,
  SOLAR_CLOSE_TEXT,
  SOLAR_DEMO,
  SOLAR_DEMO_TEXT,
  SOLAR_HIDDEN_BENEFITS,
  SOLAR_PAINS,
  SOLAR_PAIN_TEXT,
  SOLAR_SERVICES_TEXT,
  solarText,
} from "@/features/proposals/solar-story";

/**
 * КП по солнцезащитной плёнке в продающем порядке (Owner, 2026-12-17: «Первая
 * страница у нас это визуал показывает, интерактив. А потом у нас боль, и на
 * третьей странице у нас то, что она не знает»):
 * 1 — визуал: та же комната без плёнки и с плёнкой, ползунок «до / после»;
 * 2 — боль и как её решаем; 3 — о чём клиент не знает;
 * 4 — услуги с ценой у каждой и техническая часть; 5 — итог.
 *
 * Использует разметку и стили смарт-КП (`sps-*`, `spd-*`), сам смарт-КП не
 * меняется. Расчёты и сохранение выбора — в `ClientProposalView`.
 */

export type SolarStoryProps = {
  language: ProposalLanguage;
  items: any[];
  lines: SmartStoryLine[];
  clientName: string;
  address: string;
  code: string;
  preparedOn: string;
  validThrough: string;
  facts: string[];
  total: string;
  locked: boolean;
  saving: boolean;
  onToggle: (id: string, selected: boolean) => void;
  onPick: (id: string) => void;
  /** Форма согласования (имя, подпись, согласие) — та же, что у остальных КП. */
  approval: ReactNode;
  /** Чертежи окон по замеру для строки КП (id строки → чертежи). */
  drawings?: Record<string, ReactNode>;
};

type Text = { en: string; ru: string };

const SunIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </svg>
);

function Kicker({ index, children, light = false }: { index: number; children: ReactNode; light?: boolean }) {
  return (
    <div className={`sps-kicker${light ? " is-light" : ""}`}>
      <b>{index}</b>
      <span>{children}</span>
    </div>
  );
}

function SpecChips({ specs }: { specs?: string[] }) {
  if (!specs?.length) return null;
  return (
    <span className="proposal-detail-chips sps-specs" data-item-specs>
      {specs.map((spec) => (
        <span key={spec} className="chip chip-spec">{spec}</span>
      ))}
    </span>
  );
}

/** Страница 1: та же комната без плёнки и с плёнкой, линию можно двигать. */
function SolarDemo({ language }: { language: ProposalLanguage }) {
  const t = (text: Text) => solarText(text, language);
  // 0 — всё «без плёнки», 100 — всё «с плёнкой».
  const [split, setSplit] = useState(50);
  const touched = useRef(false);
  const frame = useRef<HTMLElement>(null);

  // Один показ сам по себе: линия проходит по кадру, чтобы было видно, что её
  // можно двигать. После касания — только рукой.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const timers = [
      window.setTimeout(() => { if (!touched.current) setSplit(82); }, 1200),
      window.setTimeout(() => { if (!touched.current) setSplit(22); }, 2600),
      window.setTimeout(() => { if (!touched.current) setSplit(50); }, 4000),
    ];
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, []);

  function moveTo(clientX: number) {
    const box = frame.current?.getBoundingClientRect();
    if (!box || !box.width) return;
    touched.current = true;
    setSplit(Math.round(Math.min(100, Math.max(0, ((clientX - box.left) / box.width) * 100))));
  }

  const withFilm = split >= 50;

  return (
    <header
      ref={frame}
      className="sps-demo spl-demo"
      aria-label={t(SOLAR_DEMO_TEXT.slider)}
      onPointerDown={(event) => {
        if ((event.target as HTMLElement).closest("button, a, input")) return;
        moveTo(event.clientX);
        (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
      }}
      onPointerMove={(event) => { if (event.buttons) moveTo(event.clientX); }}
    >
      <img className="sps-demo-photo spl-before" src={SOLAR_DEMO.before} alt="" />
      <img
        className="sps-demo-photo spl-after"
        src={SOLAR_DEMO.after}
        alt=""
        style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
      />
      <span className="spl-line" style={{ left: `${split}%` }} aria-hidden="true">
        <i />
      </span>
      <span className="spl-label is-after">{t(SOLAR_DEMO_TEXT.afterLabel)}</span>
      <span className="spl-label is-before">{t(SOLAR_DEMO_TEXT.beforeLabel)}</span>
      <div className="sps-demo-scrim" aria-hidden="true" />
      <span className="sps-logo-cell">
        <img src={RP_LOGO_SRC} alt="RolanPRO" />
      </span>
      <div className="sps-demo-copy">
        <h1>
          {t(SOLAR_DEMO_TEXT.title.lead)} <em>{t(SOLAR_DEMO_TEXT.title.accent)}</em>
        </h1>
        <input
          className="spl-range"
          type="range"
          min={0}
          max={100}
          value={split}
          aria-label={t(SOLAR_DEMO_TEXT.slider)}
          onChange={(event) => {
            touched.current = true;
            setSplit(Number(event.target.value));
          }}
        />
        <button
          type="button"
          className="sps-power spl-toggle"
          aria-pressed={withFilm}
          aria-label={withFilm ? t(SOLAR_DEMO_TEXT.toggleBack) : t(SOLAR_DEMO_TEXT.toggle)}
          onClick={() => {
            touched.current = true;
            setSplit(withFilm ? 0 : 100);
          }}
        >
          <SunIcon />
        </button>
        <p className="sps-demo-hint">{t(SOLAR_DEMO_TEXT.hint)}</p>
        <a className="sps-demo-down" href="#sps-pain">
          <span>{t(SOLAR_DEMO_TEXT.scroll)}</span>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
        </a>
      </div>
    </header>
  );
}

function SolarPain({ language }: { language: ProposalLanguage }) {
  const t = (text: Text) => solarText(text, language);
  const [solved, setSolved] = useState<Record<string, boolean>>({});

  return (
    <section className="sps-section" id="sps-pain">
      <div className="sps-wrap">
        <Kicker index={2}>{t(SOLAR_PAIN_TEXT.kicker)}</Kicker>
        <h2>{t(SOLAR_PAIN_TEXT.title)}</h2>
        <p className="sps-lead">{t(SOLAR_PAIN_TEXT.lead)}</p>
        <div className="sps-pains">
          {SOLAR_PAINS.map((pain) => {
            const isSolved = Boolean(solved[pain.key]);
            return (
              <article key={pain.key} className={`sps-pain${isSolved ? " is-solved" : ""}`}>
                <div className="sps-pain-pic">
                  <img src={pain.problemPhoto} alt="" loading="lazy" />
                  <img className="is-fix" src={pain.solutionPhoto} alt="" loading="lazy" />
                  <span className="sps-tag">{isSolved ? t(SOLAR_PAIN_TEXT.solvedTag) : t(SOLAR_PAIN_TEXT.problemTag)}</span>
                </div>
                <div className="sps-pain-body">
                  <h3>{t(pain.title)}</h3>
                  <p className={isSolved ? "is-fix" : undefined}>{isSolved ? t(pain.solution) : t(pain.problem)}</p>
                  <button
                    type="button"
                    className="sps-btn"
                    aria-pressed={isSolved}
                    onClick={() => setSolved((current) => ({ ...current, [pain.key]: !current[pain.key] }))}
                  >
                    {isSolved ? t(SOLAR_PAIN_TEXT.back) : t(SOLAR_PAIN_TEXT.solve)}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
        <div className="sps-quote">
          <SunIcon />
          <p>{t(SOLAR_PAIN_TEXT.quote)}</p>
        </div>
      </div>
    </section>
  );
}

function SolarBenefits({ language }: { language: ProposalLanguage }) {
  const t = (text: Text) => solarText(text, language);
  return (
    <section className="sps-section sps-benefits">
      <div className="sps-wrap">
        <Kicker index={3}>{t(SOLAR_BENEFIT_TEXT.kicker)}</Kicker>
        <h2>{t(SOLAR_BENEFIT_TEXT.title)}</h2>
        <div className="sps-bgrid">
          {SOLAR_HIDDEN_BENEFITS.map((benefit) => (
            <article key={benefit.key} className={`sps-ben${benefit.photo ? "" : " is-text"}`}>
              {benefit.photo ? <img src={benefit.photo} alt="" loading="lazy" /> : null}
              <div className="sps-ben-body">
                {benefit.big ? <div className="sps-ben-big">{t(benefit.big)}</div> : null}
                <h3>{t(benefit.title)}</h3>
                <p>{t(benefit.text)}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function OptionSwitch({ checked, disabled, label, onChange }: { checked: boolean; disabled: boolean; label: string; onChange: (value: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="sps-switch"
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        onChange(!checked);
      }}
    />
  );
}

function SolarServices({
  language,
  lines,
  facts,
  clientName,
  address,
  locked,
  saving,
  onToggle,
  onPick,
  onOpenTech,
  drawings = {},
}: Pick<SolarStoryProps, "language" | "lines" | "facts" | "clientName" | "address" | "locked" | "saving" | "onToggle" | "onPick" | "drawings"> & { onOpenTech: () => void }) {
  const t = (text: Text) => solarText(text, language);
  const choices = lines.filter((line) => line.kind === "choice");
  const included = lines.filter((line) => line.kind === "film" || line.kind === "included");
  const options = lines.filter((line) => line.kind === "option");
  const disabled = locked || saving;

  return (
    <section className="sps-section" id="project-scope">
      <div className="sps-wrap">
        <Kicker index={4}>{t(SOLAR_SERVICES_TEXT.kicker)}</Kicker>
        <h2>{t(SOLAR_SERVICES_TEXT.title)}</h2>
        <div className="sps-proj">
          <span><b>{clientName}</b></span>
          {address ? <span>{address}</span> : null}
          {facts.length ? <span><b>{facts.join(" · ")}</b></span> : null}
        </div>

        {choices.length ? (
          <>
            <div className="sps-group">{t(SOLAR_SERVICES_TEXT.filmChoice)}</div>
            <div className="sps-lines">
              {choices.map((line) => (
                <button
                  key={line.id}
                  type="button"
                  className={`sps-line spl-choice${line.selected ? " is-added" : ""}`}
                  aria-pressed={line.selected}
                  disabled={disabled}
                  onClick={() => onPick(line.id)}
                >
                  <div>
                    <h3>{line.title}</h3>
                    {line.detail ? <p>{line.detail}</p> : null}
                  {line.scope?.length ? <p className="spl-scope">{line.scope.join(" · ")}</p> : null}
                    <SpecChips specs={line.specs} />
                    {drawings[line.id] ?? null}
                  </div>
                  <div className="sps-price">{line.price}</div>
                </button>
              ))}
            </div>
          </>
        ) : null}

        {included.length ? (
          <>
            <div className="sps-group">{t(SOLAR_SERVICES_TEXT.included)}</div>
            <div className="sps-lines">
              {included.map((line) => (
                <div key={line.id} className={`sps-line${line.selected ? "" : " is-off"}`}>
                  <div>
                    <h3>{line.title}</h3>
                    {line.detail ? <p>{line.detail}</p> : null}
                  {line.scope?.length ? <p className="spl-scope">{line.scope.join(" · ")}</p> : null}
                    <SpecChips specs={line.specs} />
                    {drawings[line.id] ?? null}
                  </div>
                  <div className="sps-price">{line.price}</div>
                </div>
              ))}
            </div>
          </>
        ) : null}

        {options.length ? (
          <>
            <div className="sps-group">{t(SOLAR_SERVICES_TEXT.options)}</div>
            <div className="sps-lines">
              {options.map((line) => (
                <div
                  key={line.id}
                  className={`sps-line is-option${line.selected ? " is-added" : ""}`}
                  onClick={() => { if (!disabled) onToggle(line.id, !line.selected); }}
                >
                  <div>
                    <h3>{line.title}</h3>
                    {line.detail ? <p>{line.detail}</p> : null}
                  {line.scope?.length ? <p className="spl-scope">{line.scope.join(" · ")}</p> : null}
                    <SpecChips specs={line.specs} />
                    {drawings[line.id] ?? null}
                  </div>
                  <div className="sps-price">
                    <span>{line.price}</span>
                    <OptionSwitch checked={line.selected} disabled={disabled} label={line.title} onChange={(value) => onToggle(line.id, value)} />
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : null}

        <div className="sps-techcta">
          <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <rect x="6" y="8" width="36" height="32" rx="3" />
            <path d="M6 16h36M14 24h8M14 30h14M30 24v10M27 31l3 3 3-3" />
          </svg>
          <div>
            <h3>{t(SOLAR_SERVICES_TEXT.techTitle)}</h3>
            <p>{t(SOLAR_SERVICES_TEXT.techText)}</p>
          </div>
          <button type="button" className="sps-btn is-solid" onClick={onOpenTech}>
            {t(SOLAR_SERVICES_TEXT.techButton)}
          </button>
        </div>
      </div>
    </section>
  );
}

/** Техническая часть: стёкла по комнатам (из замера) и характеристики каждой плёнки. */
function SolarTechSheet({ open, onClose, lines, language }: { open: boolean; onClose: () => void; lines: SmartStoryLine[]; language: ProposalLanguage }) {
  const ru = language === "ru";
  const t = (text: Text) => solarText(text, language);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const filmLines = lines.filter((line) => line.kind !== "included" || line.specs?.length);

  return (
    <div className={`sps-sheet${open ? " is-open" : ""}`} role="dialog" aria-modal="true" aria-hidden={!open} aria-label={ru ? "Техническая часть" : "Technical part"}>
      <div className="sps-sheet-head">
        <h2>{ru ? "Техническая часть" : "Technical part"}</h2>
        <button ref={closeRef} type="button" className="sps-x" onClick={onClose} aria-label={ru ? "Закрыть" : "Close"}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </div>
      {open ? (
        <div className="sps-sheet-body">
          <div className="sps-lines">
            {filmLines.map((line) => (
              <div key={line.id} className="sps-line spl-tech-line">
                <div>
                  <h3>{line.title}</h3>
                  {line.detail ? <p>{line.detail}</p> : null}
                  {line.scope?.length ? <p className="spl-scope">{line.scope.join(" · ")}</p> : null}
                  {line.specs?.length ? <SpecChips specs={line.specs} /> : <p className="spl-nospecs">{t(SOLAR_SERVICES_TEXT.noSpecs)}</p>}
                </div>
              </div>
            ))}
          </div>
          <div className="proposal-section-label spl-tech-label">{ru ? "Как проходит работа" : "How the work goes"}</div>
          <div className="sps-visits">
            {DIRECTION_SHOWCASES.solar.steps.map((step) => (
              <div key={step.title.en}>
                <b>{solarText(step.title, language)}</b>
                <span>{solarText(step.text, language)}</span>
              </div>
            ))}
          </div>
          <button type="button" className="sps-btn is-solid sps-sheet-back" onClick={onClose}>
            {ru ? "Вернуться к предложению" : "Back to the proposal"}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function SolarClose({ language, total, locked, approval, onPrint, code }: { language: ProposalLanguage; total: string; locked: boolean; approval: ReactNode; onPrint: () => void; code: string }) {
  const t = (text: Text) => solarText(text, language);
  const [showApproval, setShowApproval] = useState(false);
  const approvalRef = useRef<HTMLDivElement>(null);

  return (
    <section className="sps-section sps-close" id="sps-close">
      <div className="sps-wrap">
        <Kicker index={5} light>{t(SOLAR_CLOSE_TEXT.kicker)}</Kicker>
        <h2>{t(SOLAR_CLOSE_TEXT.title)}</h2>
        <div className="sps-total">
          <div className="sps-total-num">{total}</div>
          <p>{t(SOLAR_CLOSE_TEXT.note)}</p>
        </div>
        <div className="sps-steps">
          {SOLAR_CLOSE_TEXT.steps.map((step, index) => (
            <div key={step.title.en} className={(locked ? index === 2 : index === 0) ? "is-current" : undefined}>
              <b>{t(step.title)}</b>
              <span>{t(step.text)}</span>
            </div>
          ))}
        </div>
        {locked ? (
          <a className="sps-btn is-mint sps-go" href="#proposal-payment">{t(SOLAR_CLOSE_TEXT.pay)} →</a>
        ) : (
          <button
            type="button"
            className="sps-btn is-mint sps-go rp-cta-pulse"
            aria-expanded={showApproval}
            onClick={() => {
              setShowApproval(true);
              window.setTimeout(() => approvalRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
            }}
          >
            {t(SOLAR_CLOSE_TEXT.approve)}
          </button>
        )}
        <div ref={approvalRef} className="sps-approval" hidden={!locked && !showApproval}>
          {approval}
        </div>
        <div className="sps-warranty">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M12 3 4 6v6c0 5 3.4 8.3 8 9 4.6-.7 8-4 8-9V6z" /><path d="m8.5 12 2.5 2.5 4.5-5" /></svg>
          <span>{t(SOLAR_CLOSE_TEXT.warranty)}</span>
        </div>
        <div className="sps-small">
          <span>{code}</span>
          <button type="button" onClick={onPrint}>{t(SOLAR_CLOSE_TEXT.pdf)}</button>
          <a href="tel:+14243250512">(424) 325-0512</a>
          <a href="https://rolan-pro.com" target="_blank" rel="noreferrer">rolan-pro.com</a>
        </div>
        <p className="sps-future">{t(SOLAR_DEMO_TEXT.promise)}</p>
      </div>
    </section>
  );
}

/** Нижняя полоса с итогом: видна, пока клиент выбирает услуги. */
function TotalBar({ language, total }: { language: ProposalLanguage; total: string }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const update = () => {
      const scope = document.getElementById("project-scope");
      const close = document.getElementById("sps-close");
      if (!scope || !close) return;
      const height = window.innerHeight;
      setVisible(scope.getBoundingClientRect().top < height * 0.6 && close.getBoundingClientRect().top > height * 0.9);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);
  const ru = language === "ru";
  return (
    <div className={`sps-bar${visible ? " is-visible" : ""}`} aria-hidden={!visible}>
      <div>
        <span>{ru ? "Итого с выбранным" : "Total with your choice"}</span>
        <strong>{total}</strong>
      </div>
      <a className="sps-btn is-solid" href="#sps-close" tabIndex={visible ? 0 : -1}>{ru ? "Дальше" : "Next"}</a>
    </div>
  );
}

export function SolarProposalStory(props: SolarStoryProps) {
  const [techOpen, setTechOpen] = useState(false);
  const { language } = props;

  return (
    <div className="sps spl">
      <SolarDemo language={language} />
      <SolarPain language={language} />
      <SolarBenefits language={language} />
      <SolarServices {...props} onOpenTech={() => setTechOpen(true)} />
      <SolarClose language={language} total={props.total} locked={props.locked} approval={props.approval} onPrint={() => window.print()} code={props.code} />
      <TotalBar language={language} total={props.total} />
      <SolarTechSheet open={techOpen} onClose={() => setTechOpen(false)} lines={props.lines} language={language} />
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* PDF: та же презентация, что у смарт-КП, со страницами солнцезащитного.  */
/* ---------------------------------------------------------------------- */

type DeckProps = Pick<SolarStoryProps, "language" | "lines" | "clientName" | "address" | "code" | "preparedOn" | "validThrough" | "facts" | "total">;

function DeckFooter({ code, page }: { code: string; page: number }) {
  return (
    <div className="spd-foot">
      <span>Rolan PRO · Westlake Village, California · (424) 325-0512 · rolan-pro.com</span>
      <span>{code} · {page}</span>
    </div>
  );
}

export function SolarPrintDeck({ language, lines, clientName, address, code, preparedOn, validThrough, facts, total }: DeckProps) {
  const t = (text: Text) => solarText(text, language);
  const ru = language === "ru";
  const selected = lines.filter((line) => line.selected);
  const photoBenefits = SOLAR_HIDDEN_BENEFITS.filter((benefit) => benefit.photo);
  const textBenefits = SOLAR_HIDDEN_BENEFITS.filter((benefit) => !benefit.photo);
  const pricePages = paginatePriceLines(selected);
  let page = 0;
  const next = () => (page += 1);

  return (
    <article className="proposal-print-document spd spl-deck" aria-label={ru ? "Презентация КП для печати" : "Printable proposal presentation"}>
      {/* Только для этого документа: страница без полей, фото до края. */}
      <style>{"@media print{@page{size:Letter portrait;margin:0}}"}</style>

      {/* 1. Обложка: без плёнки и с плёнкой */}
      <section className="spd-page spd-cover">
        <div className="spd-cover-photos">
          <figure><img src={SOLAR_DEMO.before} alt="" /><figcaption>{t(SOLAR_DEMO_TEXT.beforeLabel)}</figcaption></figure>
          <figure><img src={SOLAR_DEMO.after} alt="" /><figcaption>{t(SOLAR_DEMO_TEXT.afterLabel)}</figcaption></figure>
        </div>
        <div className="spd-cover-shade" />
        <span className="spd-logo"><img src={RP_LOGO_SRC} alt="RolanPRO" /></span>
        <div className="spd-cover-copy">
          <div className="spd-eyebrow">{ru ? "Солнцезащитная плёнка · персональное предложение" : "Sun control film · personal proposal"}</div>
          <h1>{t(SOLAR_DEMO_TEXT.title.lead)} <em>{t(SOLAR_DEMO_TEXT.title.accent)}</em></h1>
          <p className="spd-tagline">{t(SOLAR_DEMO_TEXT.promise)}</p>
          <div className="spd-cover-meta">
            <div><span>{ru ? "Для" : "Prepared for"}</span><b>{clientName}</b>{address ? <small>{address}</small> : null}</div>
            <div><span>{ru ? "Предложение" : "Proposal"}</span><b>{code}</b><small>{ru ? "от" : "issued"} {preparedOn} · {ru ? "до" : "valid through"} {validThrough}</small></div>
          </div>
        </div>
      </section>

      {/* 2. Боль и решение */}
      <section className="spd-page">
        <div className="spd-head"><span>02</span><h2>{t(SOLAR_PAIN_TEXT.title)}</h2></div>
        <div className="spd-pains">
          {SOLAR_PAINS.map((pain) => (
            <div key={pain.key} className="spd-pain">
              <figure><img src={pain.problemPhoto} alt="" /><figcaption>{t(SOLAR_PAIN_TEXT.problemTag)}</figcaption></figure>
              <figure><img src={pain.solutionPhoto} alt="" /><figcaption className="is-fix">{t(SOLAR_PAIN_TEXT.solvedTag)}</figcaption></figure>
              <div>
                <h3>{t(pain.title)}</h3>
                <p>{t(pain.problem)}</p>
                <p className="is-fix">{t(pain.solution)}</p>
              </div>
            </div>
          ))}
        </div>
        <div className="spd-quote">{t(SOLAR_PAIN_TEXT.quote)}</div>
        <DeckFooter code={code} page={next() + 1} />
      </section>

      {/* 3. О чём не знают */}
      <section className="spd-page">
        <div className="spd-head"><span>03</span><h2>{t(SOLAR_BENEFIT_TEXT.title)}</h2></div>
        <div className="spd-bgrid">
          {photoBenefits.map((benefit) => (
            <figure key={benefit.key} className="spd-ben">
              <img src={benefit.photo} alt="" />
              <figcaption><h3>{t(benefit.title)}</h3><p>{t(benefit.text)}</p></figcaption>
            </figure>
          ))}
        </div>
        <DeckFooter code={code} page={next() + 1} />
      </section>

      {/* 3b. Те же «о чём не знают» без фото — на своём листе: шесть карточек на одном
          листе Letter обрезались (у .spd-page фиксированная высота и overflow: hidden). */}
      <section className="spd-page">
        <div className="spd-head"><span>03</span><h2>{t(SOLAR_BENEFIT_TEXT.title)}</h2></div>
        <div className="spd-textben">
          {textBenefits.map((benefit) => (
            <div key={benefit.key}>
              {benefit.big ? <strong>{t(benefit.big)}</strong> : null}
              <h3>{t(benefit.title)}</h3>
              <p>{t(benefit.text)}</p>
            </div>
          ))}
        </div>
        <DeckFooter code={code} page={next() + 1} />
      </section>

      {/* 4. Стоимость: строки на столько страниц, сколько нужно, итог после последней. */}
      {pricePages.map((chunk, pageIndex) => {
        const last = pageIndex === pricePages.length - 1;
        const offset = pricePages.slice(0, pageIndex).reduce((sum, part) => sum + part.length, 0);
        return (
          <section key={`price-${pageIndex}`} className="spd-page">
            <div className="spd-head"><span>04</span><h2>{t(SOLAR_SERVICES_TEXT.title)}</h2></div>
            {pageIndex === 0 ? <p className="spd-lead">{clientName}{address ? ` · ${address}` : ""}{facts.length ? ` · ${facts.join(" · ")}` : ""}</p> : null}
            {chunk.length ? (
              <table className="spd-table">
                <tbody>
                  {chunk.map((line, index) => (
                    <tr key={line.id}>
                      <td className="spd-n">{String(offset + index + 1).padStart(2, "0")}</td>
                      <td><b>{line.title}</b>{line.detail ? <small>{line.detail}</small> : null}{line.scope?.length ? <small>{line.scope.join(" · ")}</small> : null}{line.specs?.length ? <small data-item-specs>{line.specs.join(" · ")}</small> : null}</td>
                      <td className="spd-p">{line.price}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            {last ? (
              <>
                <div className="spd-total">
                  <div><span>{t(SOLAR_CLOSE_TEXT.title)}</span><strong>{total}</strong></div>
                  <div className="spd-steps">
                    {SOLAR_CLOSE_TEXT.steps.map((step) => (
                      <div key={step.title.en}><b>{t(step.title)}</b><span>{t(step.text)}</span></div>
                    ))}
                  </div>
                </div>
                <p className="spd-warranty">{t(SOLAR_CLOSE_TEXT.warranty)}</p>
              </>
            ) : null}
            <DeckFooter code={code} page={next() + 1} />
          </section>
        );
      })}

      {/* 5. Задняя обложка */}
      <section className="spd-page spd-back">
        <img className="spd-back-photo" src={SOLAR_DEMO.after} alt="" />
        <div className="spd-back-shade" />
        <div className="spd-back-copy">
          <span className="spd-logo is-static"><img src={RP_LOGO_SRC} alt="RolanPRO" /></span>
          <h2>{t(SOLAR_DEMO_TEXT.promise)}</h2>
          <p>{ru ? "Мы приедем на бесплатный замер, проверим стекло и покажем образцы плёнки." : "We come for a free measurement, check your glass and show film samples."}</p>
          <div className="spd-contacts">
            <b>(424) 325-0512</b>
            <span>info@rolan-pro.com · rolan-pro.com</span>
            <span>Westlake Village, California</span>
          </div>
        </div>
      </section>
    </article>
  );
}
