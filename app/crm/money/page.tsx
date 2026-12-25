"use client";

import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useEffect, useState } from "react";

import { BankFeeds } from "../../../components/bank-feeds";
import { money, moneyExact, plural, wholeRows } from "@/features/crm-shell/format";
import { Bars, MoneyCard, MoneyChip, MoneyTile, PeriodPicker, Segments, dayText, periodWord, projectLink } from "@/features/crm-shell/money-ui";
import { crmMoneyTab, type CrmMoneyTab } from "@/features/crm-shell/nav";
import { useCrmRole } from "@/features/crm-shell/shell";
import type { CrmDebtRow, CrmMoney, CrmPeriodId } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock, PageHeader } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { useViewerToday } from "@/features/crm-shell/use-viewer-today";

import "../three-sections.css";

const TABS: readonly { id: CrmMoneyTab; title: string }[] = [
  { id: "overview", title: "Обзор" },
  { id: "accounts", title: "Счета и карты" },
  { id: "operations", title: "Операции" },
];
const HERE = "/crm/money";
const DEBTS_SHOWN = 8;

/** The finished work without money comes first in red, a planned install says its day. */
function DebtChip({ row, today }: { row: CrmDebtRow; today: string }) {
  const day = (row.done ? row.doneAt : row.installationAt).slice(0, 10);
  if (!day || !today) return row.done ? <MoneyChip tone="bad">работа сделана</MoneyChip> : null;
  const diff = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000);
  if (row.done) {
    return <MoneyChip tone={diff > 0 ? "bad" : "warn"}>{diff > 0 ? `сделано ${diff} ${plural(diff, "день", "дня", "дней")} назад` : "сделано сегодня"}</MoneyChip>;
  }
  if (diff > 0) return <MoneyChip tone="warn">монтаж был {dayText(day)}</MoneyChip>;
  return <MoneyChip tone={diff === 0 ? "warn" : "info"}>{diff === 0 ? "монтаж сегодня" : `монтаж ${dayText(day)}`}</MoneyChip>;
}

