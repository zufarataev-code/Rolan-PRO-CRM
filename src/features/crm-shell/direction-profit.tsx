import type { CrmDirectionMargin } from "./types";
import { moneyExact } from "./format";

/** Shared actual project-period PSS detail, not company-wide net income. */
export function DirectionProfit({ rows }: { rows?: CrmDirectionMargin[] }) {
  if (!rows?.length) return <p className="crm-m-note">Нет завершённых объектов за выбранный период.</p>;
  return <section aria-label="Валовая прибыль по направлениям" data-direction-profit>
    <div className="crm-m-scroll crm-direction-profit-scroll">
      <table className="crm-m-table crm-direction-profit-table" aria-label="Валовая прибыль по направлениям">
        <thead><tr><th>Направление</th><th>Объекты</th><th>Выручка</th><th>Плёнка</th><th>Монтаж</th><th>Менеджер</th><th>Прочие</th><th>Прямые затраты</th><th>Валовая прибыль</th><th>Маржа</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.key}><th scope="row">{row.title}{row.incomplete ? <small> · {row.incomplete} на сверке</small> : null}</th><td data-label="Объекты">{row.count}</td><td data-label="Выручка">{moneyExact(row.revenue)}</td><td data-label="Плёнка">{moneyExact(row.film)}</td><td data-label="Монтаж">{moneyExact(row.installers)}</td><td data-label="Менеджер">{moneyExact(row.manager)}</td><td data-label="Прочие">{moneyExact(row.otherDirect)}</td><td data-label="Прямые затраты">{moneyExact(row.direct)}</td><td data-label="Валовая прибыль">{moneyExact(row.gross)}</td><td data-label="Маржа">{row.marginPct == null ? "—" : `${row.marginPct}%`}</td></tr>)}</tbody>
      </table>
    </div>
    <p className="crm-m-note">ПСС завершённых объектов до рекламы, общих расходов и резерва. Смешанные проекты не распределены произвольно; недостающие данные отмечены.</p>
  </section>;
}
