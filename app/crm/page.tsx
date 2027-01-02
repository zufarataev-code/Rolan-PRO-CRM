"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";

import { money, moneyExact, plural } from "@/features/crm-shell/format";
import { MoneyCard, MoneyChip, MoneyTile, projectLink, weekText } from "@/features/crm-shell/money-ui";
import { QuickProjectButton } from "@/features/crm-shell/quick-project-button";
import type { CrmOverview, CrmUrgentRow } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock, PageHeader } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { useViewerToday } from "@/features/crm-shell/use-viewer-today";
import { useCrmRole } from "@/features/crm-shell/shell";
import { OwnerHome } from "@/features/crm-shell/owner-home-view";

import "./three-sections.css";

const HOME = "/crm";
const pad = (value: number) => String(value).padStart(2, "0");
const dayKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const days = (count: number) => `${count} ${plural(count, "день", "дня", "дней")}`;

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

function Installs({ rows, today }: { rows: CrmOverview["installs"]; today: string }) {
  return (
    <MoneyCard title="Монтажи на 7 дней" className="is-installs" label="Монтажи на 7 дней">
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
  const count = data.balances?.finished.count ?? 0;
  const owed = <MoneyTile title="Клиенты должны · работы завершены" value={data.balances ? moneyExact(data.balances.finished.total) : "нет данных"} note={`${count} ${plural(count, "проект", "проекта", "проектов")}`} href={owner ? "/crm/money" : "/crm/projects"} />;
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
          title="На счетах · доступно"
          value={bank?.availableCash == null ? "нет данных" : moneyExact(bank.availableCash)}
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
 * «Главная»: what to do today and the four figures. The board and the orders without a measurement are in «Проекты»,
 * the money in «Деньги», the tables in «Аналитика» (owner, 2026-12-25).
 */
export default function CrmHomePage() {
  const role = useCrmRole();
  if (role === "installer" || role === "measurer") return null;
  return <OfficeHomePage />;
}

function OfficeHomePage() {
  const [revision, refresh] = useState(0);
  const { data, error, loading, reload } = useCrmData<CrmOverview>("/api/v1/crm-ui/overview?period=week&shift=0");
  const today = useViewerToday();
  const owner = data?.user.role === "owner";
  return (
    <div className="crm-m-page">
      <PageHeader title={owner ? "Пульт владельца" : "Главная"} loading={loading} onReload={() => { void reload(); if (owner) refresh(value => value+1); }}>
        <QuickProjectButton className="rp-create">
          <span className="rp-create-long">+ Создать проект</span>
          <span className="rp-create-short">+ Проект</span>
        </QuickProjectButton>
      </PageHeader>
      <LoadError message={error} />
      {!data && loading ? <LoadingBlock /> : null}
      {data && owner ? <OwnerHome key={revision} /> : null}
      {data && !owner ? (
        <div className="crm-m-grid is-home">
          <Urgent data={data} today={today} />
          <Installs rows={data.installs} today={today} />
          <Figures data={data} />
        </div>
      ) : null}
    </div>
  );
}
