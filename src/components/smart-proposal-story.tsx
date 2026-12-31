"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { SmartTechnicalPart } from "@/components/proposal-service-showcase";
import { SmartGeneralScheme } from "@/components/smart-general-scheme";
import { visibleCloseSteps } from "@/features/proposals/close-steps";
import {
  DIRECTION_SHOWCASES,
  RP_LOGO_SRC,
  hasWallSwitch,
  smartDrawingSvg,
  smartRoomPlans,
  type ProposalLanguage,
} from "@/features/proposals/service-showcase";
import { smartSpecsFor, type SmartOverview } from "@/features/proposals/smart-overview";
import {
  SMART_BENEFIT_TEXT,
  SMART_CLOSE_TEXT,
  SMART_DEMO_ROOMS,
  SMART_DEMO_TEXT,
  SMART_FILM_LOOKS,
  SMART_HIDDEN_BENEFITS,
  SMART_PAINS,
  SMART_PAIN_TEXT,
  SMART_SERVICES_TEXT,
  paginatePriceLines,
  storyText,
  type SmartFilmColorKey,
} from "@/features/proposals/smart-story";
import { warrantyBig, warrantyLine, type ProposalWarranty } from "@/features/proposals/warranty";
import { ChoiceGroups, hasRoomChoices } from "@/components/proposal-choice-groups";

/**
 * КП по смарт-плёнке в продающем порядке (Owner, 2026-12-16, макет одобрен):
 * 1 — только демонстрация: фото стекла и кнопка «вкл / выкл»;
 * 2 — боль клиента и как её решаем;
 * 3 — плюсы, о которых клиент не догадывается;
 * 4 — услуги с ценой у каждой, опции включаются нажатием, кнопка
 *     «Ознакомиться с технической частью» (чертёж, схема, характеристики);
 * 5 — итог: одобрить → подписать → оплатить.
 *
 * Расчёты и сохранение выбора остаются в `ClientProposalView`; сюда приходят
 * готовые строки и обработчики.
 */

export type SmartStoryLine = {
  id: string;
  title: string;
  detail: string;
  price: string;
  selected: boolean;
  /** film — плёнка, choice — вариант из группы, included — входит, option — по желанию. */
  kind: "film" | "choice" | "included" | "option";
  choiceGroup?: string;
  /** Owner, 2026-12-28: lines of one option picked together (smart = 4 lines), the group's heading, the option's name. */
  choiceOption?: string;
  choiceLabel?: string;
  choiceTitle?: string;
  /** The line's price as a number, to add up a bundle and compare options. */
  amount?: number;
  color?: SmartFilmColorKey | null;
  /** Характеристики плёнки из КП (снимок или каталог), как на обычной странице. */
  specs?: string[];
  /** Описание услуги и доп. работы строки (как на обычной странице КП); показывает солнцезащитное КП. */
  scope?: string[];
};

/** Характеристики плёнки строкой чипов; пусто, если у строки их нет. */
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

export type SmartStoryProps = {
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
  filmColor: SmartFilmColorKey;
  locked: boolean;
  saving: boolean;
  onToggle: (id: string, selected: boolean) => void;
  onPick: (id: string) => void;
  /** Форма согласования (имя, подпись, согласие) — та же, что у остальных КП. */
  approval: ReactNode;
  /** Owner, 2026-12-24: the options side by side, the promo with its end, what is included, the video. */
  offer?: ReactNode;
  /** Owner, 2026-12-24: the PDF shows the promo too (struck regular total, promo rate, deadline). */
  printPromo?: { was: string; note: string } | null;
  /** Owner, 2026-12-18: no signature for now — the steps read «Approve → Pay». */
  signatureRequired?: boolean;
  /** Owner, 2026-12-21: a second КП of the project with its own warranty; null keeps the usual 5 years. */
  warranty?: ProposalWarranty | null;
  /** Owner, 2026-12-21: пока размеры скрыты — общая схема на примере одного офиса и общая площадь. */
  overview?: SmartOverview | null;
};

/** The hidden benefits with the КП's own warranty on the warranty card. */
function smartBenefitsFor(warranty: ProposalWarranty | null | undefined) {
  const big = warrantyBig(warranty);
  const line = warrantyLine(warranty);
  if (!big && !line) return SMART_HIDDEN_BENEFITS;
  return SMART_HIDDEN_BENEFITS.map((benefit) => benefit.key === "warranty"
    ? { ...benefit, big: big ?? undefined, text: line ?? benefit.text }
    : benefit);
}

const PowerIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
    <path d="M12 3v8" />
    <path d="M6.4 6.6a8 8 0 1 0 11.2 0" />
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

function SmartDemo({ language }: { language: ProposalLanguage }) {
  const t = (text: { en: string; ru: string }) => storyText(text, language);
  const [room, setRoom] = useState(SMART_DEMO_ROOMS[0]);
  const [on, setOn] = useState(false);
  const touched = useRef(false);

  // Один показ сам по себе: клиент открыл ссылку и сразу видит, как стекло
  // становится прозрачным и снова матовым. После касания — только по кнопке.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const first = window.setTimeout(() => { if (!touched.current) setOn(true); }, 1400);
    const second = window.setTimeout(() => { if (!touched.current) setOn(false); }, 3200);
    return () => { window.clearTimeout(first); window.clearTimeout(second); };
  }, []);

  return (
    <header className={`sps-demo${on ? " is-on" : ""}`} aria-label={t(SMART_DEMO_TEXT.power)}>
      {SMART_DEMO_ROOMS.map((candidate) => (
        <span key={candidate.key} className="sps-demo-room" hidden={candidate.key !== room.key}>
          <img className="sps-demo-photo" src={candidate.off} alt="" loading={candidate.key === room.key ? "eager" : "lazy"} />
          <img className="sps-demo-photo is-on" src={candidate.on} alt="" loading={candidate.key === room.key ? "eager" : "lazy"} />
        </span>
      ))}
      <div className="sps-demo-scrim" aria-hidden="true" />
      <span className="sps-logo-cell">
        <img src={RP_LOGO_SRC} alt="RolanPRO" />
      </span>
      <div className="sps-demo-state" role="status">
        <i aria-hidden="true" />
        {on ? t(SMART_DEMO_TEXT.stateOn) : t(SMART_DEMO_TEXT.stateOff)}
      </div>
      <div className="sps-demo-copy">
        <h1>
          {t(SMART_DEMO_TEXT.title.lead)} <em>{t(SMART_DEMO_TEXT.title.accent)}</em>
        </h1>
        <button
          type="button"
          className="sps-power"
          aria-pressed={on}
          aria-label={t(SMART_DEMO_TEXT.power)}
          onClick={() => {
            touched.current = true;
            setOn((value) => !value);
          }}
        >
          <PowerIcon />
        </button>
        <p className="sps-demo-hint">{t(SMART_DEMO_TEXT.hint)}</p>
        <div className="sps-demo-rooms" role="group">
          {SMART_DEMO_ROOMS.map((candidate) => (
            <button
              key={candidate.key}
              type="button"
              aria-pressed={candidate.key === room.key}
              onClick={() => {
                touched.current = true;
                setRoom(candidate);
              }}
            >
              {t(candidate.label)}
            </button>
          ))}
        </div>
        <a className="sps-demo-down" href="#sps-pain">
          <span>{t(SMART_DEMO_TEXT.scroll)}</span>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
        </a>
      </div>
    </header>
  );
}

