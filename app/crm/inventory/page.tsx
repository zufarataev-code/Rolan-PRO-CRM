"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { TriangleAlertIcon, UserIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { dateTime, money } from "@/features/crm-shell/format";
import type { CrmFilmStock, CrmInventory, CrmPurchaseRow, CrmSupplyStock, CrmToolRow } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock, PageHeader, Pill } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { CrmPeriodFilter, useCrmPeriod } from "@/features/crm-shell/period-filter";
import { cn } from "@/lib/utils";

/** The working «Склад» section: receipts, issues, purchase requests, QR labels and edits still live there. */
const LEGACY_INVENTORY = "/crm/section/inventory";

type Tab = "overview" | "film" | "supplies" | "tools" | "movements";
type SortKey = "name" | "brand" | "categoryLabel" | "sku" | "rolls" | "lengthM" | "sqft" | "availableSqft" | "value" | "status";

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

function Kpi({ title, value, tone }: { title: string; value: string; tone?: "ok" | "warn" | "danger" | "info" }) {
  const color = { ok: "text-success", warn: "text-warning", danger: "text-destructive", info: "text-info" };
  return (
    <div className="bg-card min-w-0 rounded-lg border p-3 shadow-xs">
      <div className="text-muted-foreground truncate text-xs">{title}</div>
      <div className={cn("mt-1 truncate text-lg font-bold tabular-nums", tone && color[tone])}>{value}</div>
    </div>
  );
}

function Empty({ children }: { children: string }) {
  return <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">{children}</p>;
}

function PurchaseCard({ row }: { row: CrmPurchaseRow }) {
  return (
    <article className="bg-card min-w-0 rounded-lg border p-3 shadow-xs">
      <div className="flex items-start justify-between gap-2">
        <b className="min-w-0 text-sm break-words">{row.item}</b>
        <Pill tone={PURCHASE_TONE[row.status]}>{row.statusLabel}</Pill>
      </div>
      <div className="text-muted-foreground mt-1 text-xs tabular-nums">
        {row.number} · {qty(row.qty)} {row.unit}
        {row.neededBy ? ` · к ${row.neededBy}` : ""}
      </div>
      <div className="text-muted-foreground mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span className="flex items-center gap-1">
          <UserIcon className="size-3.5" />
          {row.responsible || "не назначен"}
        </span>
        {row.vendor ? <span className="truncate">{row.vendor}</span> : null}
      </div>
      <div className="mt-2">
        {row.project?.open ? (
          <Link href={`/crm/projects/${encodeURIComponent(row.project.id)}`} className="hover:text-primary text-xs font-medium">
            {row.project.label}
          </Link>
        ) : row.project ? (
          <span className="text-xs font-medium">{row.project.label}</span>
        ) : (
          <span className="text-muted-foreground text-xs">Общий запас склада</span>
        )}
      </div>
    </article>
  );
}

function statusPill(status: CrmFilmStock["status"]) {
  if (status === "critical") return <Pill tone="danger">Срочно</Pill>;
  if (status === "reorder") return <Pill tone="warn">Мало</Pill>;
  return <Pill tone="ok">В норме</Pill>;
}

