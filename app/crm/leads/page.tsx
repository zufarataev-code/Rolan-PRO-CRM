"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDownIcon, MailIcon, PhoneIcon, PlusIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { deliveryEventLabel } from "@/features/sales/lead-delivery";
import { dateTime } from "@/features/crm-shell/format";
import { CrmPeriodFilter, useCrmPeriod } from "@/features/crm-shell/period-filter";
import { projectPeriodRange } from "@/features/crm-shell/project-period";
import { filterLeads, LEAD_CONTACT_TAGS, LEAD_SCALE, leadFilters, leadRows, leadScaleStep, leadSourceSummary, OPEN_LEAD_STATUSES, REASON_STAGES, type ApiLead, type LeadContactTagCode, type LeadRow, type LeadStage } from "@/features/crm-shell/leads";
import { LEAD_SOURCE_FILTERS, sourceChipLabel, sourceReport, sourceView } from "@/features/leads/source-tag";
import type { CrmLeadLinks } from "@/features/crm-shell/types";
import { NewLeadButton } from "@/features/crm-shell/new-lead-button";
import { LeadAnalyticsPanel } from "@/features/crm-shell/lead-analytics-panel";
import { LeadHistoryImport, LeadReconciledHistory } from "@/features/crm-shell/lead-reconciled-history";
import { CallHistory, LeadCallButton, LeadCardForm, type LeadCallMode } from "@/features/crm-shell/lead-call";
import { LeadMessages } from "@/features/crm-shell/lead-messages";
import { LeadTouchTracker } from "@/features/crm-shell/lead-touches";
import { LeadCallback } from "@/features/crm-shell/lead-callback";
import { LeadNotes, LeadNotesChip } from "@/features/crm-shell/staff-notes";
import { leadToShow } from "@/features/crm-shell/task-links";
import { leadMeasureGaps } from "@/features/sales/lead-measure-ready";
import { LoadError, LoadingBlock, PageHeader } from "@/features/crm-shell/ui";
import { DoNotCallSwitch, type DoNotCallMarks } from "@/features/pwi-phone/do-not-call-switch";
import type { DoNotCallMark } from "@/features/pwi-phone/service";
import { useCrmSearchQuery } from "@/features/crm-shell/top-bar";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { runInWorkingCrm } from "@/features/crm-shell/working-frame";
import { cn } from "@/lib/utils";

type LeadsData = { items: ApiLead[]; summary?: ApiLead[]; matched?: number; next_offset?: number | null; stages: LeadStage[]; can_import_history?: boolean };
type Link_ = CrmLeadLinks["links"][string] | undefined;

/** Saves a change to one lead through the same endpoint and rules as the working CRM; returns the error text. */
async function patchLead(id: string, body: Record<string, unknown>, fallback: string) {
  try {
    const response = await fetch(`/api/v1/leads/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(body),
    });
    if (response.ok) return "";
    const answer = (await response.json().catch(() => null)) as { errors?: { message?: string }[] } | null;
    return answer?.errors?.[0]?.message || fallback;
  } catch {
    return "Сервер не ответил. Проверьте связь и попробуйте ещё раз.";
  }
}

const stepStyle = (color: string) => ({ "--crm-step": color }) as CSSProperties;

/**
 * «Отправить клиенту анкету» (Owner, 2026-12-19): an SMS with a link where the client types the name, email and the
 * site address themselves; the answers land in this card. Asks once before sending, because it reaches the client.
 */
function SendCardLink({ row, onSent }: { row: LeadRow; onSent: () => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const send = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/v1/leads/${encodeURIComponent(row.id)}/card-link`, { method: "POST", credentials: "same-origin" });
      const answer = (await response.json().catch(() => null)) as { data?: { message?: string }; errors?: { message?: string }[] } | null;
      if (!response.ok) setError(answer?.errors?.[0]?.message || "Анкета не ушла. Попробуйте ещё раз.");
      else {
        setNote(answer?.data?.message || "Анкета отправлена клиенту.");
        setAsking(false);
        onSent();
      }
    } catch {
      setError("Сервер не ответил. Проверьте связь и попробуйте ещё раз.");
    }
    setBusy(false);
  };
  return (
    <div className="mt-1 text-xs" data-lead-card-link>
      {note ? <p className="text-muted-foreground font-medium">{note}</p> : asking ? (
        <div className="flex flex-wrap items-center gap-2">
          <span>Отправить клиенту SMS со ссылкой на анкету на {row.phone}?</span>
          <Button size="sm" disabled={busy} onClick={() => void send()}>{busy ? "Отправляю…" : "Отправить"}</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setAsking(false)}>Отмена</Button>
        </div>
      ) : (
        <button type="button" className="text-primary inline-flex min-h-8 items-center font-medium underline-offset-2 hover:underline" onClick={() => setAsking(true)}>
          Отправить клиенту анкету по SMS — пусть сам впишет имя, email и адрес
        </button>
      )}
      {error ? <p className="text-destructive mt-1 font-medium" role="alert">{error}</p> : null}
    </div>
  );
}