function SmartPain({ language }: { language: ProposalLanguage }) {
  const t = (text: { en: string; ru: string }) => storyText(text, language);
  const [solved, setSolved] = useState<Record<string, boolean>>({});

  return (
    <section className="sps-section" id="sps-pain">
      <div className="sps-wrap">
        <Kicker index={2}>{t(SMART_PAIN_TEXT.kicker)}</Kicker>
        <h2>{t(SMART_PAIN_TEXT.title)}</h2>
        <p className="sps-lead">{t(SMART_PAIN_TEXT.lead)}</p>
        <div className="sps-pains">
          {SMART_PAINS.map((pain) => {
            const isSolved = Boolean(solved[pain.key]);
            return (
              <article key={pain.key} className={`sps-pain${isSolved ? " is-solved" : ""}`}>
                <div className="sps-pain-pic">
                  <img src={pain.problemPhoto} alt="" loading="lazy" />
                  <img className="is-fix" src={pain.solutionPhoto} alt="" loading="lazy" />
                  <span className="sps-tag">{isSolved ? t(SMART_PAIN_TEXT.solvedTag) : t(SMART_PAIN_TEXT.problemTag)}</span>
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
                    {isSolved ? t(SMART_PAIN_TEXT.back) : t(SMART_PAIN_TEXT.solve)}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
        <div className="sps-quote">
          <PowerIcon />
          <p>{t(SMART_PAIN_TEXT.quote)}</p>
        </div>
      </div>
    </section>
  );
}

function SmartBenefits({ language, warranty }: { language: ProposalLanguage; warranty?: ProposalWarranty | null }) {
  const t = (text: { en: string; ru: string }) => storyText(text, language);
  return (
    <section className="sps-section sps-benefits">
      <div className="sps-wrap">
        <Kicker index={3}>{t(SMART_BENEFIT_TEXT.kicker)}</Kicker>
        <h2>{t(SMART_BENEFIT_TEXT.title)}</h2>
        <div className="sps-bgrid">
          {smartBenefitsFor(warranty).map((benefit) => (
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

function SmartServices({
  language,
  lines,
  facts,
  clientName,
  address,
  filmColor,
  locked,
  saving,
  onToggle,
  onPick,
  onOpenTech,
  overview,
}: Pick<SmartStoryProps, "overview" | "language" | "lines" | "facts" | "clientName" | "address" | "filmColor" | "locked" | "saving" | "onToggle" | "onPick"> & { onOpenTech: () => void }) {
  const t = (text: { en: string; ru: string }) => storyText(text, language);
  const [previewOn, setPreviewOn] = useState(false);
  const choices = lines.filter((line) => line.kind === "choice");
  const pickedChoice = choices.find((line) => line.selected && line.color);
  const color: SmartFilmColorKey = pickedChoice?.color ?? filmColor;
  const look = SMART_FILM_LOOKS[color];
  const included = lines.filter((line) => line.kind === "film" || line.kind === "included");
  const options = lines.filter((line) => line.kind === "option");
  const disabled = locked || saving;

  return (
    <section className="sps-section" id="project-scope">
      <div className="sps-wrap">
        <Kicker index={4}>{t(SMART_SERVICES_TEXT.kicker)}</Kicker>
        <h2>{t(SMART_SERVICES_TEXT.title)}</h2>
        <div className="sps-proj">
          <span><b>{clientName}</b></span>
          {address ? <span>{address}</span> : null}
          {facts.length ? <span><b>{facts.join(" · ")}</b></span> : null}
        </div>

        {hasRoomChoices(choices) ? (
          <ChoiceGroups lines={choices} disabled={disabled} onPick={onPick} fallbackHeading={t(SMART_SERVICES_TEXT.filmChoice)} />
        ) : choices.length ? (
          <>
            <div className="sps-group">{t(SMART_SERVICES_TEXT.filmChoice)}</div>
            <div className="sps-films">
              {choices.map((line) => {
                const lineLook = line.color ? SMART_FILM_LOOKS[line.color] : null;
                return (
                  <button
                    key={line.id}
                    type="button"
                    className="sps-film"
                    aria-pressed={line.selected}
                    disabled={disabled}
                    onClick={() => onPick(line.id)}
                  >
                    {lineLook ? <img src={lineLook.off} alt="" loading="lazy" /> : null}
                    <span>
                      <b>{line.title}</b>
                      <span>{line.price}</span>
                      {line.detail ? <small>{line.detail}</small> : null}
                      <SpecChips specs={line.specs} />
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        ) : null}

        <div className={`sps-preview${previewOn ? " is-on" : ""}`}>
          <img src={look.off} alt="" loading="lazy" />
          <img className="is-on" src={look.on} alt="" loading="lazy" />
          <span className="sps-preview-name">
            <b>{t(look.name)}</b> · {t(look.note)}
          </span>
          <button type="button" className="sps-mini" aria-pressed={previewOn} onClick={() => setPreviewOn((value) => !value)}>
            <PowerIcon />
            {previewOn ? t(SMART_SERVICES_TEXT.switchOff) : t(SMART_SERVICES_TEXT.switchOn)}
          </button>
        </div>

        {included.length ? (
          <>
            <div className="sps-group">{t(SMART_SERVICES_TEXT.included)}</div>
            <div className="sps-lines">
              {included.map((line) => (
                <div key={line.id} className={`sps-line${line.selected ? "" : " is-off"}`}>
                  <div>
                    <h3>{line.title}</h3>
                    {line.detail ? <p>{line.detail}</p> : null}
                    <SpecChips specs={line.specs} />
                  </div>
                  <div className="sps-price">{line.price}</div>
                </div>
              ))}
            </div>
          </>
        ) : null}

        {options.length ? (
          <>
            <div className="sps-group">{t(SMART_SERVICES_TEXT.options)}</div>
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
                    <SpecChips specs={line.specs} />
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

        {overview ? <SmartGeneralScheme overview={overview} language={language} /> : null}

        <div className="sps-techcta">
          <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <rect x="6" y="8" width="36" height="32" rx="3" />
            <path d="M6 16h36M14 24h8M14 30h14M30 24v10M27 31l3 3 3-3" />
          </svg>
          <div>
            <h3>{t(SMART_SERVICES_TEXT.techTitle)}</h3>
            <p>{t(overview ? SMART_SERVICES_TEXT.techTextHidden : SMART_SERVICES_TEXT.techText)}</p>
          </div>
          <button type="button" className="sps-btn is-solid" onClick={onOpenTech}>
            {t(SMART_SERVICES_TEXT.techButton)}
          </button>
        </div>
      </div>
    </section>
  );
}

function SmartTechSheet({ open, onClose, items, language, projectName, preparedOn, overview }: { open: boolean; onClose: () => void; items: any[]; language: ProposalLanguage; projectName: string; preparedOn: string; overview?: SmartOverview | null }) {
  const ru = language === "ru";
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

  return (
    <div className={`sps-sheet${open ? " is-open" : ""}`} role="dialog" aria-modal="true" aria-hidden={!open} aria-label={ru ? "Техническая часть" : "Technical part"}>
      <div className="sps-sheet-head">
        <h2>{ru ? "Техническая часть" : "Technical part"}</h2>
        <button ref={closeRef} type="button" className="sps-x" onClick={onClose} aria-label={ru ? "Закрыть" : "Close"}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </div>
      {open ? (
        <div className="sps-sheet-body pss">
          <SmartTechnicalPart items={items} language={language} projectName={projectName} preparedOn={preparedOn} overview={overview} />
          <div className="pss-block">
            <div className="proposal-section-label">{ru ? "Монтаж за 3 визита" : "Installed in 3 visits"}</div>
            <div className="sps-visits">
              {DIRECTION_SHOWCASES.smart.steps.map((step) => (
                <div key={step.title.en}>
                  <b>{storyText(step.title, language)}</b>
                  <span>{storyText(step.text, language)}</span>
                </div>
              ))}
            </div>
          </div>
          <button type="button" className="sps-btn is-solid sps-sheet-back" onClick={onClose}>
            {ru ? "Вернуться к предложению" : "Back to the proposal"}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function SmartClose({ language, total, locked, approval, offer = null, onPrint, code, signatureRequired = false, warranty = null }: { language: ProposalLanguage; total: string; locked: boolean; approval: ReactNode; offer?: ReactNode; onPrint: () => void; code: string; signatureRequired?: boolean; warranty?: ProposalWarranty | null }) {
  const steps = visibleCloseSteps(SMART_CLOSE_TEXT.steps, signatureRequired);
  const t = (text: { en: string; ru: string }) => storyText(text, language);
  const [showApproval, setShowApproval] = useState(false);
  const approvalRef = useRef<HTMLDivElement>(null);

  return (
    <section className="sps-section sps-close" id="sps-close">
      <div className="sps-wrap">
        <Kicker index={5} light>{t(SMART_CLOSE_TEXT.kicker)}</Kicker>
        <h2>{t(SMART_CLOSE_TEXT.title)}</h2>
        <div className="sps-total">
          <div className="sps-total-num">{total}</div>
          <p>{t(SMART_CLOSE_TEXT.note)}</p>
        </div>
        {offer}
        <div className="sps-steps">
          {steps.map((step, index) => (
            <div key={step.title.en} className={(locked ? index === steps.length - 1 : index === 0) ? "is-current" : undefined}>
              <b>{t(step.title)}</b>
              <span>{t(step.text)}</span>
            </div>
          ))}
        </div>
        {locked ? (
          <a className="sps-btn is-mint sps-go" href="#proposal-payment">{t(SMART_CLOSE_TEXT.pay)} →</a>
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
            {t(SMART_CLOSE_TEXT.approve)}
          </button>
        )}
        <div ref={approvalRef} className="sps-approval" hidden={!locked && !showApproval}>
          {approval}
        </div>
        <div className="sps-warranty">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M12 3 4 6v6c0 5 3.4 8.3 8 9 4.6-.7 8-4 8-9V6z" /><path d="m8.5 12 2.5 2.5 4.5-5" /></svg>
          <span>{t(warrantyLine(warranty) ?? SMART_CLOSE_TEXT.warranty)}</span>
        </div>
        <div className="sps-small">
          <span>{code}</span>
          <button type="button" onClick={onPrint}>{t(SMART_CLOSE_TEXT.pdf)}</button>
          <a href="tel:+14243250512">(424) 325-0512</a>
          <a href="https://rolan-pro.com" target="_blank" rel="noreferrer">rolan-pro.com</a>
        </div>
        <p className="sps-future">{t(SMART_DEMO_TEXT.future)}</p>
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

export function SmartProposalStory(props: SmartStoryProps) {
  const [techOpen, setTechOpen] = useState(false);
  const { language } = props;

  return (
    <div className="sps">
      <SmartDemo language={language} />
      <SmartPain language={language} />
      <SmartBenefits language={language} warranty={props.warranty} />
      <SmartServices {...props} onOpenTech={() => setTechOpen(true)} />
      <SmartClose language={language} total={props.total} locked={props.locked} approval={props.approval} offer={props.offer} onPrint={() => window.print()} code={props.code} signatureRequired={props.signatureRequired} warranty={props.warranty} />
      <TotalBar language={language} total={props.total} />
      <SmartTechSheet
        open={techOpen}
        onClose={() => setTechOpen(false)}
        items={props.items}
        language={language}
        projectName={props.clientName}
        preparedOn={props.preparedOn}
        overview={props.overview}
      />
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* PDF: премиальная презентация (Owner, 2026-12-16: «когда он скачивает   */
/* в PDF, там должна быть презентация, чёткая и красивая, больше фото»).  */
/* ---------------------------------------------------------------------- */

type DeckProps = Pick<SmartStoryProps, "overview" | "language" | "items" | "lines" | "clientName" | "address" | "code" | "preparedOn" | "validThrough" | "facts" | "total" | "printPromo" | "filmColor" | "signatureRequired" | "warranty">;

function DeckFooter({ code, page }: { code: string; page: number }) {
  return (
    <div className="spd-foot">
      <span>Rolan PRO · Westlake Village, California · (424) 325-0512 · rolan-pro.com</span>
      <span>{code} · {page}</span>
    </div>
  );
}

export function SmartPrintDeck({ language, items, lines, clientName, address, code, preparedOn, validThrough, facts, total, printPromo = null, filmColor, signatureRequired, overview, warranty }: DeckProps) {
  const t = (text: { en: string; ru: string }) => storyText(text, language);
  const ru = language === "ru";
  const selected = lines.filter((line) => line.selected);
  const picked = lines.find((line) => line.kind === "choice" && line.selected && line.color);
  const look = SMART_FILM_LOOKS[picked?.color ?? filmColor];
  const plans = smartRoomPlans(items);
  const specs = smartSpecsFor(overview ? overview.wallSwitch : hasWallSwitch(items));
  const photoBenefits = smartBenefitsFor(warranty).filter((benefit) => benefit.photo);
  const textBenefits = smartBenefitsFor(warranty).filter((benefit) => !benefit.photo);
  let page = 0;
  const next = () => (page += 1);
  const pricePages = paginatePriceLines(selected);

  return (
    <article className="proposal-print-document spd" aria-label={ru ? "Презентация КП для печати" : "Printable proposal presentation"}>
      {/* Только для этого документа: страница без полей, фото до края. */}
      <style>{"@media print{@page{size:Letter portrait;margin:0}}"}</style>

      {/* 1. Обложка */}
      <section className="spd-page spd-cover">
        <div className="spd-cover-photos">
          <figure><img src={SMART_DEMO_ROOMS[0].on} alt="" /><figcaption>{ru ? "Включено · прозрачно" : "On · clear"}</figcaption></figure>
          <figure><img src={SMART_DEMO_ROOMS[0].off} alt="" /><figcaption>{ru ? "Выключено · приватно" : "Off · private"}</figcaption></figure>
        </div>
        <div className="spd-cover-shade" />
        <span className="spd-logo"><img src={RP_LOGO_SRC} alt="RolanPRO" /></span>
        <div className="spd-cover-copy">
          <div className="spd-eyebrow">{ru ? "Смарт-стекло · персональное предложение" : "Smart glass · personal proposal"}</div>
          <h1>{t(SMART_DEMO_TEXT.title.lead)} <em>{t(SMART_DEMO_TEXT.title.accent)}</em></h1>
          <p className="spd-tagline">{t(SMART_DEMO_TEXT.future)}</p>
          <div className="spd-cover-meta">
            <div><span>{ru ? "Для" : "Prepared for"}</span><b>{clientName}</b>{address ? <small>{address}</small> : null}</div>
            <div><span>{ru ? "Предложение" : "Proposal"}</span><b>{code}</b><small>{ru ? "от" : "issued"} {preparedOn}{validThrough ? <> · {ru ? "до" : "valid through"} {validThrough}</> : null}</small></div>
          </div>
        </div>
      </section>

      {/* 2. Боль и решение */}
      <section className="spd-page">
        <div className="spd-head"><span>02</span><h2>{t(SMART_PAIN_TEXT.title)}</h2></div>
        <div className="spd-pains">
          {SMART_PAINS.map((pain) => (
            <div key={pain.key} className="spd-pain">
              <figure><img src={pain.problemPhoto} alt="" /><figcaption>{t(SMART_PAIN_TEXT.problemTag)}</figcaption></figure>
              <figure><img src={pain.solutionPhoto} alt="" /><figcaption className="is-fix">{t(SMART_PAIN_TEXT.solvedTag)}</figcaption></figure>
              <div>
                <h3>{t(pain.title)}</h3>
                <p>{t(pain.problem)}</p>
                <p className="is-fix">{t(pain.solution)}</p>
              </div>
            </div>
          ))}
        </div>
        <div className="spd-quote">{t(SMART_PAIN_TEXT.quote)}</div>
        <DeckFooter code={code} page={next() + 1} />
      </section>

      {/* 3. Плюсы */}
      <section className="spd-page">
        <div className="spd-head"><span>03</span><h2>{t(SMART_BENEFIT_TEXT.title)}</h2></div>
        <div className="spd-bgrid">
          {photoBenefits.map((benefit) => (
            <figure key={benefit.key} className="spd-ben">
              <img src={benefit.photo} alt="" />
              <figcaption><h3>{t(benefit.title)}</h3><p>{t(benefit.text)}</p></figcaption>
            </figure>
          ))}
        </div>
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

      {/* 4. Ваша плёнка */}
      <section className="spd-page">
        <div className="spd-head"><span>04</span><h2>{ru ? "Ваша плёнка" : "Your film"}: {t(look.name)}</h2></div>
        <p className="spd-lead">{t(look.note)}{facts.length ? ` · ${facts.join(" · ")}` : ""}</p>
        <div className="spd-film">
          <figure><img src={look.off} alt="" /><figcaption>{ru ? "Питание выключено · матовое" : "Power off · frosted"}</figcaption></figure>
          <figure><img src={look.on} alt="" /><figcaption>{ru ? "Питание включено · прозрачное" : "Power on · clear"}</figcaption></figure>
        </div>
        <div className="spd-visits">
          {DIRECTION_SHOWCASES.smart.steps.map((step, index) => (
            <div key={step.title.en}><span>{index + 1}</span><b>{storyText(step.title, language)}</b><p>{storyText(step.text, language)}</p></div>
          ))}
        </div>
        <DeckFooter code={code} page={next() + 1} />
      </section>

      {/* 5. Стоимость: строки идут на столько страниц, сколько нужно,
          итог — после последней строки (ничего не обрезается). */}
      {pricePages.map((chunk, pageIndex) => {
        const last = pageIndex === pricePages.length - 1;
        const offset = pricePages.slice(0, pageIndex).reduce((sum, part) => sum + part.length, 0);
        return (
          <section key={`price-${pageIndex}`} className="spd-page">
            <div className="spd-head"><span>05</span><h2>{t(SMART_SERVICES_TEXT.title)}</h2></div>
            {pageIndex === 0 ? <p className="spd-lead">{clientName}{address ? ` · ${address}` : ""}</p> : null}
            {chunk.length ? (
              <table className="spd-table">
                <tbody>
                  {chunk.map((line, index) => (
                    <tr key={line.id}>
                      <td className="spd-n">{String(offset + index + 1).padStart(2, "0")}</td>
                      <td><b>{line.title}</b>{line.detail ? <small>{line.detail}</small> : null}{line.specs?.length ? <small data-item-specs>{line.specs.join(" · ")}</small> : null}</td>
                      <td className="spd-p">{line.price}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            {last ? (
              <>
                <div className="spd-total">
                  <div><span>{t(SMART_CLOSE_TEXT.title)}</span><span className="spd-total-sum">{printPromo ? <s className="spd-was">{printPromo.was}</s> : null}<strong>{total}</strong></span></div>
                  {printPromo ? <p className="spd-promo">{printPromo.note}</p> : null}
                  <div className="spd-steps">
                    {visibleCloseSteps(SMART_CLOSE_TEXT.steps, Boolean(signatureRequired)).map((step) => (
                      <div key={step.title.en}><b>{t(step.title)}</b><span>{t(step.text)}</span></div>
                    ))}
                  </div>
                </div>
                <p className="spd-warranty">{t(warrantyLine(warranty) ?? SMART_CLOSE_TEXT.warranty)}</p>
              </>
            ) : null}
            <DeckFooter code={code} page={next() + 1} />
          </section>
        );
      })}

      {/* 6. Техническая часть: чертёж по замеру и схема подключения */}
      {plans.map((plan, index) => (
        <section key={plan.room} className="spd-page">
          <div className="spd-head"><span>06</span><h2>{ru ? "Техническая часть" : "Technical part"} · {plan.room}</h2></div>
          <div
            className="spd-drawing"
            // SVG собран из чисел замера; строки экранированы в smartDrawingSvg.
            dangerouslySetInnerHTML={{ __html: smartDrawingSvg(plan, { project: clientName, date: preparedOn, language, sheet: `${index + 1}/${plans.length}` }) }}
          />
          {index === plans.length - 1 ? (
            <dl className="spd-specs">
              {specs.map((spec) => (
                <div key={spec.label.en}><dt>{t(spec.label)}</dt><dd>{t(spec.value)}</dd></div>
              ))}
            </dl>
          ) : null}
          <DeckFooter code={code} page={next() + 1} />
        </section>
      ))}
      {overview ? (
        <section className="spd-page">
          <div className="spd-head"><span>06</span><h2>{ru ? "Общая схема подключения" : "General wiring scheme"}</h2></div>
          <SmartGeneralScheme overview={overview} language={language} interactive={false} />
          <DeckFooter code={code} page={next() + 1} />
        </section>
      ) : null}
      {!plans.length ? (
        <section className="spd-page">
          <div className="spd-head"><span>{overview ? "07" : "06"}</span><h2>{ru ? "Технические данные" : "Technical data"}</h2></div>
          <dl className="spd-specs">
            {specs.map((spec) => (
              <div key={spec.label.en}><dt>{t(spec.label)}</dt><dd>{t(spec.value)}</dd></div>
            ))}
          </dl>
          <DeckFooter code={code} page={next() + 1} />
        </section>
      ) : null}

      {/* 7. Задняя обложка */}
      <section className="spd-page spd-back">
        <img className="spd-back-photo" src={SMART_DEMO_ROOMS[2].off} alt="" />
        <div className="spd-back-shade" />
        <div className="spd-back-copy">
          <span className="spd-logo is-static"><img src={RP_LOGO_SRC} alt="RolanPRO" /></span>
          <h2>{t(SMART_DEMO_TEXT.future)}</h2>
          <p>{ru ? "Одно касание — и стекло прозрачное или приватное. Мы приедем, всё установим и покажем, как пользоваться." : "One tap and the glass is clear or private. We come, install everything and show you how to use it."}</p>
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
