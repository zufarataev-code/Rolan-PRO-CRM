"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { money, moneyExact, plural } from "@/features/crm-shell/format";
import { MoneyCard, MoneyChip, MoneyTile, projectLink, weekText } from "@/features/crm-shell/money-ui";
import { PeriodBar } from "@/features/crm-shell/period-bar";
import { useCrmPeriod } from "@/features/crm-shell/period-filter";
import { QuickProjectButton } from "@/features/crm-shell/quick-project-button";
import type { CrmAnalytics, CrmMissedRow, CrmOverview, CrmUrgentRow } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock, PageHeader } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { useViewerToday } from "@/features/crm-shell/use-viewer-today";

import "./three-sections.css";

const HOME = "/crm";
const NO_ROWS: never[] = [];
const pad = (value: number) => String(value).padStart(2, "0");
const dayKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const days = (count: number) => `${count} ${plural(count, "день", "дня", "дней")}`;
/** What one row of the owner's table is, by the chosen period. */
const PULSE_ROW_TITLE: Record<string, string> = { day: "День", week: "День", month: "Неделя", year: "Месяц", all: "Год" };

/** «Сегодня, 10:00», «Завтра, 09:00», «сб, 26 дек., 10:00». */
function installTime(iso: string, today: string) {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const time = `${pad(at.getHours())}:${pad(at.getMinutes())}`;
  if (today) {
    const tomorrow = new Date(`${today}T12:00:00`);
    tomorrow.setDate(tomorrow.getDate() + 1);
    if (dayKey(at) === today) return `Сегодня, ${time}`;
    if (dayKey(at) === dayKey(tomorrow)) return `Завтра, ${time}`;
  }
  return `${at.toLocaleDateString("ru-RU", { weekday: "short", day: "numeric", month: "short" })}, ${time}`;
}