/**
 * The lead's stage as a scale beside its name (Owner, 2026-12-17): tap a step to move the lead there.
 * «Проект» is reached through «Создать проект»; closing a lead (lost, spam, not qualified) asks for a reason.
 */
function StageScale({ row, stages, canConvert, onConvert, onChanged }: { row: LeadRow; stages: LeadStage[]; canConvert: boolean; onConvert: () => void; onChanged: () => void }) {
  const [pending, setPending] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const step = leadScaleStep(row);
  const projectReached = step === LEAD_SCALE.length - 1;

  const save = async (code: string, why?: string) => {
    setBusy(true);
    setError("");
    const problem = await patchLead(row.id, { pipeline_status_code: code, expected_status_codes: [row.statusCode], stage_reason: why }, "Не удалось сменить этап. Обновите список и попробуйте ещё раз.");
    setError(problem);
    if (!problem) {
      setPending("");
      setReason("");
    }
    setBusy(false);
    onChanged();
  };

  const choose = (code: string) => {
    if (!code || code === row.stageCode) return setPending("");
    if (REASON_STAGES.includes(code)) return setPending(code);
    void save(code);
  };

  const closeChoices = stages.filter((stage) => REASON_STAGES.includes(stage.code));
  const closedReason = step < 0 ? [...row.history].reverse().find((change) => change.reason)?.reason : "";

  return (
    <div className="mt-3 grid gap-1.5">
      {step < 0 ? (
        <span className="crm-lead-closed">
          {row.stageName}
          {closedReason ? ` · ${closedReason}` : ""}
        </span>
      ) : null}
      <ol className="crm-lead-scale" aria-label={`Этап лида ${row.name}`}>
        {LEAD_SCALE.map((item, index) => {
          const state = index < step ? "done" : index === step ? "now" : undefined;
          const disabled = row.stageLocked || busy || (item.manual ? projectReached : !canConvert);
          return (
            <li key={item.code}>
              <button
                type="button"
                data-state={state}
                aria-current={index === step ? "step" : undefined}
                disabled={disabled}
                title={item.manual ? item.label : "Создать проект"}
                style={stepStyle(item.color)}
                onClick={() => (item.manual ? choose(item.code) : onConvert())}
              >
                {item.label}
              </button>
            </li>
          );
        })}
        {step >= 0 && !projectReached && !row.stageLocked ? (
          <li className="crm-lead-close">
            <select aria-label={`Закрыть лид ${row.name}`} value={pending} disabled={busy} onChange={(event) => choose(event.target.value)}>
              <option value="">Закрыть…</option>
              {closeChoices.map((stage) => (
                <option key={stage.code} value={stage.code}>
                  {stage.name}
                </option>
              ))}
            </select>
          </li>
        ) : null}
      </ol>
      {pending ? (
        <div className="flex flex-wrap gap-2">
          <input
            value={reason}
            maxLength={500}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Причина (обязательно)"
            aria-label="Причина"
            className="bg-card focus-visible:ring-ring/40 h-10 min-w-0 flex-1 rounded-lg border px-3 text-sm outline-none focus-visible:ring-[3px]"
          />
          <Button size="sm" className="h-10" disabled={busy || !reason.trim()} onClick={() => void save(pending, reason.trim())}>
            {busy ? <Spinner /> : null} Закрыть лид
          </Button>
          <Button size="sm" variant="ghost" className="h-10" disabled={busy} onClick={() => setPending("")}>
            Отмена
          </Button>
        </div>
      ) : null}
      {busy && !pending ? <Spinner /> : null}
      {error ? <p className="text-destructive text-xs">{error}</p> : null}
    </div>
  );
}