function Debts({ debt, today }: { debt: CrmMoney["debt"]; today: string }) {
  const [all, setAll] = useState(false);
  const rows = all ? debt.rows : debt.rows.slice(0, DEBTS_SHOWN);
  return (
    <MoneyCard title="Нам должны" label="Нам должны">
      <span className="crm-m-sum">{money(debt.total)}</span>
      <small>{debt.count} {plural(debt.count, "проект", "проекта", "проектов")} в работе</small>
      {rows.length ? (
        <ul className="crm-m-rows">
          {rows.map((row) => (
            <li key={row.id}>
              <Link className="crm-m-row" href={projectLink(row.id, HERE)}>
                <span>{row.client} <DebtChip row={row} today={today} /></span>
                <span className="crm-m-num">{money(row.debt)} ›</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="crm-m-note">Сейчас никто не должен.</p>}
      {debt.rows.length > DEBTS_SHOWN ? (
        <button type="button" className="crm-m-more" onClick={() => setAll(!all)}>{all ? "Свернуть" : `Показать все ${debt.rows.length}`}</button>
      ) : null}
      {debt.old.count ? (
        <p className="crm-m-note">Отдельно, не в сумме: {debt.old.count} {plural(debt.old.count, "старый проект", "старых проекта", "старых проектов")} на {money(debt.old.total)}: закрытые с остатком и перенесённые из TintWiz без отметки об оплате. Их надо сверить.</p>
      ) : null}
    </MoneyCard>
  );
}

function Income({ income, period }: { income: CrmMoney["income"]; period: CrmPeriodId }) {
  const shown = wholeRows(income.methods.map((row) => row.total), income.total);
  return (
    <MoneyCard title={`Пришло за ${periodWord(period)}`} label="Пришло">
      <span className="crm-m-sum">{money(income.total)}</span>
      <small>{income.count} {plural(income.count, "оплата", "оплаты", "оплат")} от клиентов</small>
      <Bars rows={income.methods.map((row, index) => ({ key: row.label, label: row.label, value: shown[index] }))} />
      {income.undated.count ? <p className="crm-m-note">Ещё {money(income.undated.total)} оплачено без даты, в период это не попало.</p> : null}
    </MoneyCard>
  );
}

function Spent({ data }: { data: CrmMoney }) {
  const bank = data.bank?.connected ? data.bank : null;
  const rows = bank ? bank.spent : data.spentInCrm;
  const total = bank ? bank.spentTotal : rows.reduce((sum, row) => sum + row.total, 0);
  const shown = wholeRows(rows.map((row) => row.total), total);
  const late = bank?.since && bank.since > data.period.start;
  return (
    <MoneyCard title={`Ушло за ${periodWord(data.period.period)}`} chip={<MoneyChip tone={bank ? "good" : "warn"}>{bank ? "из банка" : "из CRM"}</MoneyChip>} label="Ушло">
      <span className="crm-m-sum is-bad">{money(total)}</span>
      <small>{bank ? "Без переводов между своими счетами" : `${data.bank ? "Банк не подключён" : "Банк не ответил"}, показаны расходы из CRM`}</small>
      <Bars tone="bad" rows={rows.map((row, index) => ({ key: row.code, label: row.label, value: shown[index] }))} />
      {late ? <p className="crm-m-note">Операции из банка есть только с {dayText(bank!.since!)}.</p> : null}
    </MoneyCard>
  );
}

function Accounts({ bank }: { bank: CrmMoney["bank"] }) {
  if (!bank?.connected) return null;
  return (
    <MoneyCard title="Счета" chip={<MoneyChip tone={bank.test ? "warn" : "good"}>{bank.test ? "тестовый банк" : "из банка"}</MoneyChip>} label="Счета">
      <div className="crm-m-accounts">
        {bank.accounts.map((account) => (
          <MoneyTile
            key={account.accountId}
            title={`${account.institution} · ${account.name}${account.mask ? ` ••${account.mask}` : ""}`}
            value={account.current == null ? "нет данных" : moneyExact(account.current)}
            tone={account.type === "credit" ? "bad" : undefined}
            note={account.needsLogin ? "нужно снова войти в банк" : account.type === "credit" ? "долг по карте" : undefined}
          />
        ))}
      </div>
    </MoneyCard>
  );
}

function Payroll({ payroll }: { payroll: CrmMoney["payroll"] }) {
  const people = payroll.people.filter((person) => person.due > 0);
  return (
    <MoneyCard title="Зарплата к выплате" label="Зарплата к выплате">
      <span className="crm-m-sum">{money(payroll.total)}</span>
      <small>Текущая неделя и остаток прошлых, как в разделе «Зарплата»</small>
      {people.length ? (
        <ul className="crm-m-rows">
          {people.map((person) => (
            <li key={person.id} className="crm-m-row">
              <span>{person.name}{person.carry ? <small>из них с прошлых недель {money(person.carry)}</small> : null}</span>
              <span className="crm-m-num">{money(person.due)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <Link className="crm-m-more" href="/crm/section/payroll">Открыть зарплату</Link>
    </MoneyCard>
  );
}

function Overview({ data, today }: { data: CrmMoney; today: string }) {
  return (
    <>
      <div className="crm-m-grid is-three">
        <Debts debt={data.debt} today={today} />
        <Income income={data.income} period={data.period.period} />
        <Spent data={data} />
      </div>
      <Accounts bank={data.bank} />
      <Payroll payroll={data.payroll} />
    </>
  );
}

/** «Деньги»: what we have, who owes, what came and what left. The bank feeds and the operations are its tabs. */
export default function CrmMoneyPage() {
  const owner = useCrmRole() === "owner";
  const router = useRouter();
  const tab = crmMoneyTab(useSearchParams().get("tab"));
  const [choice, setChoice] = useState<{ period: CrmPeriodId; shift: number }>({ period: "week", shift: 0 });
  const { data, error, loading, reload } = useCrmData<CrmMoney>(`/api/v1/crm-ui/money?period=${choice.period}&shift=${choice.shift}`, { enabled: owner });
  const today = useViewerToday();

  // The frame (shell.tsx) shows the working CRM's operations under the tabs.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.rpMoneyTab = tab;
    window.dispatchEvent(new Event("rp-crm-money-tab"));
    return () => {
      delete root.dataset.rpMoneyTab;
      window.dispatchEvent(new Event("rp-crm-money-tab"));
    };
  }, [tab]);

  if (!owner) return <PageHeader title="Раздел недоступен" sub="Деньги компании видит только владелец." />;

  const bank = data?.bank?.connected ? data.bank : null;
  return (
    <div className="crm-m-page crm-m-money" data-frame={tab === "operations" ? "1" : undefined}>
      <PageHeader title="Деньги" loading={loading} onReload={() => void reload()} />
      <MoneyCard className="crm-m-tabs">
        <div className="crm-m-top">
          <Segments label="Деньги" items={TABS} value={tab} onChange={(next) => router.replace(next === "overview" ? HERE : `${HERE}?tab=${next}`, { scroll: false })} />
          {tab === "overview" && data ? (
            <div className="crm-m-top-sum">
              <span>На счетах {bank ? <MoneyChip tone={bank.test ? "warn" : "good"}>{bank.test ? "тестовый банк" : "из банка"}</MoneyChip> : null}</span>
              <span className="crm-m-sum">{bank ? moneyExact(bank.cash) : "нет данных"}</span>
            </div>
          ) : null}
        </div>
      </MoneyCard>
      {tab === "overview" ? (
        <>
          <MoneyCard><PeriodPicker view={data?.period} period={choice.period} shift={choice.shift} onChange={setChoice} /></MoneyCard>
          <LoadError message={error} />
          {!data && loading ? <LoadingBlock /> : null}
          {data ? <Overview data={data} today={today} /> : null}
        </>
      ) : null}
      {tab === "accounts" ? <BankFeeds embedded /> : null}
    </div>
  );
}