function UrgentLine({ icon, title, sub, href, action }: { icon: string; title: string; sub: string; href: string; action: string }) {
  return (
    <li className="crm-m-urgent">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/brand/menu/${icon}.webp`} alt="" width={40} height={40} />
      <div>
        <span className="crm-m-urgent-title">{title}</span>
        <small>{sub}</small>
      </div>
      <Link className="crm-m-act" href={href} aria-label={`${action}: ${title}`}>{action}</Link>
    </li>
  );
}

function urgentLine(row: CrmUrgentRow, today: string) {
  const key = `${row.kind}-${row.id}`;
  const href = projectLink(row.id, HOME);
  if (row.kind === "debt") {
    const sub = row.days == null ? "Работа сделана, оплаты нет" : row.days > 0 ? `Монтаж закончен ${days(row.days)} назад` : "Монтаж закончен сегодня";
    return <UrgentLine key={key} icon="due" title={`${row.client}: ${money(row.amount)}`} sub={sub} href={href} action="Напомнить" />;
  }
  if (row.kind === "install") {
    const sub = [row.client, row.crew.join(", ") || "монтажник не назначен"].filter(Boolean).join(" · ");
    return <UrgentLine key={key} icon="installers" title={`Монтаж: ${installTime(row.at, today).toLowerCase()}`} sub={sub} href={href} action="Открыть" />;
  }
  return <UrgentLine key={key} icon="proposals" title={`КП без ответа ${days(row.days)}`} sub={`${row.client} · ${money(row.amount)}`} href={href} action="Написать" />;
}

/** Money and today's installs first, then people nobody has called, then proposals without an answer. */
function Urgent({ data, today }: { data: CrmOverview; today: string }) {
  const rows = data.urgent?.rows ?? [];
  const leads = data.newLeads;
  const proposals = rows.filter((row) => row.kind === "proposal");
  const more = (data.urgent?.proposalsWaiting ?? 0) - proposals.length;
  return (
    <MoneyCard title="Срочно сегодня" label="Срочно сегодня">
      {rows.length || leads?.count ? (
        <ul className="crm-m-rows">
          {rows.filter((row) => row.kind !== "proposal").map((row) => urgentLine(row, today))}
          {leads?.count ? (
            <UrgentLine
              icon="leads"
              title={`${leads.count} ${plural(leads.count, "новый лид", "новых лида", "новых лидов")}`}
              sub={`Звонок не отмечен, за ${days(leads.days)}`}
              href="/crm/leads"
              action="Позвонить"
            />
          ) : null}
          {proposals.map((row) => urgentLine(row, today))}
        </ul>
      ) : <p className="crm-m-note">Срочных дел нет.</p>}
      {more > 0 ? <Link className="crm-m-more" href="/crm/section/proposals">Ещё {more} КП без ответа</Link> : null}
    </MoneyCard>
  );
}

function Installs({ rows, today, className }: { rows: CrmOverview["installs"]; today: string; className?: string }) {
  return (
    <MoneyCard title="Монтажи на 7 дней" className={className ? `is-installs ${className}` : "is-installs"} label="Монтажи на 7 дней">
      {rows.length ? (
        <ul className="crm-m-rows">
          {rows.map((visit) => (
            <li key={`${visit.id}-${visit.at}`}>
              <Link className="crm-m-row" href={projectLink(visit.id, HOME)}>
                <span>
                  {installTime(visit.at, today)}
                  <small>{[visit.crew.join(", ") || "монтажник не назначен", visit.address].filter(Boolean).join(" · ")}</small>
                </span>
                <span className="crm-m-client">{visit.client} ›</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="crm-m-note">На ближайшую неделю монтажей не назначено.</p>}
      <Link className="crm-m-more" href="/crm/calendar">Открыть календарь</Link>
    </MoneyCard>
  );
}

function FigureCard({ children }: { children: ReactNode }) {
  return <MoneyCard className="is-wide" label="Главные цифры">{children}</MoneyCard>;
}

/** The owner sees the four figures of the company; a manager sees the clients' debts and the work, not the company's money. */
function Figures({ data }: { data: CrmOverview }) {
  const owner = data.user.role === "owner";
  const count = data.owedCount ?? 0;
  const owed = <MoneyTile title="Клиенты должны" value={money(data.owedTotal ?? 0)} note={`${count} ${plural(count, "проект", "проекта", "проектов")}`} href={owner ? "/crm/money" : "/crm/projects"} />;
  if (!owner) {
    return (
      <FigureCard>
        <div className="crm-m-tiles is-two">
          {owed}
          <MoneyTile title="Проекты в работе" value={String(data.activeCount)} note="на доске" href="/crm/projects" />
        </div>
      </FigureCard>
    );
  }
  const bank = data.bank?.connected ? data.bank : null;
  const synced = bank?.syncedAt ? new Date(bank.syncedAt).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  const pulse = data.periodPulse;
  return (
    <FigureCard>
      <div className="crm-m-tiles">
        <MoneyTile
          title="На счетах"
          value={bank ? moneyExact(bank.cash) : "нет данных"}
          chip={bank ? <MoneyChip tone={bank.test ? "warn" : "good"}>{bank.test ? "тестовый банк" : "из банка"}</MoneyChip> : undefined}
          note={!bank ? "Банк не подключён" : bank.needsLogin ? "Нужно снова войти в банк" : synced ? `обновлено ${synced}` : undefined}
          href={bank && !bank.needsLogin ? "/crm/money" : "/crm/money?tab=accounts"}
        />
        {owed}
        <MoneyTile title="Пришло за неделю" value={money(pulse?.totals.received ?? 0)} note={pulse ? weekText({ start: pulse.start, last: pulse.end }) : undefined} href="/crm/money" />
        <MoneyTile title="Зарплата к выплате" value={data.payrollDue == null ? "нет данных" : money(data.payrollDue)} note="с остатком прошлых недель" href="/crm/section/payroll" />
      </div>
    </FigureCard>
  );
}

/**
 * Owner analytics on «Главная»: the period table, coloured figures and break-even that lived here
 * until #996 moved them to «Аналитика». The figures still come from the one overview pulse.
 */
function OwnerAnalytics() {
  const { choice, setChoice } = useCrmPeriod("home-analytics", NO_ROWS, () => null, { unit: "week", offset: 0 });
  const { data, error, loading } = useCrmData<CrmOverview>(`/api/v1/crm-ui/overview?period=${choice.unit}&shift=${choice.offset}`);
  const pulse = data?.periodPulse;
  const desk = data?.ownerDesk;
  return (
    <MoneyCard
      className="is-wide is-analytics is-ok-card"
      title="Аналитика"
      label="Аналитика"
      aside={<Link className="crm-m-more" href="/crm/analytics">Полная аналитика</Link>}
    >
      <PeriodBar value={choice} onChange={setChoice} label="Выручка и оплаты" />
      <LoadError message={error} />
      {!data && loading ? <LoadingBlock /> : null}
      {data ? (
        <>
          <div className="crm-m-tiles is-analytics">
            <MoneyTile title="Выручка" value={money(pulse?.totals.revenue ?? data.activeRevenue)} note="за выбранный период" href="/crm/analytics" />
            <MoneyTile title="Получено" value={money(pulse?.totals.received ?? data.activePaid)} note="оплаты за период" href="/crm/money" />
            <MoneyTile
              title="Маржа"
              value={pulse ? `${pulse.totals.marginPct}%` : desk?.marginPct == null ? "—" : `${desk.marginPct}%`}
              note="за выбранный период"
              href="/crm/analytics"
            />
            <MoneyTile
              title="Зарплата"
              value={pulse ? money(pulse.totals.payrollToPay) : "нет данных"}
              note="к выплате за период"
              href="/crm/section/payroll"
            />
          </div>
          {pulse ? (
            <div className="crm-m-scroll crm-home-pulse" data-owner-period-table>
              <table className="crm-m-table is-days">
                <thead>
                  <tr>
                    <th>{PULSE_ROW_TITLE[pulse.period] ?? "Период"}</th>
                    <th>Выручка</th>
                    <th>Получено</th>
                    <th>Монтажи</th>
                    <th>Зарплата</th>
                    <th>Расходы</th>
                    <th>Маржа</th>
                  </tr>
                </thead>
                <tbody>
                  {pulse.rows.map((row) => (
                    <tr key={row.key}>
                      <th scope="row">{row.label}</th>
                      <td>{money(row.revenue)}</td>
                      <td>{money(row.received)}</td>
                      <td>{row.installs}</td>
                      <td>{money(row.payroll)}</td>
                      <td>{money(row.costs)}</td>
                      <td>{row.marginPct}%</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="is-total">
                    <th scope="row">Итого</th>
                    <td>{money(pulse.totals.revenue)}</td>
                    <td>{money(pulse.totals.received)}</td>
                    <td>{pulse.totals.installs}</td>
                    <td>{money(pulse.totals.payrollToPay)}</td>
                    <td>{money(pulse.totals.costs)}</td>
                    <td>{pulse.totals.marginPct}%</td>
                  </tr>
                </tfoot>
              </table>
              <ul className="crm-home-pulse-cards">
                {pulse.rows.map((row) => (
                  <li key={row.key}>
                    <b>{row.label}</b>
                    <span>Выручка {money(row.revenue)}</span>
                    <span>Получено {money(row.received)}</span>
                    <span>Монтажи {row.installs}</span>
                    <span>Зарплата {money(row.payroll)}</span>
                    <span>Расходы {money(row.costs)}</span>
                    <span>Маржа {row.marginPct}%</span>
                  </li>
                ))}
                <li className="is-total">
                  <b>Итого</b>
                  <span>Выручка {money(pulse.totals.revenue)}</span>
                  <span>Получено {money(pulse.totals.received)}</span>
                  <span>Монтажи {pulse.totals.installs}</span>
                  <span>Зарплата {money(pulse.totals.payrollToPay)}</span>
                  <span>Расходы {money(pulse.totals.costs)}</span>
                  <span>Маржа {pulse.totals.marginPct}%</span>
                </li>
              </ul>
            </div>
          ) : <p className="crm-m-note">За это время цифр нет.</p>}
          {data.fixedPulse ? (
            <div className="crm-home-breakeven" data-break-even>
              <span className="crm-m-bar" aria-hidden="true"><span style={{ width: `${Math.max(0, Math.min(100, data.fixedPulse.pct))}%` }} /></span>
              <p className="crm-m-note">
                {data.fixedPulse.reached
                  ? `Постоянные расходы закрыты. Всё что выше — прибыль: ${money(data.fixedPulse.above)}`
                  : `Постоянные расходы закрыты ${money(data.fixedPulse.covered)} из ${money(data.fixedPulse.monthly)} в этом месяце`}
              </p>
            </div>
          ) : null}
        </>
      ) : null}
    </MoneyCard>
  );
}

function OwnerFigures({ data, profit }: { data: CrmOverview; profit: CrmAnalytics | null }) {
  const bank = data.bank?.connected ? data.bank : null;
  const synced = bank?.syncedAt ? new Date(bank.syncedAt).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  const week = data.periodPulse;
  const monthPulse = data.monthPulse;
  const kp = data.funnel.find((stage) => stage.id === "proposal");
  return (
    <MoneyCard className="is-wide is-owner-dash is-ok-card" label="Главные цифры" title="Цифры владельца">
      <div className="crm-m-tiles is-owner">
        <MoneyTile title="В работе" value={money(data.activeRevenue)} note={`${data.activeCount} ${plural(data.activeCount, "проект", "проекта", "проектов")}`} href="/crm/projects" />
        <MoneyTile
          title="На счетах"
          value={bank ? moneyExact(bank.cash) : "нет данных"}
          chip={bank ? <MoneyChip tone={bank.test ? "warn" : "good"}>{bank.test ? "тестовый банк" : "из банка"}</MoneyChip> : undefined}
          note={!bank ? "Банк не подключён" : bank.needsLogin ? "Нужно снова войти в банк" : synced ? `обновлено ${synced}` : undefined}
          href={bank && !bank.needsLogin ? "/crm/money" : "/crm/money?tab=accounts"}
        />
        <MoneyTile title="Клиенты должны" value={money(data.owedTotal ?? 0)} note={`${data.owedCount ?? 0} ${plural(data.owedCount ?? 0, "проект", "проекта", "проектов")}`} href="/crm/money" />
        <MoneyTile title="Зарплата к выплате" value={data.payrollDue == null ? "нет данных" : money(data.payrollDue)} note="с остатком прошлых недель" href="/crm/section/payroll" />
        <MoneyTile title="Выручка за неделю" value={money(week?.totals.revenue ?? 0)} note={week ? weekText({ start: week.start, last: week.end }) : undefined} href="/crm/analytics" />
        <MoneyTile title="Выручка за месяц" value={money(monthPulse?.totals.revenue ?? 0)} note="сделанная работа" href="/crm/analytics" />
        <MoneyTile title="Пришло за неделю" value={money(week?.totals.received ?? 0)} note={week ? weekText({ start: week.start, last: week.end }) : undefined} href="/crm/money" />
        <MoneyTile title="Осталось компании" value={profit ? money(profit.profit.left) : "нет данных"} note="прибыль за неделю, до налога" href="/crm/analytics" tone={profit && profit.profit.left < 0 ? "bad" : undefined} />
        <MoneyTile title="КП у клиентов" value={money(kp?.sum ?? 0)} note={`${kp?.count ?? 0} ${plural(kp?.count ?? 0, "проект", "проекта", "проектов")}`} href="/crm/projects" />
      </div>
    </MoneyCard>
  );
}

function LeadIntake({ home }: { home: NonNullable<CrmOverview["ownerHome"]> }) {
  const leads = home.leads;
  return (
    <MoneyCard className="is-wide is-ok-card" title="Лиды" label="Лиды" aside={<Link className="crm-m-more" href="/crm/leads">Открыть лиды</Link>}>
      {leads ? (
        <>
          <div className="crm-m-tiles is-analytics">
            <MoneyTile title="Сегодня" value={String(leads.today)} note="новые заявки" href="/crm/leads" />
            <MoneyTile title="Неделя" value={String(leads.week)} note="с понедельника" href="/crm/leads" />
            <MoneyTile title="Месяц" value={String(leads.month)} note="с первого числа" href="/crm/leads" />
          </div>
          {leads.sources.week.length ? (
            <ul className="crm-home-sources">
              {leads.sources.week.map((row) => (
                <li key={row.code}>
                  <span className="crm-home-source" style={{ background: row.color }} aria-hidden="true" />
                  <span>{row.label}</span>
                  <b>{row.leads}</b>
                </li>
              ))}
            </ul>
          ) : <p className="crm-m-note">На этой неделе заявок нет.</p>}
        </>
      ) : <p className="crm-m-note">Заявки сейчас не загрузились.</p>}
    </MoneyCard>
  );
}

function Missed({ rows, slaHours, followDays }: { rows: CrmMissedRow[]; slaHours: number; followDays: number }) {
  return (
    <MoneyCard className="is-wide is-ok-card is-missed" title="Упущено менеджерами" label="Упущено менеджерами">
      <p className="crm-home-k"><i className={rows.length ? "is-warn" : "is-ok"} aria-hidden="true" />{rows.length ? `Просрочено: ${rows.length}` : "Всё в порядке"}</p>
      <p className="crm-m-note">Лид без звонка дольше {slaHours} ч и КП без ответа дольше {followDays} дн. Позже сюда же встанут звонки, SMS и письма по телефону и почте клиента.</p>
      {rows.length ? (
        <ul className="crm-m-rows">
          {rows.map((row) => (
            <li key={`${row.kind}-${row.id}`}>
              <Link className="crm-m-row" href={row.href}>
                <span>
                  {row.client}
                  <small>{row.manager} · {row.reason} · {days(row.days)}</small>
                </span>
                <span className="crm-m-client">{row.sum == null ? "›" : `${money(row.sum)} ›`}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="crm-m-note">Просроченных лидов и КП нет.</p>}
    </MoneyCard>
  );
}

/**
 * «Главная»: the owner watches the money; the manager sees what to do today.
 * The board is in «Проекты», the money in «Деньги», the full tables in «Аналитика».
 */
export default function CrmHomePage() {
  const { data, error, loading, reload } = useCrmData<CrmOverview>("/api/v1/crm-ui/overview?period=week&shift=0");
  const owner = data?.user.role === "owner";
  const profit = useCrmData<CrmAnalytics>("/api/v1/crm-ui/analytics?period=week&shift=0", { enabled: owner });
  const today = useViewerToday();
  return (
    <div className="crm-m-page">
      <PageHeader title="Главная" loading={loading} onReload={() => void reload()}>
        <QuickProjectButton className="rp-create">
          <span className="rp-create-long">+ Создать проект</span>
          <span className="rp-create-short">+ Проект</span>
        </QuickProjectButton>
      </PageHeader>
      <LoadError message={error} />
      {!data && loading ? <LoadingBlock /> : null}
      {data ? (
        <div className={owner ? "crm-m-grid is-home is-owner-home" : "crm-m-grid is-home"}>
          {owner ? (
            <>
              <OwnerFigures data={data} profit={profit.data} />
              {data.ownerHome ? <LeadIntake home={data.ownerHome} /> : null}
              {data.ownerHome ? <Missed rows={data.ownerHome.missed} slaHours={data.ownerHome.leadCallSlaHours} followDays={data.ownerHome.proposalFollowUpDays} /> : null}
              <Installs rows={data.installs} today={today} className="is-ok-card" />
              <OwnerAnalytics />
            </>
          ) : (
            <>
              <Urgent data={data} today={today} />
              <Installs rows={data.installs} today={today} />
              <Figures data={data} />
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