const CONTACT_COLORS: Record<LeadContactTagCode | "none", string> = {
  none: "#64748B",
  REACHED: "#059669",
  NOT_REACHED: "#D97706",
  WRONG_PHONE: "#DC2626",
};

/** Call outcome as a drop-down list: without a saved tag, reached, not reached, wrong number. The stage follows on the server. */
function ContactSelect({ row, onChanged }: { row: LeadRow; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = LEAD_CONTACT_TAGS.find((tag) => tag.code === row.contactTag);

  const save = async (tag: LeadContactTagCode | null) => {
    setBusy(true);
    setError("");
    setError(await patchLead(row.id, { contact_tag: tag }, "Не удалось сохранить отметку. Обновите список и попробуйте ещё раз."));
    setBusy(false);
    onChanged();
  };

  return (
    <div className="grid gap-1">
      <label className="crm-lead-dozvon" style={{ "--crm-dz": CONTACT_COLORS[row.contactTag ?? "none"] } as CSSProperties}>
        <span>
          <small>Дозвон</small>
          {current?.name ?? "Нет отметки"}
        </span>
        {busy ? <Spinner /> : <ChevronDownIcon className="size-4 opacity-70" aria-hidden="true" />}
        <select
          aria-label={`Дозвон ${row.name}`}
          value={row.contactTag ?? ""}
          disabled={busy || row.stageLocked}
          onChange={(event) => void save((event.target.value || null) as LeadContactTagCode | null)}
        >
          <option value="">Нет отметки</option>
          {LEAD_CONTACT_TAGS.map((tag) => (
            <option key={tag.code} value={tag.code}>
              {tag.name}
            </option>
          ))}
        </select>
      </label>
      {error ? <p className="text-destructive text-xs">{error}</p> : null}
    </div>
  );
}

const sourceStyle = (color: string) => ({ "--crm-source": color }) as CSSProperties;

/**
 * Where the lead came from: a small coloured tag with its 3D icon beside the name.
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
    setError(await patchLead(row.id, { source_tag_code: code, source_tag_detail: detail ?? null }, "Не удалось сменить источник. Обновите список и попробуйте ещё раз."));
    setBusy(false);
    onChanged();
  };
  // The Facebook-or-Instagram bucket is only for leads the rules could not split; a manager picks one of the two.
  const choices = LEAD_SOURCE_FILTERS.filter((key) => key !== "meta" || view.key === "meta");
  return (
    <>
      <label className="crm-source-tag crm-source-tag-mini" style={sourceStyle(view.color)} title={row.sourceReason ? `${row.sourceReason}. Нажмите, чтобы сменить источник` : "Сменить источник"}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a 72px icon from /public, no resizing needed */}
        <img src={view.icon} alt="" aria-hidden="true" className="crm-source-icon" width={72} height={72} />
        <span>{label}</span>
        {busy ? <Spinner /> : null}
        <select aria-label={`Источник ${row.name}`} value={view.key} disabled={busy} onChange={(event) => void save(event.target.value)}>
          {choices.map((key) => {
            const [code, detail] = key.split(":");
            return <option key={key} value={key}>{sourceView(code, detail).label}</option>;
          })}
        </select>
      </label>
      {error ? <p className="text-destructive w-full text-xs">{error}</p> : null}
    </>
  );
}