export default function CrmInventoryPage() {
  const { data, error, loading, reload } = useCrmData<CrmInventory>("/api/v1/crm-ui/inventory");
  const [tab, setTab] = useState<Tab>("film");
  const [query, setQuery] = useState("");
  const [direction, setDirection] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [openFilm, setOpenFilm] = useState<string | null>(null);
  const allMoves = useMemo(() => data?.movements ?? [], [data]);
  const movesState = useCrmPeriod("inventory-movements", allMoves, (move) => move.at);

  const tabs: Array<[Tab, string, number | null]> = data
    ? [
        ["film", "Плёнка", data.film.length],
        ["supplies", "Расходники", data.supplies.length],
        ["tools", "Инструмент", data.tools.length],
        ["movements", "Движения", null],
        ["overview", "Закупки", data.needs.length || null],
      ]
    : [];

  const directions = useMemo(() => [...new Set((data?.film ?? []).map((film) => film.categoryLabel))], [data]);
  const filmRows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = (data?.film ?? []).filter((film) => {
      if (direction && film.categoryLabel !== direction) return false;
      if (!needle) return true;
      return [film.name, film.brand, film.sku, film.categoryLabel, film.vendor].join(" ").toLowerCase().includes(needle);
    });
    const dir = sortDir === "asc" ? 1 : -1;
    return rows.sort((a, b) => {
      const left = a[sortKey];
      const right = b[sortKey];
      if (typeof left === "number" && typeof right === "number") return (left - right) * dir;
      return String(left ?? "").localeCompare(String(right ?? ""), "ru", { numeric: true }) * dir;
    });
  }, [data, query, direction, sortKey, sortDir]);

  const selected = data?.film.find((film) => film.id === openFilm) ?? null;
  const selectedMoves = selected
    ? (data?.movements ?? []).filter((move) => {
        if (move.catalogId) return move.catalogId === selected.id;
        if (move.itemId) return selected.rollRows.some((roll) => roll.id === move.itemId || roll.code === move.itemId);
        return move.item === selected.name || Boolean(selected.sku && move.item === selected.sku);
      })
    : [];

  function sortBy(key: SortKey) {
    if (sortKey === key) setSortDir((current) => (current === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir("asc");
    }
  }

  return (
    <>
      <style>{`
        .rp-crm .rp-inventory-search::placeholder { color: #004d4f; -webkit-text-fill-color: #004d4f; opacity: 1; }
        html[data-rp-crm-theme="emerald"] .rp-crm .rp-inventory-search::placeholder { color: #d7f3e8; -webkit-text-fill-color: #d7f3e8; opacity: 1; }
      `}</style>
      <PageHeader title="Склад" sub="Остатки, закупки под проекты и движения" loading={loading} onReload={() => void reload()}>
        <Button asChild className="rp-create">
          <Link href={LEGACY_INVENTORY}>Приход, списание, заявка</Link>
        </Button>
      </PageHeader>
      <LoadError message={error} />
      {!data && loading ? <LoadingBlock /> : null}
      {data ? (
        <>
          <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Kpi title="Стоимость остатков" value={money(data.kpi.stockValue)} tone="ok" />
            <Kpi title="Заканчивается" value={String(data.kpi.needs)} tone={data.kpi.needs ? "warn" : undefined} />
            <Kpi title="Нет в наличии" value={String(data.kpi.out)} tone={data.kpi.out ? "danger" : undefined} />
            <Kpi title="Закупок в работе" value={String(data.kpi.active)} tone="info" />
          </div>

          <div className="no-scrollbar -mx-3 mb-3 flex gap-2 overflow-x-auto px-3 pb-1 lg:mx-0 lg:px-0" role="tablist" aria-label="Раздел склада">
            {tabs.map(([id, title, count]) => {
              const active = id === tab;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(id)}
                  className={cn(
                    "flex min-h-10 shrink-0 items-center gap-2 rounded-full border px-3 text-sm font-semibold",
                    active ? "bg-primary text-primary-foreground border-primary" : "bg-card text-foreground",
                  )}
                >
                  {title}
                  {count !== null ? <span className={cn("tabular-nums", active ? "opacity-90" : "text-muted-foreground")}>{count}</span> : null}
                </button>
              );
            })}
          </div>

          {tab === "film" ? (
            <>
              <div className="mb-3 flex flex-wrap gap-2">
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Название, бренд, артикул"
                  aria-label="Поиск плёнки"
                  className="rp-inventory-search bg-card min-h-11 min-w-0 flex-1 rounded-md border px-3 text-sm"
                />
                <select aria-label="Направление" className="bg-card min-h-11 rounded-md border px-3 text-sm" value={direction} onChange={(event) => setDirection(event.target.value)}>
                  <option value="">Все направления</option>
                  {directions.map((label) => (
                    <option key={label} value={label}>{label}</option>
                  ))}
                </select>
              </div>
              {filmRows.length ? (
                <>
                  <div className="grid gap-2 md:hidden">
                    {filmRows.map((film) => (
                      <button key={film.id} type="button" className="bg-card rounded-lg border p-3 text-left" onClick={() => setOpenFilm(film.id)}>
                        <div className="flex items-start justify-between gap-2">
                          <b className="text-sm">{film.name}</b>
                          {statusPill(film.status)}
                        </div>
                        <div className="text-muted-foreground mt-1 text-xs">{film.brand || "Бренд не указан"} · {film.categoryLabel} · {film.sku || "без артикула"}</div>
                        <div className="mt-2 text-sm tabular-nums">{film.rolls} рул. · {qty(film.lengthM)} м · {qty(film.sqft)} sq ft</div>
                        <div className="text-sm tabular-nums">Свободно {qty(film.availableSqft)} · резерв {qty(film.reservedSqft)} · {money(film.value)}</div>
                      </button>
                    ))}
                  </div>
                  <div className="bg-card hidden overflow-x-auto rounded-lg border md:block">
                    <table className="w-full min-w-[1100px] text-left text-sm">
                      <thead>
                        <tr className="border-b text-xs">
                          {([
                            ["name", "Плёнка"],
                            ["brand", "Бренд"],
                            ["categoryLabel", "Направление"],
                            ["sku", "Артикул"],
                            ["rolls", "Рулоны"],
                            ["lengthM", "Остаток, м"],
                            ["sqft", "sq ft"],
                            ["availableSqft", "Свободно"],
                            ["value", "Стоимость"],
                            ["status", "Статус"],
                          ] as Array<[SortKey, string]>).map(([key, label]) => (
                            <th key={key} className="whitespace-nowrap px-3 py-2 font-semibold">
                              <button type="button" className="inline-flex min-h-10 items-center gap-1" onClick={() => sortBy(key)}>
                                {label}
                                {sortKey === key ? (sortDir === "asc" ? "↑" : "↓") : ""}
                              </button>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {filmRows.map((film) => (
                          <tr key={film.id} className="hover:bg-muted/40 cursor-pointer border-b last:border-0" onClick={() => setOpenFilm(film.id)}>
                            <td className="px-3 py-2 font-semibold">{film.name}</td>
                            <td className="whitespace-nowrap px-3 py-2">{film.brand || "—"}</td>
                            <td className="whitespace-nowrap px-3 py-2">{film.categoryLabel}</td>
                            <td className="whitespace-nowrap px-3 py-2">{film.sku || "—"}</td>
                            <td className="px-3 py-2 tabular-nums">{film.rolls}</td>
                            <td className="px-3 py-2 tabular-nums">{qty(film.lengthM)}</td>
                            <td className="px-3 py-2 tabular-nums">{qty(film.sqft)}</td>
                            <td className="whitespace-nowrap px-3 py-2 tabular-nums">{qty(film.availableSqft)} · резерв {qty(film.reservedSqft)}</td>
                            <td className="whitespace-nowrap px-3 py-2 tabular-nums">{money(film.value)}</td>
                            <td className="min-w-24 whitespace-nowrap px-3 py-2">{statusPill(film.status)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <Empty>{query || direction ? "По этому фильтру плёнки нет" : "Рулонов на складе пока нет"}</Empty>
              )}
            </>
          ) : null}

          {tab === "supplies" ? <SupplyTable rows={data.supplies} /> : null}
          {tab === "tools" ? <ToolTable rows={data.tools} /> : null}

          {tab === "overview" ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <section className="min-w-0">
                <h2 className="mb-2 px-1 text-sm font-bold">Что нужно закупить</h2>
                {data.needs.length ? (
                  <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
                    {data.needs.map((need) => (
                      <article key={need.id} className={cn("bg-card min-w-0 rounded-lg border p-3 shadow-xs", need.critical && "border-destructive/40")}>
                        <div className="flex items-start justify-between gap-2">
                          <b className="min-w-0 text-sm break-words">{need.name}</b>
                          {need.critical ? (
                            <Pill tone="danger">
                              <TriangleAlertIcon className="mr-1 size-3" />
                              Срочно
                            </Pill>
                          ) : (
                            <Pill tone="warn">Мало</Pill>
                          )}
                        </div>
                        <div className="text-muted-foreground mt-1 text-xs tabular-nums">
                          Есть {qty(need.qty)} {need.unit} · нужно иметь {qty(need.target)} {need.unit}
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <Empty>Всего хватает</Empty>
                )}
              </section>
              <section className="min-w-0">
                <h2 className="mb-2 px-1 text-sm font-bold">Закупки в работе</h2>
                {data.active.length ? (
                  <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
                    {data.active.map((row) => (
                      <PurchaseCard key={row.id} row={row} />
                    ))}
                  </div>
                ) : (
                  <Empty>Активных заявок нет</Empty>
                )}
              </section>
            </div>
          ) : null}

          {tab === "movements" ? <CrmPeriodFilter state={movesState} label="Дата" /> : null}
          {tab === "movements" ? (
            movesState.rows.length ? (
              <div className="bg-card overflow-x-auto rounded-lg border">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead>
                    <tr className="border-b text-xs">
                      <th className="px-3 py-2">Материал</th>
                      <th className="px-3 py-2">Движение</th>
                      <th className="px-3 py-2">Количество</th>
                      <th className="px-3 py-2">Когда</th>
                      <th className="px-3 py-2">Кто</th>
                      <th className="px-3 py-2">Проект</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movesState.rows.map((move) => (
                      <tr key={move.id} className="border-b last:border-0">
                        <td className="px-3 py-2 font-semibold">{move.item}</td>
                        <td className="px-3 py-2">{move.receipt ? "Приход" : "Списание"}</td>
                        <td className="px-3 py-2 tabular-nums">{move.receipt ? "+" : "−"}{qty(move.qty)} {move.unit}</td>
                        <td className="px-3 py-2">{dateTime(move.at)}</td>
                        <td className="px-3 py-2">{move.who || "—"}</td>
                        <td className="px-3 py-2">{move.project?.label || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty>{movesState.filtered ? `За период «${movesState.title}» движений нет` : "Движений пока нет"}</Empty>
            )
          ) : null}

          {selected ? (
            <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={() => setOpenFilm(null)}>
              <aside className="bg-card h-full w-full max-w-lg overflow-y-auto p-4 shadow-xl" onClick={(event) => event.stopPropagation()}>
                <div className="mb-3 flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold">{selected.name}</h2>
                    <p className="text-muted-foreground text-sm">{selected.brand || "Бренд не указан"} · {selected.categoryLabel}</p>
                  </div>
                  <Button type="button" variant="outline" onClick={() => setOpenFilm(null)}>Закрыть</Button>
                </div>
                <p className="mb-3 text-sm">Свободно {qty(selected.availableSqft)} sq ft · в резерве {qty(selected.reservedSqft)} sq ft · {money(selected.value)}</p>
                <h3 className="mb-2 text-sm font-bold">Рулоны</h3>
                <div className="mb-4 grid gap-2">
                  {selected.rollRows.map((roll) => (
                    <article key={roll.id} className="rounded-lg border p-3 text-sm">
                      <b>{roll.code}</b>
                      <div className="text-muted-foreground mt-1 tabular-nums">
                        {qty(roll.remainingLengthM)} м из {qty(roll.originalLengthM)} м · {qty(roll.sqft)} sq ft · {money(roll.value)}
                        {roll.location ? ` · ${roll.location}` : ""}
                      </div>
                    </article>
                  ))}
                </div>
                <h3 className="mb-2 text-sm font-bold">Движения</h3>
                {selectedMoves.length ? (
                  <div className="grid gap-2">
                    {selectedMoves.map((move) => (
                      <article key={move.id} className="rounded-lg border p-3 text-sm">
                        <b>{move.receipt ? "Приход" : "Списание"} · {qty(move.qty)} {move.unit}</b>
                        <div className="text-muted-foreground mt-1">{dateTime(move.at)}{move.who ? ` · ${move.who}` : ""}</div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <Empty>Движений по этой плёнке нет</Empty>
                )}
                <div className="mt-4">
                  <Button asChild>
                    <Link href={LEGACY_INVENTORY}>Приход, списание, заявка</Link>
                  </Button>
                </div>
              </aside>
            </div>
          ) : null}
        </>
      ) : null}
    </>
  );
}

function SupplyTable({ rows }: { rows: CrmSupplyStock[] }) {
  if (!rows.length) return <Empty>Расходников пока нет</Empty>;
  return (
    <div className="bg-card overflow-x-auto rounded-lg border">
      <table className="w-full min-w-[520px] text-left text-sm">
        <thead>
          <tr className="border-b text-xs">
            <th className="px-3 py-2">Расходник</th>
            <th className="px-3 py-2">Остаток</th>
            <th className="px-3 py-2">Минимум</th>
            <th className="px-3 py-2">Место</th>
            <th className="px-3 py-2">Статус</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((supply) => (
            <tr key={supply.id} className="border-b last:border-0">
              <td className="px-3 py-2 font-semibold">{supply.name}</td>
              <td className="px-3 py-2 tabular-nums">{qty(supply.qty)} {supply.unit}</td>
              <td className="px-3 py-2 tabular-nums">{supply.min === null ? "—" : `${qty(supply.min)} ${supply.unit}`}</td>
              <td className="px-3 py-2">{supply.location || "—"}</td>
              <td className="px-3 py-2">{supply.status === "critical" ? "Нет" : supply.status === "low" ? "Мало" : "В норме"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ToolTable({ rows }: { rows: CrmToolRow[] }) {
  if (!rows.length) return <Empty>Инструмента пока нет</Empty>;
  return (
    <div className="bg-card overflow-x-auto rounded-lg border">
      <table className="w-full min-w-[520px] text-left text-sm">
        <thead>
          <tr className="border-b text-xs">
            <th className="px-3 py-2">Инструмент</th>
            <th className="px-3 py-2">Номер</th>
            <th className="px-3 py-2">Состояние</th>
            <th className="px-3 py-2">У кого</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((tool) => (
            <tr key={tool.id} className="border-b last:border-0">
              <td className="px-3 py-2 font-semibold">{tool.name}</td>
              <td className="px-3 py-2">{tool.number || "—"}</td>
              <td className="px-3 py-2">{tool.condition}</td>
              <td className="px-3 py-2">{tool.holder || "на складе"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
