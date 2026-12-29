"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { MailIcon, MapPinIcon, PhoneIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { clientMapHref } from "@/features/crm-shell/client-address";
import { clientEditorReady, tapOpensCard, type ClientEditWindow } from "@/features/crm-shell/client-open";
import { crmProjectOpenHref } from "@/features/crm-shell/return-to";
import { money, plural } from "@/features/crm-shell/format";
import { CallHistory } from "@/features/crm-shell/lead-call";
import type { CrmClientRow, CrmClients } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock, PageHeader, Pill } from "@/features/crm-shell/ui";
import { useCrmSearchQuery } from "@/features/crm-shell/top-bar";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { runInWorkingCrm } from "@/features/crm-shell/working-frame";
import { CrmPeriodFilter, useCrmPeriod } from "@/features/crm-shell/period-filter";
import { DoNotCallSwitch, type DoNotCallMarks } from "@/features/pwi-phone/do-not-call-switch";
import type { DoNotCallMark } from "@/features/pwi-phone/service";
import { cn } from "@/lib/utils";

import styles from "./client-card.module.css";
import "./clients-forms.css";

type Segment = "all" | "b2c" | "b2b" | "regular" | "buildings";

type BuildingRow = {
  id: string;
  name: string;
  typeLabel: string;
  address: string;
  managerName: string;
  exclusive: boolean;
  projects: number;
  sqft: number;
  revenue: number;
};

/** The working «Клиенты» section: adding a client, addresses, the portal and edits still live there. */
const LEGACY_CLIENTS = "/crm/section/clients";

function whatsappHref(phone: string) {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10) return "";
  return `https://wa.me/${digits.length === 10 ? `1${digits}` : digits}`;
}

/** Owner, 2026-12-28: the address is always a link to Google Maps, bold and in a visible place. */
function AddressLink({ address, label }: { address: string; label?: string }) {
  return (
    <a href={clientMapHref(address)} target="_blank" rel="noreferrer" className={styles.address} title="Открыть в Google Картах" data-client-address>
      <MapPinIcon className="size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        {label ? <span className={styles.addressLabel}>{label}</span> : null}
        <span className={styles.addressValue}>{address}</span>
      </span>
      <span className={styles.addressGo}>Карта ↗</span>
    </a>
  );
}

