"use client";

import Link from "next/link";

import { dateTime, moneyExact } from "@/features/crm-shell/format";
import { DELIVERY_TONE } from "@/features/crm-shell/project-card";
import type { CrmMaterialsWait } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock, PageHeader, Pill } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { OwnerParcelsPanel } from "@/features/film-parcels/owner-panel";

import "./parcels.css";

/** Projects whose material is not ready for install yet. The parcels themselves are the owner's alone. */
export default function CrmMaterialsPage() {
  const { data, error, loading, reload } = useCrmData<CrmMaterialsWait>("/api/v1/crm-ui/materials");
  return (
    <>
      <PageHeader title="Ожидают материал" sub={data ? `${data.rows.length} проектов` : "Срок и опоздание"} loading={loading} onReload={() => void reload()} />
      <LoadError message={error} />
      {!data && loading ? <LoadingBlock /> : null}
      {data?.user.role === "owner" ? <OwnerParcelsPanel onChange={() => void reload()} /> : null}
      {data?.user.role === "owner" && data.smartReadiness ? (
        <section className="bg-card mb-3 rounded-lg border p-3 shadow-xs" data-smart-readiness>
          <h2 className="font-semibold">Smart Film · до монтажа · {data.smartReadiness.rows.length} на сверке</h2>
          <p className="text-muted-foreground mt-1 text-xs">Склад пока не подтверждает эксклюзивный резерв полного комплекта. Приход, закупка и подготовка сами по себе не означают «готов к монтажу».</p>
          {!data.smartReadiness.rows.length ? <p className="text-muted-foreground mt-2 text-sm">Нет проектов с признаками согласования, оплаты или подготовки.</p> : null}
          {data.smartReadiness.rows.map(row => (
            <Link key={row.id} href={`/crm/projects/${encodeURIComponent(row.id)}`} className="block border-t py-2 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2"><b>{row.number} · {row.client}</b><Pill tone="warn">На сверке</Pill></div>
              <div className="mt-1">Получено (записи CRM): {row.paid === null ? "не подтверждено" : moneyExact(row.paid)} · Остаток: {row.balance === null ? "не подтвержден" : moneyExact(row.balance)} · Монтаж: {row.installAt ? dateTime(row.installAt) : "не назначен"}</div>
              <div className="text-muted-foreground mt-1 text-xs">Аванс по КП: {row.requestedDeposit === null ? "неизвестен" : moneyExact(row.requestedDeposit)} · Приход: {row.received} рул. · Выдача: {row.issued} рул. {row.purchaseDocument ? "· Есть реквизиты закупки" : ""}</div>
              <div className="mt-1 text-xs">Нужно сверить: {row.missing.join(" · ")}</div>
            </Link>
          ))}
        </section>
      ) : null}
      {data && !data.enabled ? <p className="text-muted-foreground mb-3 text-sm">Автозапуск трекера выключен в настройках закупки. Список показывает уже начатые проекты.</p> : null}
      {data ? (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2" data-materials-wait>
          {data.rows.length ? data.rows.map((row) => row.delivery ? (
            <Link key={row.id} href={`/crm/projects/${encodeURIComponent(row.id)}`} className="fp-wait" data-film-delivery={row.delivery.tone}>
              <span className="fp-head">
                <b>{row.number} · {row.client}</b>
                <Pill tone={DELIVERY_TONE[row.delivery.tone]}>{row.delivery.title}{row.delivery.day ? ` · ${row.delivery.day}` : ""}</Pill>
              </span>
              {row.delivery.note ? <span>{row.delivery.note}</span> : null}
            </Link>
          ) : (
            <Link key={row.id} href={`/crm/projects/${encodeURIComponent(row.id)}`} className="bg-card block rounded-lg border p-3 shadow-xs" style={{ borderColor: row.late || row.daysLate ? "#ff6b6b" : "#8FD0B4" }}>
              <div className="flex items-start justify-between gap-2">
                <b className="min-w-0 truncate text-sm">{row.number}</b>
                <span className="text-xs font-bold tabular-nums">{row.daysLate > 0 ? `опоздание ${row.daysLate} дн.` : "в срок"}</span>
              </div>
              <div className="text-muted-foreground mt-1 text-xs">{row.stage}{row.eta ? ` · ETA ${row.eta}` : " · ETA не указан"}</div>
              <div className="crm-paybar mt-2 h-1.5">
                <span style={{ width: `${Math.max(4, Math.min(100, row.progress))}%`, background: row.late ? "#ff6b6b" : "#8FD0B4" }} />
              </div>
            </Link>
          )) : <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">Сейчас никто не ждёт материал</p>}
        </div>
      ) : null}
    </>
  );
}
