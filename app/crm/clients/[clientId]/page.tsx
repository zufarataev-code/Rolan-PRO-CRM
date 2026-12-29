"use client";

import Link from "next/link";
import { use, useMemo } from "react";

import { Button } from "@/components/ui/button";
import { clientMapHref } from "@/features/crm-shell/client-address";
import { money, plural } from "@/features/crm-shell/format";
import type { CrmClients } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock, PageHeader, Pill } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";

import { ClientCabinetBlock } from "../cabinet-block";

export default function CrmClientCardPage({ params }: { params: Promise<{ clientId: string }> }) {
  const { clientId } = use(params);
  const id = decodeURIComponent(clientId);
  const { data, error, loading, reload } = useCrmData<CrmClients>("/api/v1/crm-ui/clients");
  const client = useMemo(() => data?.clients.find((item) => item.id === id), [data, id]);

  return (
    <>
      <PageHeader title={client?.name || "Клиент"} sub="Карточка клиента" loading={loading} onReload={() => void reload()} />
      <LoadError message={error} />
      {!data && loading ? <LoadingBlock /> : null}
      {data && !client ? <p className="text-muted-foreground">Клиент не найден.</p> : null}
      {client ? (
        <article className="mb-24 rounded-lg border bg-card p-4 text-card-foreground" data-client-card-page>
          <div className="flex flex-wrap gap-2">
            <Pill tone={client.b2b ? "info" : "muted"}>{client.b2b ? client.companyType || "B2B" : "B2C"}</Pill>
            {client.regular ? <Pill tone="ok">Постоянный</Pill> : null}
          </div>
          {client.address ? <p className="mt-3"><a className="font-bold underline" href={clientMapHref(client.address)} target="_blank" rel="noreferrer">{client.address}</a></p> : null}
          <p className="mt-2 text-sm">{client.phone} {client.email}</p>
          <p className="mt-2 text-sm">{client.projects} {plural(client.projects, "проект", "проекта", "проектов")} · {money(client.revenue)}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button asChild><Link href={`/crm/new-project/${encodeURIComponent(client.id)}`}>＋ Новый проект</Link></Button>
            <Button asChild variant="outline"><Link href="/crm/clients">К списку</Link></Button>
          </div>
          {(client.b2b || client.regular) ? <ClientCabinetBlock clientId={client.id} /> : (
            <p className="text-muted-foreground mt-4 text-sm">Кабинет открывается постоянным и B2B клиентам.</p>
          )}
        </article>
      ) : null}
    </>
  );
}