type ClientHistory = { contact: string; closed: number; paid: number | null };
function ClientCard({ client, doNotCall, onDoNotCall, onOpen, history }: { history?: ClientHistory; client: CrmClientRow; doNotCall?: DoNotCallMark; onDoNotCall: () => void; onOpen: (client: CrmClientRow) => void }) {
  const wa = whatsappHref(client.phone);
  const openCard = (event: MouseEvent<HTMLElement>) => {
    if (event.defaultPrevented) return;
    if (!tapOpensCard(event.target instanceof Element ? event.target : null, window.getSelection()?.toString() ?? "")) return;
    onOpen(client);
  };
  return (
    <article className={cn(styles.card, "cursor-pointer")} onClick={openCard} data-client-card>
      <div className={styles.banner}>
        <div className="min-w-0">
          <button type="button" className={cn(styles.name, "text-left")} onClick={() => onOpen(client)} title="Открыть клиента">
            {client.name}
          </button>
          {client.representative ? <div className={styles.representative}>{client.representative}</div> : null}
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-1">
          <Pill tone={client.b2b ? "info" : "muted"}>{client.b2b ? client.companyType || "B2B" : "B2C"}</Pill>
          {client.regular ? <Pill tone="ok">{client.relationship || "Постоянный"}</Pill> : null}
        </div>
      </div>

      <div className={styles.addresses} data-client-addresses>
        {client.address ? <AddressLink address={client.address} /> : <span className={styles.addressLabel}>Адрес не указан</span>}
        {client.otherAddresses?.length ? (
          <details className={styles.moreAddresses}>
            <summary>Другие адреса: {client.otherAddresses.length}</summary>
            {client.otherAddresses.map((item) => (
              <AddressLink key={`${item.label}-${item.address}`} address={item.address} label={item.label} />
            ))}
          </details>
        ) : null}
      </div>

      <div className={styles.contacts}>
        {client.phone ? (
          <div className="flex min-w-0 items-center gap-2">
            <PhoneIcon className="text-muted-foreground size-3.5 shrink-0" />
            <a href={`tel:${client.phone}`} className="hover:text-primary truncate font-medium">
              {client.phone}
            </a>
            {wa ? (
              <a href={wa} target="_blank" rel="noreferrer" className="text-success ml-auto flex shrink-0 items-center gap-1 font-semibold">
                <span aria-hidden="true" className={styles.whatsappIcon} />
                WhatsApp
              </a>
            ) : null}
          </div>
        ) : null}
        {client.email ? (
          <div className="flex min-w-0 items-center gap-2">
            <MailIcon className="text-muted-foreground size-3.5 shrink-0" />
            <a href={`mailto:${client.email}`} className="hover:text-primary truncate">
              {client.email}
            </a>
          </div>
        ) : null}
      </div>

      {client.phone ? (
        <div className={styles.contacts} onClick={(event) => event.stopPropagation()}>
          <DoNotCallSwitch entity="client" id={client.id} mark={doNotCall} onChanged={onDoNotCall} />
          <CallHistory path={`/api/v1/crm-ui/client-calls?id=${encodeURIComponent(client.id)}`} />
        </div>
      ) : null}

      <div className={styles.metrics}>
        <Pill>
          {client.projects} {plural(client.projects, "проект", "проекта", "проектов")}
        </Pill>
        {client.revenue > 0 ? <Pill tone="ok">{money(client.revenue)}</Pill> : null}
        {client.debt > 0 ? <Pill tone="warn">долг {money(client.debt)}</Pill> : null}
        {client.portal ? <Pill tone="info">Портал</Pill> : null}
      </div>

      {history ? (
        <Link
          className="text-sm font-medium underline"
          href={"/crm/clients/history?contact=" + encodeURIComponent(history.contact)}
          onClick={(event) => event.stopPropagation()}
        >
          TintWiz · закрыто {history.closed} · {history.paid == null ? "сумма не указана" :
            "оплаты " + (history.paid / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })} ↗
        </Link>
      ) : null}

      {client.source || client.referredBy ? (
        <div className={styles.source}>
          {client.source.toLowerCase().includes("facebook") ? <span aria-hidden="true" className={styles.facebookIcon} /> : null}
          {client.source}
          {client.referredBy ? `${client.source ? " · " : ""}от ${client.referredBy}` : ""}
        </div>
      ) : null}

      {/* Owner, 2026-12-17: a found client starts a new project here — the client is chosen, then directions. */}
      <Button asChild className="w-full" data-new-project-for-client>
        <Link href={`/crm/new-project/${encodeURIComponent(client.id)}`}>＋ Новый проект</Link>
      </Button>
      <Button asChild variant="outline" className="w-full" data-open-client-card>
        <Link href={`/crm/clients/${encodeURIComponent(client.id)}`} onClick={(event) => event.stopPropagation()}>Карточка и кабинет</Link>
      </Button>
      <Button type="button" variant="outline" className="w-full" data-ask-client-details onClick={(event) => {
        event.stopPropagation();
        void fetch("/api/v1/crm-ui/contact-fill", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ clientId: client.id }) })
          .then((response) => response.json())
          .then((body) => {
            const url = body?.data?.url;
            if (!url) return;
            void navigator.clipboard?.writeText(url);
            window.prompt("Скопируйте ссылку и отправьте её сами. CRM не отправляет SMS и email.", url);
          });
      }}>Запросить данные у клиента</Button>

      {client.recent.length ? (
        <div className={styles.projects}>
          {client.recent.map((project) => (
            <Link key={project.id} href={crmProjectOpenHref(project.id, "/crm/clients")} className={styles.project}>
              <span className={styles.projectName}>{project.number || "Проект"}</span>
              <span className={styles.projectStatus}>{project.status}</span>
            </Link>
          ))}
        </div>
      ) : null}
    </article>
  );
}

