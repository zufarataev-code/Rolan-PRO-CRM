"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { dateTime, money } from "@/features/crm-shell/format";
import type { CrmFilmStock, CrmInventory, CrmLastMove, CrmPurchaseRow, CrmSupplyStock, CrmToolRow } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock, PageHeader, Pill } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { runInWorkingCrm } from "@/features/crm-shell/working-frame";
import { CrmPeriodFilter, useCrmPeriod } from "@/features/crm-shell/period-filter";
import { cn } from "@/lib/utils";

import "./inventory.css";

const LEGACY = "/crm/section/inventory";

type Tab = "overview" | "film" | "supplies" | "tools" | "purchases" | "movements";
type StockFilter = "all" | "low" | "out";
type SortDir = "asc" | "desc";

const TABS: Array<[Tab, string]> = [
  ["overview", "Обзор"],
  ["film", "Плёнка"],
  ["supplies", "Расходники"],
  ["tools", "Инструмент"],
  ["purchases", "Закупки"],
  ["movements", "Движения"],
];

const qty = (value: number) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(value);

const PURCHASE_TONE: Record<CrmPurchaseRow["status"], "muted" | "warn" | "info" | "ok"> = {
  draft: "muted",
  requested: "warn",
  approved: "info",
  invoice_received: "warn",
  owner_decision: "warn",
  paid: "info",
  ordered: "info",
  received: "ok",
  cancelled: "muted",
};

type StockRow = {
  id: string;
  kind: "film" | "supply";
  name: string;
  category: string;
  brandSeries: string;
  sku: string;
  rollWidths: string;
  onHand: string;
  onHandN: number;
  reserved: string;
  reservedN: number;
  available: string;
  availableN: number;
  min: string;
  minN: number;
  status: "ok" | "low" | "out";
  lastMove: string;
  lastMoveAt: string;
  value: number;
  film?: CrmFilmStock;
};

function filmStatus(film: CrmFilmStock): StockRow["status"] {
  if (film.lengthM <= 0) return "out";
  if (film.status === "critical" || film.status === "reorder") return "low";
  return "ok";
}

function supplyStatus(supply: CrmSupplyStock): StockRow["status"] {
  if (supply.status === "critical" || supply.qty <= 0) return "out";
  if (supply.status === "low") return "low";
  return "ok";
}

function moveLabel(move: CrmLastMove) {
  if (!move) return "—";
  const when = new Date(move.at);
  const day = Number.isNaN(when.getTime()) ? "" : when.toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
  return `${move.receipt ? "Приход" : "Списание"} ${qty(move.qty)} ${move.unit}${day ? ` · ${day}` : ""}`;
}

function statusView(status: StockRow["status"]) {
  const label = status === "out" ? "Нет" : status === "low" ? "Мало" : "В наличии";
  return (
    <span className={cn("wh-status", status === "out" ? "is-out" : status === "low" ? "is-low" : "is-ok")}>
      <i aria-hidden="true" />
      {label}
    </span>
  );
}

function TableWrap({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setOverflow(el.scrollWidth > el.clientWidth + 12);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  });
  return (
    <>
      {overflow ? <p className="wh-scroll-hint">Таблица шире экрана. Листайте её вправо: позиция и статус остаются на месте.</p> : null}
      <div ref={ref} className="wh-table-wrap">{children}</div>
    </>
  );
}

function filmRow(film: CrmFilmStock): StockRow {
  return {
    id: `film:${film.id}`,
    kind: "film",
    name: film.name,
    category: film.categoryLabel,
    brandSeries: [film.brand, film.series].filter(Boolean).join(" · ") || "—",
    sku: film.sku || "—",
    rollWidths: film.rollWidths || "—",
    onHand: `${qty(film.lengthM)} м`,
    onHandN: film.lengthM,
    reserved: `${qty(film.reservedM)} м`,
    reservedN: film.reservedM,
    available: `${qty(film.availableM)} м`,
    availableN: film.availableM,
    min: `${qty(film.minM)} м`,
    minN: film.minM,
    status: filmStatus(film),
    lastMove: moveLabel(film.lastMove),
    lastMoveAt: film.lastMove?.at || "",
    value: film.value,
    film,
  };
}

