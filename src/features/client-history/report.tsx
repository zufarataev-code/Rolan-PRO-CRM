"use client";
import React, { useMemo, useState } from "react";
import { estimate, labels, initial, type Rates, type History, type Order, type Entry } from "./economics";

const dollars = (n?: number | null) =>
  n == null ? "—" : (n / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
const area = (n: number) =>
  n ? (n / 100).toLocaleString("ru-RU", { maximumFractionDigits: 2 }) + " sq ft" : "—";
const total = (ns: (number | null | undefined)[]) => ns.reduce<number>((s, n) => s + (n || 0), 0);
const clientsUrl = "/crm/clients";
const sumKnown = (ns: (number | null)[]) => (ns.some((n) => n != null) ? total(ns) : null);
const tag = (k: string) => (k === "repeat" ? "Повторные" : k === "check" ? "Проверить" : "Прочие");
const metric = (l: string, v: string | number, unit: string) => (
  <div key={l}>
    <small>{l}</small>
    <strong>{v}</strong>
    <small>{unit}</small>
  </div>
);
const displayDay = (s: string) => (s ? s.split("-").reverse().join(".") : "—");
function receiptUrl(url: string | undefined) {
  return url?.startsWith("https://mail.google.com/") ? url : undefined;
}
const tabs = ["Клиенты", "Заказы", "Реклама", "Правила расчёта"];
export function HistoryReport({
  data,
  crmRoot = "",
  contact = "",
}: {
  data: History;
  crmRoot?: string;
  contact?: string;
}) {
  const selected = Object.hasOwn(data.clients, contact) ? contact : "";
  const start = useMemo(() => data.rows.reduce((min, x) => (x.date < min ? x.date : min), data.asOf), [data]);
  const [tab, setTab] = useState(selected ? 1 : 0),
    [query, search] = useState(""),
    [segment, setSegment] = useState("repeat"),
    [person, select] = useState(selected),
    [scope, filter] = useState(selected ? "all" : "area"),
    [rates, change] = useState<Rates>(initial),
    [sort, order] = useState("paid"),
    [platform, choose] = useState("");
  const [film, byFilm] = useState(""),
    [year, period] = useState("");
  const [crews, setCrews] = useState<Record<string, number>>({});
  const rows = useMemo(
    () =>
      data.rows.map((o) => {
        const crew = crews[o.id] ?? rates.crew;
        return { ...o, crew, ...estimate(o, { ...rates, crew }) };
      }),
    [data, rates, crews],
  );
  const byPerson = useMemo(() => {
    const m = new Map<string, typeof rows>();
    rows.forEach((o) => {
      if (!m.has(o.c)) m.set(o.c, []);
      m.get(o.c)!.push(o);
    });
    return Object.values(data.clients).map((p) => {
      const list = m.get(p.id) || [],
        calc = list.filter((o) => o.ready);
      return {
        ...p,
        list,
        n: list.length,
        paid: sumKnown(list.map((o) => o.paid)),
        calc,
        area: total(list.map((o) => o.area)),
        last: list[0]?.date || "",
        before: sumKnown(calc.map((o) => o.gross)),
        after: sumKnown(calc.map((o) => o.margin)),
      };
    });
  }, [data, rows]);
  const match = (s: string) => s.toLowerCase().includes(query.trim().toLowerCase());
  const who = (o: Order) => data.clients[o.c];
  const name = (o: Order) => [who(o).company, who(o).name].filter(Boolean).join(" · ");
  const visible = byPerson
    .filter(
      (p) =>
        (!segment || p.segment === segment) &&
        (!query || match(p.name + " " + p.company + " " + p.list.map((o) => o.loc + " " + o.po).join(" "))),
    )
    .sort((a, b) =>
      sort === "n"
        ? b.n - a.n
        : sort === "alpha"
          ? a.name.localeCompare(b.name)
          : (b.paid ?? -1) - (a.paid ?? -1),
    );
  const maxPaid = Math.max(1, ...visible.map((x) => x.paid || 0));
  const show = rows.filter(
    (o) =>
      (!person || person === o.c) &&
      (!year || o.date.startsWith(year)) &&
      (!film || o.lines.some((l) => l.k === film)) &&
      (!query || match([o.po, o.loc, name(o), o.id, ...o.lines.flatMap((l) => l.models)].join(" "))) &&
      (scope === "all" ||
        (scope === "area" && o.area > 0) ||
        (scope === "done" && o.status === "Paid in Full") ||
        (scope === "review" && o.area > 0 && (o.flags.length > 0 || o.direct == null)) ||
        (scope === "ready" && o.ready) ||
        (scope === "none" && !o.area) ||
        (scope === "price" && o.direct != null)),
  );
  const good = show.filter((o) => o.ready);
  const open = (id: string) => {
    select(id);
    filter("all");
    period("");
    byFilm("");
    search("");
    setTab(1);
  };
  const go = (i: number) => {
    setTab(i);
    search("");
    select("");
    period("");
    byFilm("");
    filter("area");
  };
  const getPm = (s: string) => (s ? data.clients[s] : null);
  const sel = getPm(person);
  const rateField = (k: "mil8" | "mil14" | "manager", text: string) => (
    <label>
      {text}
      <input
        type="number"
        min="0"
        step={0.01}
        max={k === "manager" ? 100 : 999}
        value={rates[k] == null ? "" : rates[k]! / (k === "manager" ? 1 : 100)}
        placeholder="Не задано"
        onChange={(e) => {
          const x = e.target.value;
          change({
            ...rates,
            [k]:
              x === ""
                ? k === "mil8"
                  ? 80
                  : null
                : Math.round(Math.max(0, Math.min(Number(x), k === "manager" ? 100 : 999)) * 100) /
                  (k === "manager" ? 100 : 1),
          });
        }}
      />
    </label>
  );
  const labelId = sel ? [sel.company, sel.name].filter(Boolean).join(" · ") : "";
  return (
    <div className="rph">
      <header>
        <div>
          <small>ROLAN PRO　/　АНАЛИТИКА ВЛАДЕЛЬЦА</small>
          <h1>Клиенты и экономика заказов</h1>
          <p>
            TintWiz　·　{displayDay(start)} – {displayDay(data.asOf)}　·　USD
          </p>
        </div>
        <a href={crmRoot + clientsUrl} target="_blank" rel="noreferrer">
          Клиенты в CRM ↗
        </a>
      </header>
      <nav>
        {tabs.map((s, i) => (
          <button key={s} aria-pressed={i === tab} onClick={() => go(i)}>
            {s}
          </button>
        ))}
      </nav>
      {tab !== 2 && (
        <details className="params" open={tab === 3}>
          <summary>
            Условия расчёта · Smart × {rates.crew} чел.
            {Object.keys(crews).length > 0 ? " · отдельно по заказам " + Object.keys(crews).length : ""} ·{" "}
            {rates.manager == null ? "комиссия не задана" : "комиссия " + rates.manager + "%"}
          </summary>
          <div className="tools">
            <label>
              Монтажников Smart
              <select value={rates.crew} onChange={(e) => change({ ...rates, crew: +e.target.value })}>
                {[1, 2, 3, 4].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            {rateField("manager", "Комиссия, %")}
            <label>
              База комиссии
              <select
                value={rates.base}
                onChange={(e) => change({ ...rates, base: e.target.value as Rates["base"] })}
              >
                <option value="sale">Сумма заказа</option>
                <option value="margin">Положительный остаток</option>
              </select>
            </label>
            {rateField("mil8", "8 mil, $/sq ft")}
            {rateField("mil14", "14 mil, $/sq ft")}
            <button
              onClick={() => {
                change(initial);
                setCrews({});
              }}
            >
              Сбросить
            </button>
          </div>
          <p>
            Это размер бригады по умолчанию. Для отдельного заказа его можно изменить в строке Smart. Минимум
            каждому $400. Изменения видны только здесь, до закрытия отчёта. Зарплата и расходы в CRM не
            меняются.
          </p>
        </details>
      )}
      {tab === 0 && (
        <>
          <div className="tools">
            <input
              aria-label="Найти клиента"
              type="search"
              value={query}
              placeholder="Имя, компания, адрес или PO"
              onChange={(e) => search(e.target.value)}
            />
            <select aria-label="Группа клиентов" value={segment} onChange={(e) => setSegment(e.target.value)}>
              <option value="repeat">Повторные</option>
              <option value="check">Проверить</option>
              <option value="">Все клиенты с проектами</option>
            </select>
            <select aria-label="Сортировка" value={sort} onChange={(e) => order(e.target.value)}>
              <option value="paid">По оплате</option>
              <option value="n">По числу записей</option>
              <option value="alpha">По имени</option>
            </select>
          </div>
          <section>
            {metric("Клиентов", visible.length, "По выбранным условиям")}
            {metric("Заказов закрыто", total(visible.map((p) => p.closed)), "Разные PO и объекты")}
            {metric("Оплаты в TintWiz", dollars(sumKnown(visible.map((p) => p.paid))), "Включая частичные")}
            {metric("Карточки CRM", visible.filter((v) => v.crm).length, "Совпадение контактов")}
          </section>
          <p>
            Выберите имя, чтобы открыть все записи клиента. В колонке «Остаток» учитываются только оплаченные
            заказы с полным расчётом без пометок. Охват указан рядом. Выручка из CRM повторно не прибавляется.
          </p>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Компания и контакт</th>
                  <th>Записей</th>
                  <th>Закрыто</th>
                  <th>Оплачено по счетам</th>
                  <th>Остаток {rates.manager == null ? "до комиссии" : "после комиссии"}</th>
                  <th>В расчёте</th>
                  <th>Карточка CRM</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <button className="link" onClick={() => open(p.id)}>
                        {p.company || p.name} ↗
                      </button>
                      <small>
                        {p.company ? p.name + " · " : ""}
                        {tag(p.segment)}
                      </small>
                    </td>
                    <td>{p.n}</td>
                    <td>{p.closed}</td>
                    <td>
                      <b>{dollars(p.paid)}</b>
                      <meter min={0} max={maxPaid} value={p.paid || 0} />
                    </td>
                    <td>{dollars(rates.manager == null ? p.before : p.after)}</td>
                    <td>
                      {p.calc.length} из {p.list.filter((x) => x.status === "Paid in Full").length}
                    </td>
                    <td>{p.created ? "Добавлена" : p.crm ? "Найдена" : "Сверить"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!visible.length && <p>Нет совпадений. Очистите поиск или смените группу клиентов.</p>}
        </>
      )}
      {tab === 1 && (
        <>
          {sel && (
            <h2>
              <button onClick={() => go(0)}>← Клиенты</button>　{labelId}
            </h2>
          )}
          <div className="tools">
            <input
              aria-label="Поиск по заказам"
              type="search"
              value={query}
              placeholder="PO, клиент, адрес, модель"
              onChange={(e) => search(e.target.value)}
            />
            <select aria-label="Статус заказа" value={scope} onChange={(e) => filter(e.target.value)}>
              {Object.entries({
                area: "С площадью",
                done: "Paid in Full",
                review: "Проверить расчёт",
                ready: "Включены в остаток",
                price: "Затраты рассчитаны",
                none: "Без площади",
                all: "Все записи",
              }).map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
            </select>
            <select aria-label="Вид плёнки" value={film} onChange={(e) => byFilm(e.target.value)}>
              <option value="">Все плёнки</option>
              {Object.entries(labels).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select aria-label="Год создания" value={year} onChange={(e) => period(e.target.value)}>
              <option value="">Все годы</option>
              {Array.from(new Set(rows.map((o) => o.date.slice(0, 4))))
                .sort()
                .reverse()
                .map((v) => (
                  <option key={v}>{v}</option>
                ))}
            </select>
          </div>
          <section>
            {metric("Записей", show.length, "По дате создания")}
            {metric("Оплачено в TintWiz", dollars(sumKnown(show.map((o) => o.paid))), "Все выбранные счета")}
            {metric(
              "Расчёт доступен",
              show.filter((o) => o.direct != null).length,
              "Включая предварительный",
            )}
            {metric(
              "Остаток " + (rates.manager == null ? "до комиссии" : "после комиссии"),
              dollars(sumKnown(good.map((o) => (rates.manager == null ? o.gross : o.margin)))),
              "Без пометок · " + good.length + " записей",
            )}
          </section>
          <p>
            Откройте строку для разбивки. Даты в списке относятся к созданию проекта. Затраты рассчитаны по
            площади стекла. Без подтверждения монтажа это только смета. Тире означает, что нет надёжного
            значения.
          </p>
          {show.map((o) => (
            <details key={o.id} className="order">
              <summary>
                <span>
                  <b>{o.po}</b>
                  <small>
                    {displayDay(o.date)} · {o.status}
                  </small>
                </span>
                <span>
                  {name(o)}
                  <small>
                    {o.lines.map((l) => labels[l.k]).join(" + ") || "Без площади"} · {area(o.area)}
                  </small>
                </span>
                <span>
                  {dollars(o.paid)}
                  <small>оплачено</small>
                </span>
                <span>
                  {dollars(o.direct)}
                  <small>затраты · расчёт</small>
                </span>
                <span className={o.ready ? "yes" : "note"}>
                  {o.ready ? "В расчёте" : o.flags.length ? "Проверить" : "Предварительно"}
                </span>
              </summary>
              <article>
                <p>
                  {o.loc || "Адрес не указан"} · Стёкол в проекте {o.panes || "—"} · Первый монтаж в графике{" "}
                  {displayDay(o.day)} · Исполнители в TintWiz — {o.installers || "не указаны"}
                </p>
                {o.smartArea > 0 && (
                  <>
                    <div className="tools">
                      <label>
                        Монтажников Smart в этом заказе
                        <select
                          value={crews[o.id] ?? ""}
                          onChange={(e) => {
                            const next = { ...crews };
                            if (e.target.value) next[o.id] = Number(e.target.value);
                            else delete next[o.id];
                            setCrews(next);
                          }}
                        >
                          <option value="">По умолчанию · {rates.crew}</option>
                          {[1, 2, 3, 4].map((n) => (
                            <option key={n}>{n}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <p>
                      <b>Smart × {o.crew} чел.</b>　Сдельно {dollars(o.smartArea * 5)} · доплата до минимума{" "}
                      {dollars(o.supplement)} · монтаж Smart на человека ≈{" "}
                      {dollars(Math.max(40000, Math.round((o.smartArea * 5) / o.crew)))}. Расчёт при равном
                      делении.
                    </p>
                  </>
                )}
                {o.lines.map((l) => (
                  <p key={l.k}>
                    <b>{labels[l.k]}</b>　{area(l.a)}　·　стёкол {l.n || "?"} ·{" "}
                    {l.src || "нет данных о плёнке"} {l.models.join(", ")}
                  </p>
                ))}
                {o.hint && (
                  <p>
                    Признаки из заметок, услуг и КП —{" "}
                    {o.hint
                      .split(", ")
                      .map((k) => labels[k as keyof typeof labels])
                      .join(", ")}
                  </p>
                )}
                <div className="parts">
                  {[
                    ["Счёт " + o.inv, o.bill],
                    ["Цена в проекте", o.price],
                    ["Оплачено в CRM", o.crmPaid],
                    ["Плёнка", o.film],
                    ["Монтаж по ставке", o.piece],
                    ["Доплата до минимума", o.supplement],
                    ["Монтаж всего", o.work],
                    ...(o.smartArea
                      ? [
                          ["Силикон", o.silicone],
                          ["Электрика и блок", o.power],
                          ["Зоны × " + o.zones, o.connection],
                        ]
                      : []),
                    ["Прямые затраты", o.direct],
                    ["До комиссии", o.gross],
                    ["Комиссия", o.fee],
                    ["После комиссии", o.margin],
                  ].map(([l, v]) => (
                    <div key={String(l)}>
                      <small>{l}</small>
                      <b>{dollars(v as number | null)}</b>
                    </div>
                  ))}
                </div>
                {o.flags.length > 0 && <p className="note">{o.flags.join(" · ")}</p>}
                <small>
                  TintWiz {o.id}　{o.invoice ? "Счёт " + o.invoice : ""}
                </small>
                {o.internal && (
                  <a
                    href={"https://app.tintwiz.com/app/projects/" + encodeURIComponent(o.internal)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Открыть TintWiz ↗　
                  </a>
                )}
                {o.crm && (
                  <a
                    href={crmRoot + "/crm/projects/" + encodeURIComponent(o.crm)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Проект CRM ↗
                  </a>
                )}
              </article>
            </details>
          ))}
          {!show.length && <p>Нет заказов по выбранным условиям.</p>}
        </>
      )}
      {tab === 2 && <Advertising data={data} platform={platform} choose={choose} />}
      {tab === 3 && (
        <article>
          <h2>Как читать отчёт</h2>
          <p>
            Источник — выгрузки TintWiz за всё время. В отчёте {data.rows.length} записей,{" "}
            {Object.keys(data.clients).length} контактов с проектами и{" "}
            {data.rows.filter((x) => x.invoice).length} счетов. Подтверждённые суммы здесь означают записи в
            поле payments счёта TintWiz. Деньги на счёт в банке могли прийти в другую дату.
          </p>
          <p>
            Повторный клиент имеет минимум два заказа Paid in Full с разным номером или адресом. Суффиксы (1)
            и (2) у одного PO и адреса считаются этапами. Без номера используется код проекта. В проверке
            остаются возможные этапы одного заказа, частичные платежи и записи о назначенных монтажах. Каждая
            сумма счёта учтена по одному invoice ID. Контакты с общими реквизитами не объединяются
            автоматически.
          </p>
          <p>
            Источники плёнки по убыванию приоритета — модель у окна, заголовок группы замеров в счёте, первая
            заметка проекта и комментарии в выгрузке, услуга или тег, модель из принятого предложения. Полная
            переписка и все вкладки проектов вручную не проверялись. При наличии разбивки смешанные работы
            разделены по площади. Несовпадения требуют сверки. Указан метраж стекла, без припуска на раскрой.
            Для проектов без площади затраты не начисляются.
          </p>
          <h2>Ставки за sq ft</h2>
          <p>
            Солнцезащитная и декоративная — материал $1, монтаж $2.50. Защитная — монтаж $3, материал 8 mil по
            выбранной ставке, 12 mil по $2. Остальные толщины требуют уточнения. На обычный заказ до 100 sq ft
            минимум за монтаж $200 на всю бригаду.
          </p>
          <p>
            Smart — $7 материал, $5 монтаж с доплатой до $400 на человека при равном распределении, $1
            силикон, $300 один комплект электрики с блоком, $25 за стекло. В смешанном заказе минимум Smart
            применяется к его части, обычная часть считается по ставке без второго минимума. Ориентир $2 000
            не меняет цену в счёте. При неизвестной численности сравните сценарии для одного и двух
            монтажников.
          </p>
          <p>
            Если исполнители в карточке указаны общим именем, их точное количество неизвестно. Сравнение с CRM
            приведено по контакту и PO, без повторного сложения сумм.
          </p>
          <p>
            Остаток равен сумме счёта или цене проекта за вычетом прямых затрат и выбранной комиссии. В
            сводный остаток попадают только полные оплаты без пометок. Налоги в сумме счёта не отделены.
            Реклама, зарплаты на окладе, прочие постоянные расходы, дополнительные работы и поправки на
            сложность требуют отдельной сверки. Это предварительный управленческий расчёт.
          </p>
        </article>
      )}
      <footer>Rolan PRO　·　Конфиденциально　·　Срез на {displayDay(data.asOf)}</footer>
    </div>
  );
}
function Advertising({
  data,
  platform,
  choose,
}: {
  data: History;
  platform: string;
  choose: (s: string) => void;
}) {
  const channels = Array.from(new Set([...data.receipts, ...data.bank].map((x) => x.channel)));
  const include = (x: Entry) =>
    !platform
      ? !x.agency
      : platform === "all"
        ? true
        : platform === "meta"
          ? x.channel.startsWith("Meta")
          : x.channel === platform;
  const bank = data.bank.filter((x) => include(x));
  const receipts = data.receipts.filter(include);
  const monthly = (arr: Entry[], m: string) =>
    sumKnown(arr.filter((x) => x.date.startsWith(m)).map((x) => x.cents));
  const months = Array.from(new Set([...bank, ...receipts].map((x) => x.date.slice(0, 7))))
    .sort()
    .reverse();
  return (
    <>
      <div className="tools">
        <select aria-label="Площадка" value={platform} onChange={(e) => choose(e.target.value)}>
          <option value="">Реклама без агентства</option>
          <option value="meta">Meta · оба кабинета</option>
          <option value="all">Все платежи с агентством</option>
          {channels.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>
      <section>
        {metric("Банк и PayPal", dollars(monthly(bank, "")), bank.length + " операций")}
        {metric("Квитанции", dollars(monthly(receipts, "")), receipts.length + " уникальных документов")}
        {metric("Совпадения", bank.filter((x) => x.receipt).length, "Сумма и близкие даты")}
      </section>
      <p>
        Два независимых источника пересекаются. Не складывайте колонки. Это платежи, расход на показы и
        стоимость лида из них не определяются. В строках Meta по банку могут быть другие аккаунты. Раскройте
        месяц для проверки квитанций.
      </p>
      {months.map((m) => (
        <details className="order" key={m}>
          <summary>
            <b>{m}</b>
            <span>
              {dollars(monthly(bank, m))}
              <small>Банк и PayPal</small>
            </span>
            <span>
              {dollars(monthly(receipts, m))}
              <small>Квитанции</small>
            </span>
          </summary>
          <article>
            {[...bank, ...receipts]
              .filter((x) => x.date.startsWith(m))
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((x, i) => (
                <p key={i}>
                  {displayDay(x.date)}　{x.channel}　<b>{dollars(x.cents)}</b>　{x.source || "Квитанция"}{" "}
                  {x.paypal ? "· также PayPal" : ""}
                  {x.receipt ? " · возможное совпадение с квитанцией " + displayDay(x.receipt) : ""}{" "}
                  {receiptUrl(x.link) && (
                    <a href={receiptUrl(x.link)} target="_blank" rel="noreferrer">
                      Письмо ↗
                    </a>
                  )}
                </p>
              ))}
          </article>
        </details>
      ))}
      <p>
        Сверено по сумме, платформе и дате списания от −1 до +5 дней, один к одному. Повторные подключения
        BMO, погашение PayPal картой и комиссии за овердрафт исключены. Для Meta использована дата письма в
        Калифорнии, для Google — дата платежа. Личные квитанции не включены. Для старого кабинета Meta
        автоматическая привязка к банку не выполнялась. Платежи агентству показаны отдельно, состав услуг
        требует подтверждения.
      </p>
    </>
  );
}
