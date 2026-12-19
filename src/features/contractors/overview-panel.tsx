"use client";

import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";

import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { contractorTradeCounts, type ContractorRow } from "@/features/contractors/model";
import { useCrmData } from "@/features/crm-shell/use-crm-data";

/** «Подрядчики» on Главная: how many there are and one tap into each trade. */
export function ContractorsPanel() {
  const { data, error } = useCrmData<{ items: ContractorRow[] }>("/api/v1/contractors");
  const rows = useMemo(() => data?.items ?? [], [data]);
  const counts = useMemo(() => contractorTradeCounts(rows), [rows]);
  if (error) return null;
  const unchecked = rows.filter((row) => !row.verified).length;
  return (
    <Card className="crm-overview-panel gap-3 p-[var(--crm-overview-inset)]">
      <CardHeader className="crm-overview-heading flex flex-row flex-wrap items-center justify-between p-0">
        <h2>Подрядчики</h2>
        <span className="crm-overview-meta">
          {rows.length ? `${rows.length} в справочнике${unchecked ? `, ${unchecked} не проверено` : ""}` : "Маляры, электрики, сантехники, субподряд"}
        </span>
        <Link href="/crm/contractors" className="crm-overview-link">
          Открыть справочник <ArrowRightIcon aria-hidden="true" />
        </Link>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-1.5 p-0">
        {counts.length ? (
          counts.map((trade) => (
            <Link
              key={trade.code}
              href={`/crm/contractors?trade=${trade.code}`}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm hover:underline"
            >
              <span className="inline-block size-2.5 rounded-full" style={{ background: trade.color }} />
              {trade.label}
              <span className="text-muted-foreground">{trade.count}</span>
            </Link>
          ))
        ) : (
          <Link href="/crm/contractors" className="crm-overview-meta hover:underline">
            Справочник пока пуст. Добавить первого подрядчика
          </Link>
        )}
      </CardContent>
    </Card>
  );
}