function supplyRow(supply: CrmSupplyStock): StockRow {
  return {
    id: `supply:${supply.id}`,
    kind: "supply",
    name: supply.name,
    category: "Расходник",
    brandSeries: supply.location || "—",
    sku: "—",
    rollWidths: "—",
    onHand: `${qty(supply.qty)} ${supply.unit}`,
    onHandN: supply.qty,
    reserved: `${qty(supply.reserved)} ${supply.unit}`,
    reservedN: supply.reserved,
    available: `${qty(supply.available)} ${supply.unit}`,
    availableN: supply.available,
    min: supply.min == null ? "—" : `${qty(supply.min)} ${supply.unit}`,
    minN: supply.min ?? -1,
    status: supplyStatus(supply),
    lastMove: moveLabel(supply.lastMove),
    lastMoveAt: supply.lastMove?.at || "",
    value: supply.value,
  };
}

function readTab(): Tab {
  if (typeof window === "undefined") return "overview";
  const tab = new URLSearchParams(window.location.search).get("tab");
  return TABS.some(([id]) => id === tab) ? (tab as Tab) : "overview";
}

function writeQuery(tab: Tab, filter: StockFilter) {
  const url = new URL(window.location.href);
  if (tab === "overview") url.searchParams.delete("tab");
  else url.searchParams.set("tab", tab);
  if (filter === "all") url.searchParams.delete("filter");
  else url.searchParams.set("filter", filter);
  window.history.replaceState(null, "", `${url.pathname}${url.search}`);
}

