"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDownIcon, MailIcon, PhoneIcon, PlusIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { deliveryEventLabel } from "@/features/sales/lead-delivery";
import { dateTime } from "@/features/crm-shell/format";
import { filterLeads, LEAD_CONTACT_TAGS, leadFilters, leadRows, leadSourceSummary, OPEN_LEAD_STATUSES, REASON_STAGES, stageChoices, type ApiLead, type LeadContactTagCode, type LeadRow, type LeadStage } from "@/features/crm-shell/leads";
import { LEAD_SOURCE_FILTERS, sourceChipLabel, sourceReport, sourceView } from "@/features/leads/source-tag";
import type { CrmLeadLinks } from "@/features/crm-shell/types";
import { NewLeadButton } from "@/features/crm-shell/new-lead-button";
import { LoadError, LoadingBlock, PageHeader, Pill } from "@/features/crm-shell/ui";
import { useCrmSearchQuery } from "@/features/crm-shell/top-bar";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { runInWorkingCrm } from "@/features/crm-shell/working-frame";
import { cn } from "@/lib/utils";

type LeadsData = { items: ApiLead[]; stages: LeadStage[] };
type Link_ = CrmLeadLinks["links"][string] | undefined;

/** The stage of a lead: the same endpoint and the same rules as in the working CRM. */
function StageControl({ row, stages, onChanged }: { row: LeadRow; stages: LeadStage[]; onChanged: () => void }) {
  const [pending, setPending] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async (code: string, why?: string) => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/v1/leads/${encodeURIComponent(row.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ pipeline_status_code: code, expected_status_codes: [row.statusCode], stage_reason: why }),
      });
      const body = (await response.json().catch(() => null)) as { errors?: { message?: string }[] } | null;
      if (!response.ok) setError(body?.errors?.[0]?.message || "Не удалось сменить этап. Обновите список и попробуйте ещё раз.");
      else {
        setPending("");
        setReason("");
      }
    } catch {
      setError("Сервер не ответил. Проверьте связь и попробуйте ещё раз.");
    }
    setBusy(false);
    onChanged();
  };

  const choose = (code: string) => {
    if (code === row.stageCode) return setPending("");
    if (REASON_STAGES.includes(code)) return setPending(code);
    void save(code);
  };

  return (
    <div className="grid gap-1.5">
      <label className="text-muted-foreground grid gap-1 text-xs font-medium">
        Этап лида
        <select
          aria-label={`Этап лида ${row.name}`}
          value={pending || row.stageCode}
          disabled={row.stageLocked || busy}
          onChange={(event) => choose(event.target.value)}
          className="bg-card text-foreground focus-visible:ring-ring/40 h-10 w-full rounded-lg border px-2 text-sm font-medium outline-none focus-visible:ring-[3px] disabled:opacity-60"
        >
          {stageChoices(row, stages).map((stage) => (
            <option key={stage.code} value={stage.code}>
              {stage.name}
            </option>
          ))}
        </select>
      </label>
      {pending ? (
        <div className="grid gap-1.5">
          <input
            value={reason}
            maxLength={500}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Причина (обязательно)"
            aria-label="Причина"
            className="bg-card focus-visible:ring-ring/40 h-10 rounded-lg border px-3 text-sm outline-none focus-visible:ring-[3px]"
          />
          <div className="flex gap-2">
            <Button size="sm" disabled={busy || !reason.trim()} onClick={() => void save(pending, reason.trim())}>
              {busy ? <Spinner /> : null} Сохранить
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setPending("")}>
              Отмена
            </Button>
          </div>
        </div>
      ) : null}
      {error ? <p className="text-destructive text-xs">{error}</p> : null}
    </div>
  );
}

const TAG_ACTIVE_CLASS: Record<LeadContactTagCode, string> = {
  REACHED: "bg-success text-white border-success",
  NOT_REACHED: "bg-warning text-white border-warning",
  WRONG_PHONE: "bg-destructive text-white border-destructive",
};

