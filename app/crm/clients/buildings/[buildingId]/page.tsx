"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { clientMapHref } from "@/features/crm-shell/client-address";
import { money, plural } from "@/features/crm-shell/format";
import { crmProjectOpenHref } from "@/features/crm-shell/return-to";
import { LoadError, PageHeader, Pill } from "@/features/crm-shell/ui";

type Building = {
  id: string;
  name: string;
  type: "business_center" | "residential";
  typeLabel: string;
  address: string;
  managerClientId: string;
  managerName: string;
  exclusive: boolean;
  contractFrom: string;
  contractTo: string;
  units: string[];
  notes: string;
  projects: number;
  sqft: number;
  revenue: number;
  projectRows: Array<{ id: string; number: string; unit: string; status: string; sqft: number; revenue: number; clientName: string }>;
};

export default function ServicedBuildingPage({ params }: { params: Promise<{ buildingId: string }> }) {
  const { buildingId } = use(params);
  const [building, setBuilding] = useState<Building | null>(null);
  const [managers, setManagers] = useState<Array<{ id: string; name: string }>>([]);
  const [owner, setOwner] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Partial<Building> & { unitsText?: string }>({});

  const load = () => {
    void fetch(`/api/v1/crm-ui/serviced-buildings?id=${encodeURIComponent(buildingId)}`, { cache: "no-store" })
      .then((response) => response.json())
      .then((body) => {
        if (!body?.data?.building) throw new Error(body?.errors?.[0]?.message || "Объект не найден");
        setBuilding(body.data.building);
        setManagers(body.data.managers ?? []);
        setOwner(Boolean(body.data.owner));
        setDraft({ ...body.data.building, unitsText: (body.data.building.units || []).join(", ") });
      })
      .catch((err: Error) => setError(err.message));
  };
  useEffect(() => { load(); }, [buildingId]);

  const save = async () => {
    const response = await fetch("/api/v1/crm-ui/serviced-buildings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...draft, id: buildingId, units: draft.unitsText }),
    });
    if (!response.ok) setError("Не сохранилось");
    else load();
  };

  return (
    <>
      <PageHeader title={building?.name || "Объект на обслуживании"} sub="Клиенты · объекты на обслуживании" />
      <LoadError message={error} />
      {building ? (
        <article className="mb-24 rounded-lg border bg-card p-4 text-card-foreground" data-building-card>
          <div className="flex flex-wrap gap-2">
            <Pill>{building.typeLabel}</Pill>
            {building.exclusive ? <Pill tone="ok">Эксклюзив</Pill> : null}
          </div>
          {building.address ? <p className="mt-3"><a className="font-bold underline" href={clientMapHref(building.address)} target="_blank" rel="noreferrer">{building.address}</a></p> : null}
          <p className="mt-2 text-sm">Управляющая компания: {building.managerClientId ? <Link className="font-semibold underline" href={`/crm/clients/${encodeURIComponent(building.managerClientId)}`}>{building.managerName || "Клиент"}</Link> : "не указана"}</p>
          <p className="mt-1 text-sm">Договор: {building.contractFrom || "—"} — {building.contractTo || "—"}</p>
          <p className="mt-1 text-sm">Помещения: {building.units.join(", ") || "не указаны"}</p>
          {building.notes ? <p className="mt-1 text-sm">{building.notes}</p> : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Pill>{building.projects} {plural(building.projects, "проект", "проекта", "проектов")}</Pill>
            <Pill>{building.sqft} sq ft</Pill>
            {owner ? <Pill tone="ok">{money(building.revenue)}</Pill> : null}
          </div>
          <h2 className="mt-4 font-bold">Проекты в этом здании</h2>
          {building.projectRows.length ? building.projectRows.map((row) => (
            <Link key={row.id} href={crmProjectOpenHref(row.id, `/crm/clients/buildings/${building.id}`)} className="mt-2 flex min-h-11 items-center justify-between rounded-md border px-3 text-sm font-semibold">
              <span>{row.number}{row.unit ? ` · ${row.unit}` : ""}</span>
              <span>{row.sqft} sq ft{owner ? ` · ${money(row.revenue)}` : ""}</span>
            </Link>
          )) : <p className="text-muted-foreground mt-2 text-sm">Проектов в этом здании пока нет.</p>}

          <h2 className="mt-5 font-bold">Изменить карточку</h2>
          <div className="mt-2 grid gap-2">
            <label className="grid gap-1 text-sm font-bold">Название<input className="min-h-11 rounded-md border px-2" value={draft.name || ""} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
            <label className="grid gap-1 text-sm font-bold">Тип
              <select className="min-h-11 rounded-md border px-2" value={draft.type || "business_center"} onChange={(event) => setDraft({ ...draft, type: event.target.value === "residential" ? "residential" : "business_center" })}>
                <option value="business_center">Бизнес-центр</option>
                <option value="residential">ЖК</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm font-bold">Адрес<input className="min-h-11 rounded-md border px-2" value={draft.address || ""} onChange={(event) => setDraft({ ...draft, address: event.target.value })} /></label>
            <label className="grid gap-1 text-sm font-bold">Управляющая компания
              <select className="min-h-11 rounded-md border px-2" value={draft.managerClientId || ""} onChange={(event) => setDraft({ ...draft, managerClientId: event.target.value })}>
                <option value="">Не выбрана</option>
                {managers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm font-bold"><input type="checkbox" checked={draft.exclusive !== false} onChange={(event) => setDraft({ ...draft, exclusive: event.target.checked })} /> Эксклюзивный подрядчик</label>
            <label className="grid gap-1 text-sm font-bold">Договор с<input className="min-h-11 rounded-md border px-2" type="date" value={draft.contractFrom || ""} onChange={(event) => setDraft({ ...draft, contractFrom: event.target.value })} /></label>
            <label className="grid gap-1 text-sm font-bold">Договор по<input className="min-h-11 rounded-md border px-2" type="date" value={draft.contractTo || ""} onChange={(event) => setDraft({ ...draft, contractTo: event.target.value })} /></label>
            <label className="grid gap-1 text-sm font-bold">Помещения<input className="min-h-11 rounded-md border px-2" value={draft.unitsText || ""} onChange={(event) => setDraft({ ...draft, unitsText: event.target.value })} /></label>
            <label className="grid gap-1 text-sm font-bold">Заметки<textarea className="min-h-20 rounded-md border px-2 py-2" value={draft.notes || ""} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} /></label>
            <Button type="button" onClick={() => void save()}>Сохранить</Button>
            <Button asChild variant="outline"><Link href="/crm/clients?tab=buildings">К объектам</Link></Button>
          </div>
        </article>
      ) : null}
    </>
  );
}