export default function CrmInventoryPage() {
  const router = useRouter();
  const { data, error, loading, reload } = useCrmData<CrmInventory>("/api/v1/crm-ui/inventory");
  const [tab, setTab] = useState<Tab>("overview");
  const [filter, setFilter] = useState<StockFilter>("all");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [sortKey, setSortKey] = useState<keyof StockRow>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [openFilm, setOpenFilm] = useState<string | null>(null);
  const allMoves = useMemo(() => data?.movements ?? [], [data]);
  const movesState = useCrmPeriod("inventory-movements", allMoves, (move) => move.at);

  useEffect(() => {
    setTab(readTab());
    const next = new URLSearchParams(window.location.search).get("filter");
    if (next === "low" || next === "out") setFilter(next);
  }, []);

  const go = (next: Tab, nextFilter: StockFilter = "all") => {
    setTab(next);
    setFilter(nextFilter);
    writeQuery(next, nextFilter);
  };

  const openAction = async (action: "receipt" | "issue" | "request") => {
    router.push(`${LEGACY}?wh=${action}`);
    await runInWorkingCrm(
      (win) => typeof (win as Window & { parseHash?: () => void }).parseHash === "function",
      (win) => {
        const crm = win as Window & { parseHash?: () => void; render?: () => void };
        crm.location.hash = `#/section/inventory?wh=${action}&n=${Date.now()}`;
        crm.parseHash?.();
        crm.render?.();
      },
    );
  };

  const stockRows = useMemo(() => {
    if (!data) return [];
    const rows = tab === "supplies" ? data.supplies.map(supplyRow) : tab === "film" ? data.film.map(filmRow) : [...data.film.map(filmRow), ...data.supplies.map(supplyRow)];
    const needle = query.trim().toLowerCase();
    return rows
      .filter((row) => {
        if (filter === "low" && row.status !== "low") return false;
        if (filter === "out" && row.status !== "out") return false;
        if (category && row.category !== category) return false;
        if (!needle) return true;
        return [row.name, row.category, row.brandSeries, row.sku, row.rollWidths].join(" ").toLowerCase().includes(needle);
      })
      .sort((a, b) => {
        const dir = sortDir === "asc" ? 1 : -1;
        const left = a[sortKey];
        const right = b[sortKey];
        if (typeof left === "number" && typeof right === "number") return (left - right) * dir;
        return String(left ?? "").localeCompare(String(right ?? ""), "ru", { numeric: true }) * dir;
      });
  }, [data, tab, filter, category, query, sortKey, sortDir]);

  const categories = useMemo(() => {
    const labels = tab === "supplies" ? ["Расходник"] : tab === "film" ? (data?.film ?? []).map((film) => film.categoryLabel) : [...(data?.film ?? []).map((film) => film.categoryLabel), "Расходник"];
    return [...new Set(labels.filter(Boolean))];
  }, [data, tab]);

  const purchaseRows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (data?.purchases ?? []).filter((row) => {
      if (!needle) return true;
      return [row.number, row.item, row.vendor, row.responsible, row.project?.label, row.statusLabel].join(" ").toLowerCase().includes(needle);
    });
  }, [data, query]);

  const selected = data?.film.find((film) => film.id === openFilm) ?? null;
  const selectedMoves = selected
    ? (data?.movements ?? []).filter((move) => {
        if (move.catalogId) return move.catalogId === selected.id;
        if (move.itemId) return selected.rollRows.some((roll) => roll.id === move.itemId || roll.code === move.itemId);
        return move.item === selected.name || Boolean(selected.sku && move.item === selected.sku);
      })
    : [];

  const tabTitle = TABS.find(([id]) => id === tab)?.[1] ?? "Обзор";
  const primary = tab === "purchases" ? "request" : tab === "movements" ? "issue" : "receipt";

  function sortBy(key: keyof StockRow) {
    if (sortKey === key) setSortDir((current) => (current === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir("asc");
    }
  }

  const stockTable = (
    <>
      <div className="wh-tools">
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Название, бренд, артикул" aria-label="Поиск по складу" />
        <select aria-label="Категория" value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">Все категории</option>
          {categories.filter(Boolean).map((label) => (
            <option key={label} value={label}>{label}</option>
          ))}
        </select>
        <select aria-label="Статус" value={filter} onChange={(event) => { const next = event.target.value as StockFilter; setFilter(next); writeQuery(tab, next); }}>
          <option value="all">Все статусы</option>
          <option value="low">Заканчивается</option>
          <option value="out">Нет в наличии</option>
        </select>
      </div>
      {stockRows.length ? (
        <>
          <div className="wh-stack">
            {stockRows.map((row) => (
              <button key={row.id} type="button" className="wh-row" onClick={() => row.film && setOpenFilm(row.film.id)}>
                <div className="flex items-start justify-between gap-2">
                  <b className="min-w-0">{row.name}</b>
                  {statusView(row.status)}
                </div>
                <dl>
                  <dt>Категория</dt><dd>{row.category}{row.brandSeries && row.brandSeries !== "—" ? ` · ${row.brandSeries}` : ""}</dd>
                  <dt>Артикул</dt><dd>{row.sku}</dd>
                  <dt>Рулон</dt><dd>{row.rollWidths}</dd>
                  <dt>На складе</dt><dd>{row.onHand}</dd>
                  <dt>Резерв</dt><dd>{row.reserved}</dd>
                  <dt>Свободно</dt><dd>{row.available}</dd>
                  <dt>Минимум</dt><dd>{row.min}</dd>
                  <dt>Движение</dt><dd>{row.lastMove}</dd>
                  <dt>Стоимость</dt><dd>{money(row.value)}</dd>
                </dl>
              </button>
            ))}
          </div>
          <TableWrap>
            <table className="wh-table wh-stock">
              <thead>
                <tr>
                  {([
                    ["name", "Позиция"],
                    ["status", "Статус"],
                    ["category", "Категория"],
                    ["sku", "Артикул"],
                    ["rollWidths", "Рулон"],
                    ["onHandN", "На складе"],
                    ["reservedN", "Резерв"],
                    ["availableN", "Свободно"],
                    ["minN", "Минимум"],
                    ["lastMoveAt", "Движение"],
                    ["value", "Стоимость"],
                  ] as Array<[keyof StockRow, string]>).map(([key, label]) => (
                    <th key={key} className={key === "name" ? "wh-col-name" : key === "status" ? "wh-col-status" : undefined}>
                      <button type="button" onClick={() => sortBy(key)}>
                        {label}
                        {sortKey === key ? (sortDir === "asc" ? " ↑" : " ↓") : ""}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {stockRows.map((row) => (
                  <tr key={row.id} onClick={() => row.film && setOpenFilm(row.film.id)}>
                    <td className="wh-name wh-col-name">{row.name}</td>
                    <td className="wh-col-status">{statusView(row.status)}</td>
                    <td className="wh-cat">
                      <span>{row.category}</span>
                      <small>{row.brandSeries}</small>
                    </td>
                    <td>{row.sku}</td>
                    <td>{row.rollWidths}</td>
                    <td>{row.onHand}</td>
                    <td>{row.reserved}</td>
                    <td>{row.available}</td>
                    <td>{row.min}</td>
                    <td className="wh-move">{row.lastMove}</td>
                    <td>{money(row.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </>
      ) : (
        <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">{query || category || filter !== "all" ? "По этому фильтру позиций нет" : "На складе пока пусто"}</p>
      )}
    </>
  );

  return (
    <>
      <PageHeader title="Склад" sub="Остатки, закупки и движения" loading={loading} onReload={() => void reload()} />
      <LoadError message={error} />
      {!data && loading ? <LoadingBlock /> : null}
      {data ? (
        <div className="wh-page">
          <nav className="wh-crumb" aria-label="Где вы на складе">
            <span>Склад</span>
            <span>/</span>
            <b>{tabTitle}</b>
            {filter !== "all" ? <span>· {filter === "low" ? "заканчивается" : "нет в наличии"}</span> : null}
          </nav>

          <div className="wh-actions" aria-label="Действия склада">
            <a href={`${LEGACY}?wh=receipt`} className={primary === "receipt" ? "wh-primary" : undefined} onClick={(event) => { event.preventDefault(); void openAction("receipt"); }}>Приход</a>
            <a href={`${LEGACY}?wh=issue`} className={primary === "issue" ? "wh-primary" : undefined} onClick={(event) => { event.preventDefault(); void openAction("issue"); }}>Списание</a>
            <a href={`${LEGACY}?wh=request`} className={primary === "request" ? "wh-primary" : undefined} onClick={(event) => { event.preventDefault(); void openAction("request"); }}>Заявка</a>
          </div>

          <div className="wh-kpis">
            <button type="button" className={cn("wh-kpi", tab === "overview" && filter === "all" && "is-on")} onClick={() => go("overview")}>
              <small>Стоимость остатков</small>
              <b>{money(data.kpi.stockValue)}</b>
            </button>
            <button type="button" className={cn("wh-kpi", filter === "low" && "is-on")} onClick={() => go("overview", "low")}>
              <small>Заканчивается</small>
              <b>{data.kpi.needs}</b>
            </button>
            <button type="button" className={cn("wh-kpi", filter === "out" && "is-on")} onClick={() => go("overview", "out")}>
              <small>Нет в наличии</small>
              <b>{data.kpi.out}</b>
            </button>
            <button type="button" className={cn("wh-kpi", tab === "purchases" && "is-on")} onClick={() => go("purchases")}>
              <small>Закупок в работе</small>
              <b>{data.kpi.active}</b>
            </button>
          </div>

          <div className="wh-tabs" role="tablist" aria-label="Раздел склада">
            {TABS.map(([id, title]) => {
              const count = id === "film" ? data.film.length : id === "supplies" ? data.supplies.length : id === "tools" ? data.tools.length : id === "purchases" ? data.kpi.active : id === "overview" ? data.needs.length : null;
              return (
                <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => go(id)}>
                  {title}
                  {count ? ` · ${count}` : ""}
                </button>
              );
            })}
          </div>

          {tab === "overview" && !data.needs.length ? (
            <section className="wh-info">
              <small><i aria-hidden="true" />Склад</small>
              <h2>Всё в порядке</h2>
              <p>Позиций ниже минимума нет.</p>
            </section>
          ) : null}

          {tab === "overview" || tab === "film" || tab === "supplies" ? stockTable : null}

          {tab === "tools" ? (
            data.tools.length ? (
              <>
                <div className="wh-stack">
                  {data.tools.map((tool: CrmToolRow) => (
                    <article key={tool.id}>
                      <b>{tool.name}</b>
                      <dl>
                        <dt>Номер</dt><dd>{tool.number || "—"}</dd>
                        <dt>Состояние</dt><dd>{tool.condition}</dd>
                        <dt>У кого</dt><dd>{tool.holder || "на складе"}</dd>
                      </dl>
                    </article>
                  ))}
                </div>
                <TableWrap>
                  <table className="wh-table">
                    <thead><tr><th>Инструмент</th><th>Номер</th><th>Состояние</th><th>У кого</th></tr></thead>
                    <tbody>
                      {data.tools.map((tool) => (
                        <tr key={tool.id}>
                          <td className="wh-name">{tool.name}</td>
                          <td>{tool.number || "—"}</td>
                          <td>{tool.condition}</td>
                          <td>{tool.holder || "на складе"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              </>
            ) : (
              <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">Инструмента пока нет</p>
            )
          ) : null}

          {tab === "purchases" ? (
            <>
              <div className="wh-tools">
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Номер, позиция, поставщик" aria-label="Поиск закупок" />
              </div>
              {purchaseRows.length ? (
                <>
                  <div className="wh-stack">
                    {purchaseRows.map((row) => (
                      <article key={row.id}>
                        <div className="flex items-start justify-between gap-2">
                          <b>{row.number}</b>
                          <Pill tone={PURCHASE_TONE[row.status]}>{row.statusLabel}</Pill>
                        </div>
                        <dl>
                          <dt>Позиция</dt><dd>{row.item}</dd>
                          <dt>Количество</dt><dd>{qty(row.qty)} {row.unit}</dd>
                          <dt>Дата</dt><dd>{row.createdAt ? dateTime(row.createdAt) : "—"}</dd>
                          <dt>Поставщик</dt><dd>{row.vendor || "—"}</dd>
                          <dt>Проект</dt><dd>{row.project?.label || "Общий запас"}</dd>
                          <dt>Ответственный</dt><dd>{row.responsible || "не назначен"}</dd>
                        </dl>
                      </article>
                    ))}
                  </div>
                  <TableWrap>
                    <table className="wh-table">
                      <thead>
                        <tr>
                          <th>Номер</th><th>Позиция</th><th>Кол-во</th><th>Дата</th><th>Поставщик</th><th>Проект</th><th>Ответственный</th><th>Статус</th>
                        </tr>
                      </thead>
                      <tbody>
                        {purchaseRows.map((row) => (
                          <tr key={row.id}>
                            <td className="wh-name">{row.number}</td>
                            <td>{row.item}</td>
                            <td>{qty(row.qty)} {row.unit}</td>
                            <td>{row.createdAt ? dateTime(row.createdAt) : "—"}</td>
                            <td>{row.vendor || "—"}</td>
                            <td>
                              {row.project?.open ? <Link href={`/crm/projects/${encodeURIComponent(row.project.id)}`}>{row.project.label}</Link> : row.project?.label || "Общий запас"}
                            </td>
                            <td>{row.responsible || "не назначен"}</td>
                            <td><Pill tone={PURCHASE_TONE[row.status]}>{row.statusLabel}</Pill></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableWrap>
                </>
              ) : (
                <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">Закупок пока нет</p>
              )}
            </>
          ) : null}

          {tab === "movements" ? <CrmPeriodFilter state={movesState} label="Дата" /> : null}
          {tab === "movements" ? (
            movesState.rows.length ? (
              <>
                <div className="wh-stack">
                  {movesState.rows.map((move) => (
                    <article key={move.id}>
                      <b>{move.item}</b>
                      <dl>
                        <dt>Движение</dt><dd>{move.receipt ? "Приход" : "Списание"}</dd>
                        <dt>Количество</dt><dd>{move.receipt ? "+" : "−"}{qty(move.qty)} {move.unit}</dd>
                        <dt>Когда</dt><dd>{dateTime(move.at)}</dd>
                        <dt>Кто</dt><dd>{move.who || "—"}</dd>
                        <dt>Проект</dt><dd>{move.project?.label || "—"}</dd>
                      </dl>
                    </article>
                  ))}
                </div>
                <TableWrap>
                  <table className="wh-table">
                    <thead><tr><th>Материал</th><th>Движение</th><th>Количество</th><th>Когда</th><th>Кто</th><th>Проект</th></tr></thead>
                    <tbody>
                      {movesState.rows.map((move) => (
                        <tr key={move.id}>
                          <td className="wh-name">{move.item}</td>
                          <td>{move.receipt ? "Приход" : "Списание"}</td>
                          <td>{move.receipt ? "+" : "−"}{qty(move.qty)} {move.unit}</td>
                          <td>{dateTime(move.at)}</td>
                          <td>{move.who || "—"}</td>
                          <td>{move.project?.label || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              </>
            ) : (
              <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">{movesState.filtered ? `За период «${movesState.title}» движений нет` : "Движений пока нет"}</p>
            )
          ) : null}

          {selected ? (
            <div className="wh-drawer" onClick={() => setOpenFilm(null)}>
              <aside onClick={(event) => event.stopPropagation()}>
                <div className="mb-3 flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold">{selected.name}</h2>
                    <p className="text-muted-foreground text-sm">{selected.brand || "Бренд не указан"} · {selected.sku || "без артикула"} · {selected.rollWidths || "ширина не указана"}</p>
                  </div>
                  <Button type="button" variant="outline" onClick={() => setOpenFilm(null)}>Закрыть</Button>
                </div>
                <p className="mb-3 text-sm">Свободно {qty(selected.availableM)} м · резерв {qty(selected.reservedM)} м · {money(selected.value)}</p>
                <h3 className="mb-2 text-sm font-bold">Рулоны</h3>
                <div className="mb-4 grid gap-2">
                  {selected.rollRows.map((roll) => (
                    <article key={roll.id} className="rounded-lg border p-3 text-sm">
                      <b>{roll.code}</b>
                      <div className="text-muted-foreground mt-1">{qty(roll.remainingLengthM)} м из {qty(roll.originalLengthM)} м · {qty(roll.widthMm / 25.4)}″ · {money(roll.value)}</div>
                    </article>
                  ))}
                </div>
                <h3 className="mb-2 text-sm font-bold">Движения</h3>
                {selectedMoves.length ? selectedMoves.map((move) => (
                  <article key={move.id} className="mb-2 rounded-lg border p-3 text-sm">
                    <b>{move.receipt ? "Приход" : "Списание"} · {qty(move.qty)} {move.unit}</b>
                    <div className="text-muted-foreground mt-1">{dateTime(move.at)}{move.who ? ` · ${move.who}` : ""}</div>
                  </article>
                )) : <p className="text-muted-foreground text-sm">Движений по этой плёнке нет</p>}
              </aside>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
