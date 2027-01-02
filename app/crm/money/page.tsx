"use client";

import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useEffect, useState } from "react";

import { BankFeeds } from "../../../components/bank-feeds";
import { money, moneyExact, plural, wholeRows } from "@/features/crm-shell/format";
import { Bars, MoneyCard, MoneyChip, MoneyTile, Segments, dayText, periodWord, projectLink } from "@/features/crm-shell/money-ui";
import { crmMoneyTab, type CrmMoneyTab } from "@/features/crm-shell/nav";
import { PeriodBar } from "@/features/crm-shell/period-bar";
import { useCrmPeriod } from "@/features/crm-shell/period-filter";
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
const NO_ROWS: never[] = [];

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
  const { finished, future, review } = debt.balances;
  const group = (done: boolean) => {
    const entries = debt.rows.filter(row => row.done === done);
    return <ul className="crm-m-rows">
      {(all ? entries : entries.slice(0, DEBTS_SHOWN)).map(row => <li key={row.id}>
        <Link className="crm-m-row" href={projectLink(row.id, HERE)}>
          <span>{row.client} <DebtChip row={row} today={today} />
            <small>{row.number} · {row.source} · {moneyExact(row.sum)} − {moneyExact(row.paid)}</small>
          </span>
          <span className="crm-m-num">{moneyExact(row.debt)} ›</span>
        </Link>
      </li>)}
    </ul>;
  };
  return (
    <MoneyCard title="Нам должны · работы завершены" label="Нам должны">
      <span className="crm-m-sum">{moneyExact(finished.total)}</span>
      <small>По записям CRM · {finished.count} {plural(finished.count, "проект", "проекта", "проектов")}</small>
      {group(true)}
      <h3>Будущие доплаты · {future.count}</h3>
      <span className="crm-m-sum">{moneyExact(future.total)}</span>
      <small>Сумма {moneyExact(future.price)} · получено {moneyExact(future.received)} · работы ещё не завершены</small>
      {group(false)}
      {Math.max(future.count,finished.count) > DEBTS_SHOWN && <button type="button" className="crm-m-more" onClick={() => setAll(!all)}>{all ? "Свернуть" : `Показать все ${debt.rows.length}`}</button>}
      {review.length > 0 && <details><summary>Проверить договоры и платежи · {review.length}</summary>
        {review.map(item => <Link className="crm-m-row" key={item.id} href={projectLink(item.id, HERE)}>{item.client} · {item.number} — {item.reason}</Link>)}
      </details>}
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
      <small>{bank ? "Проведённые операции без переводов между своими счетами" : `${data.bank ? "Банк не подключён" : "Банк не ответил"}, показаны расходы из CRM`}</small>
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
            value={account.type === "depository" ? account.available == null || account.needsLogin ? "нет данных" : moneyExact(account.available) : account.current == null ? "нет данных" : moneyExact(account.current)}
            tone={account.type === "credit" ? "bad" : undefined}
            note={account.needsLogin ? "нужно снова войти в банк" : account.type === "credit" ? "долг по карте" : account.type === "depository" ? `Доступно · по проводкам ${account.current == null ? "нет данных" : moneyExact(account.current)}` : undefined}
          />
        ))}
      </div>
    </MoneyCard>
  );
}

function Payroll({ payroll }: { payroll: CrmMoney["payroll"] }) {
  const people = payroll.people.filter((person) => person.due > 0);
  return (
    <MoneyCard title="Зарплата к выплате · расчёт CRM" label="Зарплата к выплате">
      <span className="crm-m-sum">{moneyExact(payroll.total)}</span>
      <small>Неделя {payroll.start} — {payroll.end}. Сверьте выплаты с банком</small>
      {people.length ? (
        <ul className="crm-m-rows">
          {people.map((person) => (
            <li key={person.id} className="crm-m-row">
              <span>{person.name}<small>С прошлых недель {moneyExact(person.carry)} · начислено {moneyExact(person.accrued)} · выплачено {moneyExact(person.paid)}</small></span>
              <span className="crm-m-num">{moneyExact(person.due)}</span>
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
  const { choice, setChoice } = useCrmPeriod("money", NO_ROWS, () => null, { unit: "week", offset: 0 });
  const { data, error, loading, reload } = useCrmData<CrmMoney>(`/api/v1/crm-ui/money?period=${choice.unit}&shift=${choice.offset}`, { enabled: owner });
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
              <span>На счетах · доступно {bank ? <MoneyChip tone={bank.test ? "warn" : "good"}>{bank.test ? "тестовый банк" : "из банка"}</MoneyChip> : null}</span>
              <span className="crm-m-sum">{bank?.availableCash == null ? "нет данных" : moneyExact(bank.availableCash)}</span>
              {bank && <small>По проводкам {moneyExact(bank.cash)}</small>}
            </div>
          ) : null}
        </div>
      </MoneyCard>
      {tab === "overview" ? (
        <>
          <MoneyCard><PeriodBar value={choice} onChange={setChoice} /></MoneyCard>
          <LoadError message={error} />
          {!data && loading ? <LoadingBlock /> : null}
          {data ? <Overview data={data} today={today} /> : null}
        </>
      ) : null}
      {tab === "accounts" ? <BankFeeds embedded /> : null}
    </div>
  );
}