/** What the lead card still lacks before a measurement can be set (Owner, 2026-12-17). */
function cardGaps(row: LeadRow) {
  const card = row.card;
  return leadMeasureGaps({
    customer_type: card.company ? "B2B" : "B2C",
    first_name: card.firstName,
    last_name: card.lastName,
    email: card.email,
    company_name: card.company ? card.companyName : null,
    site_address: card.siteAddress,
    legal_address: card.legalAddress,
    legal_address_same: card.legalSame,
  });
}

function LeadCard({ row, stages, link, callMode, doNotCall, onDoNotCall, fill, show, notesCount, onChanged, onConvert }: { row: LeadRow; stages: LeadStage[]; link: Link_; callMode: LeadCallMode | null; doNotCall?: DoNotCallMark; onDoNotCall: () => void; fill?: boolean; show?: boolean; notesCount?: number; onChanged: () => void; onConvert: (row: LeadRow) => void }) {
  const canConvert = !row.stageClosed && OPEN_LEAD_STATUSES.includes(row.statusCode) && !link?.projectId;
  const [editing, setEditing] = useState(false);
  const [askedToFill, setAskedToFill] = useState(false);
  const [callTick, setCallTick] = useState(0);
  const [noteCount, setNoteCount] = useState(notesCount ?? 0);
  const gaps = cardGaps(row);
  const ref = useRef<HTMLDivElement>(null);
  // Sent here from the working CRM (#lead=<id>) because the card is not filled: open its form and show it.
  useEffect(() => {
    if (!fill) return;
    setAskedToFill(true);
    setEditing(true);
    ref.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [fill]);
  // Sent here from a task (#show=<id>): only bring the card into view.
  useEffect(() => {
    if (show) ref.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [show]);
  // «Создать проект» goes straight on, whatever the card still lacks (2026-12-19): the card is needed before the
  // measurement, and the measurement dialog in the project asks for what is missing. Never back to this form.
  const convert = () => onConvert(row);
  return (
    <div ref={ref} className="scroll-mt-20">
    <Card className={cn("py-4", show && "ring-primary ring-2")}>
      <CardContent className="grid gap-4 px-4 md:grid-cols-[minmax(0,1fr)_210px]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <b className="min-w-0 truncate text-base">{row.name}</b>
            <LeadNotesChip count={noteCount} />
            <SourceTag row={row} onChanged={onChanged} />
            <span className="text-muted-foreground text-xs sm:ml-auto">
              {dateTime(row.receivedAt)}
              {row.manager ? ` · ${row.manager}` : ""}
            </span>
          </div>
          <StageScale row={row} stages={stages} canConvert={canConvert} onConvert={convert} onChanged={onChanged} />
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {row.phone ? (
              <span className="text-primary inline-flex min-h-8 items-center gap-1.5 font-semibold">
                <PhoneIcon className="size-4" /> {row.phone}
              </span>
            ) : null}
            {row.email ? (
              <a href={`mailto:${row.email}`} className="inline-flex min-h-8 min-w-0 items-center gap-1.5">
                <MailIcon className="text-muted-foreground size-4 shrink-0" /> <span className="truncate">{row.email}</span>
              </a>
            ) : null}
            {row.city ? <span className="text-muted-foreground inline-flex min-h-8 items-center">{row.city}</span> : null}
          </div>
          {row.company || row.person ? <div className="mt-1 text-sm">{[row.company, row.person].filter(Boolean).join(" · ")}</div> : null}
          {row.card.siteAddress ? <div className="text-muted-foreground mt-1 text-sm">Объект: {row.card.siteAddress}</div> : null}
          {row.message ? <p className="bg-muted mt-2 rounded-lg p-2.5 text-sm whitespace-pre-wrap">{row.message}</p> : null}
          <LeadNotes leadId={row.id} onCount={setNoteCount} />
          {editing ? (
            <>
              {askedToFill && gaps.length ? <p className="text-warning mt-2 text-xs font-medium">Чтобы назначить замер, дозаполните карточку клиента.</p> : null}
              <LeadCardForm
                leadId={row.id}
                card={row.card}
                onCancel={() => setEditing(false)}
                onSaved={() => {
                  setEditing(false);
                  setAskedToFill(false);
                  onChanged();
                }}
              />
            </>
          ) : !row.stageClosed ? (
            <button type="button" className={cn("mt-2 inline-flex min-h-8 items-center text-xs font-medium underline-offset-2 hover:underline", gaps.length ? "text-warning" : "text-muted-foreground")} onClick={() => setEditing(true)}>
              {gaps.length ? `Карточка клиента · для замера не хватает: ${gaps.join(", ")}` : "Карточка клиента заполнена · изменить"}
            </button>
          ) : null}
          {row.phone && gaps.length && !row.stageClosed && !editing ? <SendCardLink row={row} onSent={() => setCallTick((tick) => tick + 1)} /> : null}
          <LeadTouchTracker leadId={row.id} refreshKey={callTick} />
          <LeadMessages leadId={row.id} onSent={() => setCallTick((tick) => tick + 1)} />
          {row.phone ? <CallHistory path={`/api/v1/leads/${encodeURIComponent(row.id)}/calls`} refreshKey={callTick} /> : null}
          {row.reconciliation ? <LeadReconciledHistory snapshot={row.reconciliation} /> : null}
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
          <ContactSelect row={row} onChanged={onChanged} />
          {row.phone ? <LeadCallButton leadId={row.id} phone={row.phone} mode={callMode} onCalled={() => setCallTick((tick) => tick + 1)} /> : null}
          {row.phone ? <DoNotCallSwitch entity="lead" id={row.id} mark={doNotCall} onChanged={onDoNotCall} /> : null}
          {!row.stageClosed ? <LeadCallback leadId={row.id} onChanged={() => setCallTick((tick) => tick + 1)} /> : null}
          {link?.archived ? (
            <span className="text-muted-foreground text-sm">Проект в архиве{link.number ? ` · ${link.number}` : ""}</span>
          ) : link?.projectId ? (
            <Button asChild>
              <Link href={`/crm/projects/${encodeURIComponent(link.projectId)}?returnTo=${encodeURIComponent("/crm/leads")}`}>Открыть проект{link.number ? ` ${link.number}` : ""}</Link>
            </Button>
          ) : canConvert ? (
            <Button onClick={convert}>
              <PlusIcon /> Создать проект
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
    </div>
  );
}

type WorkingWindow = Window & { canonicalLeadRow?: (id: string) => unknown; convertLead?: (id: string) => Promise<void> };

export default function CrmLeadsPage() {
  const [filter, setFilter] = useState("active");
  const [source, setSource] = useState("");
  const [query] = useCrmSearchQuery();
  const [periodChoice, setPeriodChoice] = useState({ unit: "all", offset: 0 });
  const periodRange = projectPeriodRange(periodChoice.unit as "day" | "week" | "month" | "year" | "all", periodChoice.offset);
  const leadsPath = `/api/v1/leads?limit=100&offset=0&filter=${encodeURIComponent(filter)}&source=${encodeURIComponent(source)}&q=${encodeURIComponent(query)}${periodRange ? `&from=${encodeURIComponent(periodRange[0].toISOString())}&to=${encodeURIComponent(periodRange[1].toISOString())}` : ""}`;
  const leads = useCrmData<LeadsData>(leadsPath, { pollMs: 30000 });
  const [moreItems, setMoreItems] = useState<ApiLead[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const links = useCrmData<CrmLeadLinks>("/api/v1/crm-ui/lead-links", { pollMs: 60000 });
  const callMode = useCrmData<LeadCallMode>("/api/v1/leads/call-mode", { pollMs: 300000 });
  const doNotCall = useCrmData<DoNotCallMarks>("/api/v1/do-not-call?entity=lead", { pollMs: 60000 });
  const router = useRouter();
  // #lead=<id>: the working CRM sends a lead here to fill its card before the measurement.
  const [fillId, setFillId] = useState("");
  // #show=<id>: a task sends its lead here to be seen (and called), without opening its form.
  const [showId, setShowId] = useState("");
  useEffect(() => {
    const read = () => {
      setShowId(leadToShow(window.location.hash));
      const match = /^#lead=(.+)$/.exec(window.location.hash);
      if (!match) return;
      setFillId(decodeURIComponent(match[1]));
      setFilter("active");
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  const stages = leads.data?.stages ?? [];
  const allRows = useMemo(() => leadRows(leads.data?.summary ?? leads.data?.items ?? [], leads.data?.stages ?? []), [leads.data]);
  const loadedItems = useMemo(() => [...(leads.data?.items ?? []), ...moreItems], [leads.data, moreItems]);
  useEffect(() => {
    setMoreItems([]);
    setNextOffset(leads.data?.next_offset ?? null);
  }, [leads.data]);
  // A closed lead stands under «Закрытые»; the chips switch once, so the person can still pick another.
  const shownLeadClosed = allRows.find((row) => row.id === showId)?.stageClosed;
  useEffect(() => {
    if (shownLeadClosed !== undefined) setFilter(shownLeadClosed ? "closed" : "active");
  }, [showId, shownLeadClosed]);
  // Everything below the period filter (stage chips, source tiles, the list) counts only the chosen days.
  const periodState = useCrmPeriod("leads", allRows, (row) => row.receivedAt);
  useEffect(() => {
    setPeriodChoice({ unit: periodState.choice.unit, offset: periodState.choice.offset });
  }, [periodState.choice]);
  const { rows } = periodState;
  const chips = useMemo(() => leadFilters(rows, stages), [rows, stages]);
  // The lead a task linked to stays on the list even when the saved period, source or search would hide it.
  const shown = useMemo(() => {
    const list = leadRows(loadedItems, stages);
    const linked = showId && !list.some((row) => row.id === showId) ? allRows.find((row) => row.id === showId) : undefined;
    return linked ? [linked, ...list] : list;
  }, [loadedItems, stages, allRows, showId]);
  const loadMore = async () => {
    if (nextOffset == null) return;
    const response = await fetch(`${leadsPath.replace("offset=0", `offset=${nextOffset}`)}`, { cache: "no-store", credentials: "same-origin" });
    const body = (await response.json().catch(() => null)) as { data?: LeadsData } | null;
    if (!response.ok || !body?.data) return;
    setMoreItems((current) => [...current, ...body.data!.items]);
    setNextOffset(body.data.next_offset ?? null);
  };
  const report = useMemo(() => sourceReport(rows.map((row) => ({ code: row.sourceTag, converted: row.converted }))), [rows]);
  const sources = useMemo(() => leadSourceSummary(rows), [rows]);
  const periodTitle = periodState.title;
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
      <PageHeader title="Новые лиды" sub={leads.data ? `Активных: ${allRows.filter((row) => !row.stageClosed).length} · всего ${allRows.length}` : "Заявки с сайта, звонков и рекламы"} loading={leads.loading} onReload={reload}>
        <NewLeadButton onCreated={reload} />
      </PageHeader>
      <LoadError message={leads.error} />
      {!leads.data && leads.loading ? <LoadingBlock /> : null}
      {leads.data ? (
        <>
          <CrmPeriodFilter state={periodState} label="Пришёл" />
          <LeadAnalyticsPanel rows={rows} links={links.data?.links} periodTitle={periodTitle}>
            <details className="rp-crm-surface rounded-xl border px-3 py-2 text-sm">
              <summary className="cursor-pointer font-semibold">Лиды и проекты по источнику · {periodTitle.toLowerCase()}</summary>
              <ul className="mt-2 text-xs md:max-w-md">
                {report.length ? report.map((item) => (
                  <li key={item.code} className="flex justify-between gap-2 border-t py-1">
                  <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full" aria-hidden="true" style={{ backgroundColor: item.color, boxShadow: `0 0 6px ${item.color}` }} />{item.label}</span>
                  <span className="tabular-nums">{item.leads} лид. · {item.conversions} проект.</span>
                </li>
                )) : <li className="text-muted-foreground">Нет</li>}
              </ul>
            </details>
            {sources.length ? (
              <details className="rp-crm-surface rounded-xl border px-3 py-2 text-sm">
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
                        {item.untagged ? <span>Нет отметки: <b className="text-foreground tabular-nums">{item.untagged}</b></span> : null}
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
                      <th className="py-1 text-right font-medium">Нет отметки</th>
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
          </LeadAnalyticsPanel>
          <div className="no-scrollbar -mx-3 mb-3 flex gap-2 overflow-x-auto px-3 pb-1 lg:mx-0 lg:flex-wrap lg:gap-1.5 lg:px-0 lg:pb-0" role="tablist" aria-label="Этап лида">
            {chips.map((chip) => {
              const active = chip.id === filter;
              return (
                <button
                  key={chip.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(chip.id)}
                  className={cn("flex min-h-10 shrink-0 items-center gap-2 rounded-full border px-3 text-sm font-semibold lg:min-h-8 lg:gap-1.5 lg:px-2.5 lg:text-[13px]", active ? "bg-primary text-primary-foreground border-primary" : "bg-card text-foreground")}
                >
                  {chip.title}
                  <span className={cn("tabular-nums", active ? "opacity-90" : "text-muted-foreground")}>{chip.count}</span>
                </button>
              );
            })}
          </div>
          <ol className="crm-source-stages crm-lead-sources" aria-label="Источник">
            <li>
              <button type="button" aria-pressed={source === ""} className="crm-overview-stage crm-source-stage" style={sourceStyle("#8FD0B4")} onClick={() => setSource("")}>
                <span className="crm-overview-stage-name">Все источники</span>
                <b className="crm-overview-stage-count">{rows.length}</b>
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
                    <span className="crm-source-share">{rows.length ? `${Math.round((count / rows.length) * 100)}%` : "—"}</span>
                  </button>
                </li>
              );
            })}
          </ol>
          {shown.length ? (
            <div className="grid gap-3">
              {shown.map((row) => (
                <LeadCard key={row.id} row={row} stages={stages} link={links.data?.links[row.id]} callMode={callMode.data} doNotCall={doNotCall.data?.marks[row.id]} onDoNotCall={doNotCall.reload} fill={row.id === fillId} show={row.id === showId} onChanged={reload} onConvert={convert} />
              ))}
            </div>
          ) : (
            <p className="text-muted-foreground rounded-lg border border-dashed p-8 text-center text-sm">{allRows.length ? (rows.length ? "По этому фильтру лидов нет." : `За период «${periodTitle}» лидов нет.`) : "Лидов пока нет. Нажмите «Новый лид», чтобы записать заявку."}</p>
          )}
          {nextOffset != null ? (
            <div className="mt-3 flex justify-center">
              <Button type="button" variant="outline" onClick={() => void loadMore()}>Показать ещё</Button>
            </div>
          ) : null}
          {/* A rare owner's tool: under the list, not between the filters and the leads. */}
          {leads.data.can_import_history ? <div className="mt-4"><LeadHistoryImport onSaved={reload} /></div> : null}
        </>
      ) : null}

    </div>
  );
}
