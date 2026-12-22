import Link from "next/link";
import { redirect } from "next/navigation";
import { bankOverview } from "@/features/bank/service";
import { financeCloseReadiness } from "@/features/bank/finance-close";
import { getAppSession } from "@/lib/auth/app-session";
import { ROLE_CODES } from "@/lib/auth/constants";

export const dynamic = "force-dynamic";

const status = {
  ready: "Данные недавно обновлены",
  missing: "Не найдено подключение со счётом",
  stale: "Нужно обновить операции",
  duplicate: "Есть повторное подключение счёта; не суммируем",
  connection: "Нужно проверить подключение",
} as const;

export default async function FinancialAgentPage() {
  const session = await getAppSession();
  if (!session) redirect("/login");
  if (session.preview || !session.roles.includes(ROLE_CODES.OWNER)) redirect("/crm");
  const overview = await bankOverview({ reviewOnly: true, limit: 200 });
  const data = financeCloseReadiness(overview, Date.now());
  const categoryNames = new Map<string, string>(overview.categories.map(x => [x.code, x.label]));
  const formatAmount = (amount: number, currency: string) => new Intl.NumberFormat("en-US",{style:"currency",currency:/^[A-Z]{3}$/.test(currency)?currency:"USD"}).format(Math.abs(amount));
  return (
    <main className="mx-auto grid max-w-4xl gap-5 px-4 py-5">
      <header className="grid gap-2">
        <p><Link href="/crm/bank" className="underline">Счета и карты</Link></p>
        <h1 className="text-2xl font-semibold">Финансовый агент</h1>
        <p>Подготовка ежедневной банковской сверки. Без переводов, новых проводок и изменения категорий без подтверждения.</p>
      </header>
      <section className="rounded-xl border p-4">
        <h2 className="font-semibold">Источники</h2>
        <ul className="mt-2 space-y-1">{data.sources.map(source => <li key={source.name}><strong>{source.name}:</strong> {status[source.issue]}</li>)}</ul>
        {data.isPartial && <p className="mt-2">Данные неполные. Не используйте этот список как итог движения денег или прибыли.</p>}
      </section>
      <section className="rounded-xl border p-4">
        <h2 className="font-semibold">На совместный разбор</h2>
        {data.review.length ? <ul className="mt-2 divide-y">{data.review.map(tx => (
          <li className="grid gap-1 break-words py-2" key={tx.transactionId}>
            <span>{tx.date} · {tx.description} · {tx.amount < 0 ? "Поступление" : "Списание"} {formatAmount(tx.amount,tx.currency)}</span>
            <span>{tx.accountLabel} · {tx.category ? (categoryNames.get(tx.category) ?? "Проверить категорию") : "Нужна категория"}</span>
          </li>
        ))}</ul> : <p className="mt-2">В доступной выборке нет проверяемых строк. Это не значит, что все операции разобраны.</p>}
        <p className="mt-2"><Link className="underline" href="/crm/bank">Открыть операции и подтвердить категории</Link></p>
      </section>
      <section className="rounded-xl border p-4">
        <h2 className="font-semibold">Закрытие и налоги</h2>
        <p className="mt-2">Суммы переводов и выплат не подменяют выручку и прибыль. Налоговый резерв по проекту не является суммой к уплате. Для расчёта нужны подтверждённый налоговый режим, данные закрытого периода и уже уплаченные авансы.</p>
        <p className="mt-2"><Link href="/owner/finance" className="underline">Проекты, оплаты и оценка прибыли</Link></p>
      </section>
    </main>
  );
}