/** Call outcome: one tap sets it, a second tap on the same chip clears it. The stage follows on the server. */
function ContactTagControl({ row, onChanged }: { row: LeadRow; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async (tag: LeadContactTagCode | null) => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/v1/leads/${encodeURIComponent(row.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ contact_tag: tag }),
      });
      const body = (await response.json().catch(() => null)) as { errors?: { message?: string }[] } | null;
      if (!response.ok) setError(body?.errors?.[0]?.message || "Не удалось сохранить отметку. Обновите список и попробуйте ещё раз.");
    } catch {
      setError("Сервер не ответил. Проверьте связь и попробуйте ещё раз.");
    }
    setBusy(false);
    onChanged();
  };

  return (
    <div className="grid gap-1.5">
      <span className="text-muted-foreground text-xs font-medium">Дозвон</span>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Дозвон ${row.name}`}>
        {LEAD_CONTACT_TAGS.map((tag) => {
          const active = row.contactTag === tag.code;
          return (
            <button
              key={tag.code}
              type="button"
              aria-pressed={active}
              disabled={busy || row.stageLocked}
              onClick={() => void save(active ? null : tag.code)}
              className={cn(
                "min-h-9 rounded-full border px-3 text-xs font-semibold transition-colors disabled:opacity-60",
                active ? TAG_ACTIVE_CLASS[tag.code] : "bg-card text-foreground hover:bg-muted",
              )}
            >
              {tag.name}
            </button>
          );
        })}
      </div>
      {error ? <p className="text-destructive text-xs">{error}</p> : null}
    </div>
  );
}

const sourceStyle = (color: string) => ({ "--crm-source": color }) as CSSProperties;

/**
 * Where the lead came from: a large coloured tag with its 3D icon and, under it, how the source was found.
 * Tapping the tag opens the list of sources; a pick is saved as the manager's choice (Owner, 2026-12-17).
 */
function SourceTag({ row, onChanged }: { row: LeadRow; onChanged: () => void }) {
  const view = sourceView(row.sourceTag, row.sourceDetail);
  const label = sourceChipLabel({ label: view.label, detail: view.detail, method: row.sourceMethod === "ai" ? "ai" : "rule" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (key: string) => {
    if (key === view.key) return;
    const [code, detail] = key.split(":");
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/v1/leads/${encodeURIComponent(row.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ source_tag_code: code, source_tag_detail: detail ?? null }),
      });
      if (!response.ok) setError("Не удалось сменить источник. Обновите список и попробуйте ещё раз.");
    } catch {
      setError("Сервер не ответил. Проверьте связь и попробуйте ещё раз.");
    }
    setBusy(false);
    onChanged();
  };
  // The Facebook-or-Instagram bucket is only for leads the rules could not split; a manager picks one of the two.
  const choices = LEAD_SOURCE_FILTERS.filter((key) => key !== "meta" || view.key === "meta");
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <label className="crm-source-tag" style={sourceStyle(view.color)} title="Сменить источник">
        {/* eslint-disable-next-line @next/next/no-img-element -- a 72px icon from /public, no resizing needed */}
        <img src={view.icon} alt="" aria-hidden="true" className="crm-source-icon" width={72} height={72} />
        <span>{label}</span>
        {busy ? <Spinner /> : <ChevronDownIcon className="crm-source-chevron" aria-hidden="true" />}
        <select aria-label={`Источник ${row.name}`} value={view.key} disabled={busy} onChange={(event) => void save(event.target.value)}>
          {choices.map((key) => {
            const [code, detail] = key.split(":");
            return <option key={key} value={key}>{sourceView(code, detail).label}</option>;
          })}
        </select>
      </label>
      {row.sourceReason ? <span className="crm-source-reason">{row.sourceReason}</span> : null}
      {error ? <p className="text-destructive w-full text-xs">{error}</p> : null}
    </div>
  );
}

function LeadCard({ row, stages, link, onChanged, onConvert }: { row: LeadRow; stages: LeadStage[]; link: Link_; onChanged: () => void; onConvert: (row: LeadRow) => void }) {
  const canConvert = !row.stageClosed && OPEN_LEAD_STATUSES.includes(row.statusCode);
  return (
    <Card className="py-4">
      <CardContent className="grid gap-4 px-4 md:grid-cols-[minmax(0,1fr)_240px]">
        <div className="min-w-0">
          <SourceTag row={row} onChanged={onChanged} />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <b className="truncate text-base">{row.name}</b>
            {row.isNew && !row.stageClosed ? <Pill tone="ok">новый</Pill> : null}
            <Pill tone={row.stageClosed ? "muted" : "info"}>{row.stageName}</Pill>
            {row.contactTag ? <Pill tone={LEAD_CONTACT_TAGS.find((tag) => tag.code === row.contactTag)?.tone}>{LEAD_CONTACT_TAGS.find((tag) => tag.code === row.contactTag)?.name}</Pill> : null}
          </div>
          <div className="text-muted-foreground mt-0.5 text-xs">
            {row.sourceLabel} · {dateTime(row.receivedAt)}
            {row.city ? ` · ${row.city}` : ""}
            {row.manager ? ` · ${row.manager}` : ""}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {row.phone ? (
              <a href={`tel:${row.phone}`} className="text-primary inline-flex min-h-8 items-center gap-1.5 font-semibold">
                <PhoneIcon className="size-4" /> {row.phone}
              </a>
            ) : null}
            {row.email ? (
              <a href={`mailto:${row.email}`} className="inline-flex min-h-8 min-w-0 items-center gap-1.5">
                <MailIcon className="text-muted-foreground size-4 shrink-0" /> <span className="truncate">{row.email}</span>
              </a>
            ) : null}
          </div>
          {row.company || row.person ? <div className="mt-1 text-sm">{[row.company, row.person].filter(Boolean).join(" · ")}</div> : null}
          {row.message ? <p className="bg-muted mt-2 rounded-lg p-2.5 text-sm whitespace-pre-wrap">{row.message}</p> : null}
          {row.beingConverted ? <p className="text-warning mt-2 text-xs font-medium">Проект по заявке уже оформляется</p> : null}
          <details className="text-muted-foreground mt-2 text-xs">
            <summary className="cursor-pointer">Отправка в Facebook и Google</summary>
            <dl className="mt-1 grid gap-1 break-words">
              {(["facebook", "google"] as const).map(provider => {
                const receipts = row.delivery?.[provider];
                return <div key={provider}>
                  <dt className="font-semibold">{provider === "facebook" ? "Facebook CAPI" : "Google Ads"}</dt>
                  {receipts?.length ? receipts.map((receipt, index) => (
                    <dd key={index}>{deliveryEventLabel(receipt.event_name)} · {receipt.status_label} · {receipt.processing_status === "not_queued" ? "записано" : "обновлено"} {dateTime(receipt.updated_at)}</dd>
                  )) : <dd>{receipts ? "Нет записи об отправке" : "Нет данных CRM"}</dd>}
                </div>;
              })}
            </dl>
          </details>
          {row.history.length ? (
            <details className="text-muted-foreground mt-2 text-xs">
              <summary className="cursor-pointer">История этапов · {row.history.length}</summary>
              {row.history.map((change, index) => (
                <div key={index} className="mt-1">
                  {dateTime(change.at)} · {change.stage}
                  {change.reason ? ` · ${change.reason}` : ""}
                </div>
              ))}
            </details>
          ) : null}
        </div>
        <div className="grid content-start gap-2">
          <ContactTagControl row={row} onChanged={onChanged} />
          <StageControl row={row} stages={stages} onChanged={onChanged} />
          {link?.archived ? (
            <span className="text-muted-foreground text-sm">Проект в архиве{link.number ? ` · ${link.number}` : ""}</span>
          ) : link?.projectId ? (
            <Button asChild>
              <Link href={`/crm/projects/${encodeURIComponent(link.projectId)}`}>Открыть проект{link.number ? ` ${link.number}` : ""}</Link>
            </Button>
          ) : canConvert ? (
            <Button onClick={() => onConvert(row)}>
              <PlusIcon /> Создать проект
            </Button>
          ) : null}
          {row.phone ? (
            <Button asChild variant="outline">
              <a href={`tel:${row.phone}`}>
                <PhoneIcon /> Позвонить
              </a>
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

type WorkingWindow = Window & { canonicalLeadRow?: (id: string) => unknown; convertLead?: (id: string) => Promise<void> };

export default function CrmLeadsPage() {
  const leads = useCrmData<LeadsData>("/api/v1/leads", { pollMs: 10000 });
  const links = useCrmData<CrmLeadLinks>("/api/v1/crm-ui/lead-links", { pollMs: 60000 });
  const [filter, setFilter] = useState("active");
  const [source, setSource] = useState("");
  const [query] = useCrmSearchQuery();
  const router = useRouter();

  const stages = leads.data?.stages ?? [];
  const rows = useMemo(() => leadRows(leads.data?.items ?? [], leads.data?.stages ?? []), [leads.data]);
  const chips = useMemo(() => leadFilters(rows, stages), [rows, stages]);
  const shown = useMemo(() => filterLeads(rows, filter, query, source), [rows, filter, query, source]);
  const report = useMemo(() => sourceReport(rows.map((row) => ({ code: row.sourceTag, createdAt: row.receivedAt, converted: row.converted }))), [rows]);
  const sources = useMemo(() => leadSourceSummary(rows), [rows]);
  const reload = () => {
    void leads.reload();
    void links.reload();
  };

  // «Создать проект» is the working CRM's own conversion (client match, project number, reservation of the lead).
  // It runs in the ONE working CRM of this visit, shown as the leads section, and the new project then opens at
  // its own address /crm/projects/<id> — not a second CRM in a side panel with a card inside it (Owner, 2026-12-08).
  const convert = (lead: LeadRow) => {
    router.push("/crm/section/leads");
    void runInWorkingCrm<WorkingWindow, void>(
      // Only once the frame stands on the leads section: switching to it closes any open window, so a
      // client choice opened earlier would vanish and leave the conversion hanging.
      (win) => win.document.querySelector(".app-shell")?.getAttribute("data-view") === "leads" && Boolean(win.convertLead && win.canonicalLeadRow?.(lead.id)),
      (win) => void win.convertLead?.(lead.id),
      60000,
    ).then((done) => {
      // This screen has already given way to the leads section, so the person is told there.
      if (done === null) window.alert("Рабочая CRM не успела открыться. Нажмите «Создать проект» ещё раз.");
    });
  };

  return (
    <div>
      <PageHeader title="Новые лиды" sub={leads.data ? `Активных: ${rows.filter((row) => !row.stageClosed).length} · всего ${rows.length}` : "Заявки с сайта, звонков и рекламы"} loading={leads.loading} onReload={reload}>
        <NewLeadButton onCreated={reload} />
      </PageHeader>
      <LoadError message={leads.error} />
      {!leads.data && leads.loading ? <LoadingBlock /> : null}
      {leads.data ? (
        <>
          <div className="no-scrollbar -mx-3 mb-4 flex gap-2 overflow-x-auto px-3 pb-1 lg:mx-0 lg:flex-wrap lg:px-0" role="tablist" aria-label="Этап лида">
            {chips.map((chip) => {
              const active = chip.id === filter;
              return (
                <button
                  key={chip.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(chip.id)}
                  className={cn("flex min-h-10 shrink-0 items-center gap-2 rounded-full border px-3 text-sm font-semibold", active ? "bg-primary text-primary-foreground border-primary" : "bg-card text-foreground")}
                >
                  {chip.title}
                  <span className={cn("tabular-nums", active ? "opacity-90" : "text-muted-foreground")}>{chip.count}</span>
                </button>
              );
            })}
          </div>
          <ol className="crm-source-stages" aria-label="Источник">
            <li>
              <button type="button" aria-pressed={source === ""} className="crm-overview-stage crm-source-stage" style={sourceStyle("#8FD0B4")} onClick={() => setSource("")}>
                <span className="crm-overview-stage-name">Все источники</span>
                <b className="crm-overview-stage-count">{rows.length}</b>
                <span className="crm-source-share">все лиды</span>
              </button>
            </li>
            {LEAD_SOURCE_FILTERS.map((key) => {
              const count = rows.filter((row) => row.sourceKey === key).length;
              if (!count && source !== key) return null;
              const [code, detail] = key.split(":");
              const view = sourceView(code, detail);
              return (
                <li key={key}>
                  <button type="button" aria-pressed={source === key} className="crm-overview-stage crm-source-stage" style={sourceStyle(view.color)} onClick={() => setSource(source === key ? "" : key)}>
                    <span className="crm-overview-stage-name">{view.label}</span>
                    <b className="crm-overview-stage-count">{count}</b>
                    <span className="crm-source-share">{rows.length ? `${Math.round((count / rows.length) * 100)}% лидов` : "—"}</span>
                  </button>
                </li>
              );
            })}
          </ol>
          <details className="rp-crm-surface mb-4 rounded-xl border px-3 py-2 text-sm">
            <summary className="cursor-pointer font-semibold">Лиды и проекты по источнику · 7 / 30 / 90 дней</summary>
            <div className="mt-2 grid gap-3 md:grid-cols-3">
              {([7, 30, 90] as const).map((days) => (
                <div key={days}>
                  <b>{days} дней</b>
                  <ul className="mt-1 text-xs">
                    {report[days].length ? report[days].map((item) => (
                      <li key={item.code} className="flex justify-between gap-2 border-t py-1">
                        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full" aria-hidden="true" style={{ backgroundColor: item.color, boxShadow: `0 0 6px ${item.color}` }} />{item.label}</span>
                        <span className="tabular-nums">{item.leads} лид. · {item.conversions} проект.</span>
                      </li>
                    )) : <li className="text-muted-foreground">Нет</li>}
                  </ul>
                </div>
              ))}
            </div>
          </details>
          {sources.length ? (
            <details className="rp-crm-surface mb-4 rounded-xl border px-3 py-2 text-sm">
              <summary className="cursor-pointer font-semibold">Дозвон по источникам · {rows.filter((row) => row.contactTag).length} из {rows.length} отмечено</summary>
              {/* Phone: one line per source instead of a table wider than the screen. */}
              <ul className="mt-2 grid gap-2 text-xs md:hidden">
                {sources.map((item) => (
                  <li key={item.source} className="border-t pt-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <b className="min-w-0 break-words">{item.label}</b>
                      <span className="shrink-0 tabular-nums">{item.total} лид.</span>
                    </div>
                    <div className="text-muted-foreground mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                      {LEAD_CONTACT_TAGS.filter((tag) => item.byTag[tag.code]).map((tag) => (
                        <span key={tag.code}>
                          {tag.name}: <b className="text-foreground tabular-nums">{item.byTag[tag.code]}</b>
                        </span>
                      ))}
                      {item.untagged ? <span>Не звонили: <b className="text-foreground tabular-nums">{item.untagged}</b></span> : null}
                    </div>
                  </li>
                ))}
              </ul>
              <div className="mt-2 overflow-x-auto max-md:hidden">
              <table className="w-full min-w-[520px] text-xs">
                <thead className="text-muted-foreground">
                  <tr className="text-left">
                    <th className="py-1 font-medium">Источник</th>
                    <th className="py-1 text-right font-medium">Лидов</th>
                    {LEAD_CONTACT_TAGS.map((tag) => <th key={tag.code} className="py-1 text-right font-medium">{tag.name}</th>)}
                    <th className="py-1 text-right font-medium">Не звонили</th>
                  </tr>
                </thead>
                <tbody>
                  {sources.map((item) => (
                    <tr key={item.source} className="border-t">
                      <td className="py-1 font-medium">{item.label}</td>
                      <td className="py-1 text-right tabular-nums">{item.total}</td>
                      {LEAD_CONTACT_TAGS.map((tag) => <td key={tag.code} className="py-1 text-right tabular-nums">{item.byTag[tag.code] || ""}</td>)}
                      <td className="text-muted-foreground py-1 text-right tabular-nums">{item.untagged || ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </details>
          ) : null}
          {shown.length ? (
            <div className="grid gap-3">
              {shown.map((row) => (
                <LeadCard key={row.id} row={row} stages={stages} link={links.data?.links[row.id]} onChanged={reload} onConvert={convert} />
              ))}
            </div>
          ) : (
            <p className="text-muted-foreground rounded-lg border border-dashed p-8 text-center text-sm">{rows.length ? "По этому фильтру лидов нет." : "Лидов пока нет. Нажмите «Новый лид», чтобы записать заявку."}</p>
          )}
        </>
      ) : null}

    </div>
  );
}