export default function CrmClientsPage() {
  const router = useRouter();
  const { data, error, loading, reload } = useCrmData<CrmClients>("/api/v1/crm-ui/clients");
  const doNotCall = useCrmData<DoNotCallMarks>("/api/v1/do-not-call?entity=client");

  // The client's own edit window («Паспорт клиента») in the ONE working CRM of the visit, shown as «Клиенты».
  const openClient = (client: CrmClientRow) => {
    router.push(LEGACY_CLIENTS);
    void runInWorkingCrm<ClientEditWindow, void>(
      (win) => clientEditorReady(win, client.id),
      (win) => win.openClientContactProfile?.(client.id),
      60000,
    ).then((done) => {
      if (done === null) window.alert("Рабочая CRM не успела открыться. Нажмите на карточку клиента ещё раз.");
    });
  };
  const [query] = useCrmSearchQuery();
  const [segment, setSegment] = useState<Segment>(() => (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("tab") === "buildings" ? "buildings" : "all"));
  const [buildings, setBuildings] = useState<BuildingRow[]>([]);
  const [buildingOwner, setBuildingOwner] = useState(false);
  const [newBuilding, setNewBuilding] = useState({ name: "", type: "business_center", address: "", managerClientId: "" });
  const [addingBuilding, setAddingBuilding] = useState(false);
  useEffect(() => {
    if (segment !== "buildings") return;
    document.querySelector<HTMLElement>('[data-segment="buildings"]')?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [segment, data]);

  // Owner, 2026-12-17: «везде должны быть фильтра. День, неделя, месяц» — clients by the day they were added.
  const allClients = useMemo(() => data?.clients ?? [], [data]);
  const periodState = useCrmPeriod("clients", allClients, (client) => client.createdAt);

  const clients = useMemo(() => {
    if (!data) return [];
    const needle = query.trim().toLowerCase();
    return periodState.rows.filter((client) => {
      if (segment === "b2c" && client.b2b) return false;
      if (segment === "b2b" && !client.b2b) return false;
      if (segment === "regular" && !client.regular) return false;
      return !needle || client.search.includes(needle);
    });
  }, [data, query, segment, periodState.rows]);

  const owner = data?.user.role === "owner";
  const loadBuildings = () => {
    void fetch("/api/v1/crm-ui/serviced-buildings", { cache: "no-store" })
      .then((response) => response.json())
      .then((body) => {
        setBuildings(body?.data?.buildings ?? []);
        setBuildingOwner(Boolean(body?.data?.owner));
      })
      .catch(() => undefined);
  };
  useEffect(() => { loadBuildings(); }, []);
  const history = useCrmData<{ clients: Record<string, ClientHistory> }>(
    "/api/v1/crm-ui/clients/history?view=summary", { enabled: owner },
  );
  const segments: Array<[Segment, string, number]> = data
    ? [
        ["all", owner ? "Все" : "Мои", data.counts.all],
        ["b2c", "B2C", data.counts.b2c],
        ["b2b", "B2B", data.counts.b2b],
        ["regular", "Постоянные", data.counts.regular],
        ["buildings", "Объекты на обслуживании", buildings.length],
      ]
    : [];

  return (
    <>
      <PageHeader title="Клиенты" sub={data ? `Всего: ${data.counts.all}` : "Карточки клиентов"} loading={loading} onReload={() => void reload()}>
        <Button asChild className="rp-create">
          <Link href={LEGACY_CLIENTS}>+ Клиент</Link>
        </Button>
      </PageHeader>
      <LoadError message={error} />
      {!data && loading ? <LoadingBlock /> : null}
      {data ? (
        <>
          {owner ? (
            <div className="mb-3 flex min-w-0 flex-wrap justify-end">
              <Button asChild variant="outline" className="max-w-full">
                <Link href="/crm/clients/history">История и затраты</Link>
              </Button>
            </div>
          ) : null}
          {segment !== "buildings" ? <CrmPeriodFilter state={periodState} label="Добавлен" /> : null}
          <div className="no-scrollbar -mx-3 mb-3 flex gap-2 overflow-x-auto px-3 pb-1 lg:mx-0 lg:px-0" role="tablist" aria-label="Группы клиентов">
            {segments.map(([key, title, count]) => {
              const active = key === segment;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  data-segment={key}
                  aria-selected={active}
                  onClick={() => setSegment(key)}
                  className={cn(
                    "flex min-h-10 shrink-0 items-center gap-2 rounded-full border px-3 text-sm font-semibold",
                    active ? "bg-primary text-primary-foreground border-primary" : "bg-card text-foreground",
                  )}
                >
                  {title}
                  <span className={cn("tabular-nums", active ? "opacity-90" : "text-muted-foreground")}>{count}</span>
                </button>
              );
            })}
          </div>

          {segment === "buildings" ? (
            <div className="pb-28" data-serviced-buildings>
              <div className="mb-3 flex justify-end">
                <Button type="button" data-add-building onClick={() => setAddingBuilding((open) => !open)}>{addingBuilding ? "Скрыть форму" : "+ Объект"}</Button>
              </div>
              {addingBuilding ? (
              <form className="mb-3 grid gap-2 rounded-lg border bg-card p-3 text-card-foreground" onSubmit={(event) => {
                event.preventDefault();
                void fetch("/api/v1/crm-ui/serviced-buildings", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify(newBuilding),
                }).then((response) => response.json()).then((body) => {
                  if (body?.data?.id) {
                    setNewBuilding({ name: "", type: "business_center", address: "", managerClientId: "" });
                    setAddingBuilding(false);
                    loadBuildings();
                  }
                });
              }}>
                <div className="font-bold">Новый объект на обслуживании</div>
                <input className="rp-client-field" placeholder="Название" value={newBuilding.name} onChange={(event) => setNewBuilding({ ...newBuilding, name: event.target.value })} />
                <select className="rp-client-field" value={newBuilding.type} onChange={(event) => setNewBuilding({ ...newBuilding, type: event.target.value })}>
                  <option value="business_center">Бизнес-центр</option>
                  <option value="residential">ЖК</option>
                </select>
                <input className="rp-client-field" placeholder="Адрес" value={newBuilding.address} onChange={(event) => setNewBuilding({ ...newBuilding, address: event.target.value })} />
                <select className="rp-client-field" value={newBuilding.managerClientId} onChange={(event) => setNewBuilding({ ...newBuilding, managerClientId: event.target.value })}>
                  <option value="">Управляющая компания</option>
                  {allClients.filter((client) => client.b2b || client.regular).map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
                </select>
                <Button type="submit">Добавить объект</Button>
              </form>
              ) : null}
              {buildings.length ? (
                <div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {buildings.map((building) => (
                    <Link key={building.id} href={`/crm/clients/buildings/${encodeURIComponent(building.id)}`} className="rounded-lg border bg-card p-4 text-card-foreground" data-building-list-card>
                      <div className="font-bold">{building.name}</div>
                      <div className="text-muted-foreground mt-1 text-sm">{building.typeLabel}{building.exclusive ? " · эксклюзив" : ""}</div>
                      <div className="mt-2 text-sm font-semibold">{building.address || "Адрес не указан"}</div>
                      <div className="text-muted-foreground mt-1 text-sm">{building.managerName || "Компания не указана"}</div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Pill>{building.projects} {plural(building.projects, "проект", "проекта", "проектов")}</Pill>
                        <Pill>{building.sqft} sq ft</Pill>
                        {buildingOwner ? <Pill tone="ok">{money(building.revenue)}</Pill> : null}
                      </div>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">Объектов на обслуживании пока нет. Добавьте бизнес-центр или ЖК.</p>
              )}
            </div>
          ) : clients.length ? (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {clients.map((client) => (
                <ClientCard history={owner ? history.data?.clients[client.id] : undefined} key={client.id} client={client} doNotCall={doNotCall.data?.marks[client.id]} onDoNotCall={doNotCall.reload} onOpen={openClient} />
              ))}
            </div>
          ) : (
            <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">
              {query || segment !== "all" || periodState.filtered ? "Никого не нашлось" : "Клиентов пока нет"}
            </p>
          )}

        </>
      ) : null}
    </>
  );
}
