/**
 * Historical evidence is not a pipeline transition. These observations never
 * trigger SMS, calls, campaign events, payments, or manager assignments.
 */
export const LEAD_RECONCILIATION_ACTION = "lead.history_reconciled";
export const HISTORY_CHANNELS = ["zadarma_recording", "callrail", "email", "sms", "whatsapp"] as const;
export type HistoryChannel = typeof HISTORY_CHANNELS[number];
export const HISTORY_DIRECTIONS = ["in", "out", "unknown"] as const;
export type HistoryDirection = typeof HISTORY_DIRECTIONS[number];
export const HISTORY_DECISIONS = ["review", "attempt_observed", "response_observed", "declined", "no_evidence"] as const;
export type HistoryDecision = typeof HISTORY_DECISIONS[number];

// A source-side stage is not a CRM transition or a confirmed conversion.
export const TINTWIZ_EVIDENCE_STAGES = ["consultation_pending", "proposal_sent", "proposal_viewed"] as const;
export type TintWizEvidenceStage = typeof TINTWIZ_EVIDENCE_STAGES[number];
export const TINTWIZ_STAGE_LABEL: Record<TintWizEvidenceStage, string> = {
  consultation_pending: "Ожидает консультации", proposal_sent: "КП отправлено", proposal_viewed: "КП просмотрено",
};
export type TintWizStageEvidence = { stage: TintWizEvidenceStage; project_ref: string; match: "contact_only" };


export type HistoricalTouch = {
  at: string;
  channel: HistoryChannel;
  direction: HistoryDirection;
  source_ref: string;
  detail: string;
};

export type LeadHistorySnapshot = {
  checked_at: string;
  decision: HistoryDecision;
  decision_detail: string;
  next_action: string;
  next_touch_at: string | null;
  events: HistoricalTouch[];
  tintwiz_stage?: TintWizStageEvidence;
};

export type HistoryInput = LeadHistorySnapshot & {
  identity: { name: string; phone: string; email: string; created_minute: string };
};

export type HistoryLead = {
  lead_id: string;
  name: string;
  phone: string | null;
  email: string | null;
  created_at: Date;
  updated_at: Date;
};

const asObject = (x: unknown): Record<string, unknown> | null =>
  x !== null && typeof x === "object" && !Array.isArray(x) ? x as Record<string, unknown> : null;

const short = (value: unknown, max: number) =>
  typeof value === "string" && value.trim().length <= max ? value.trim() : null;

const normalizeName = (s: string) => s.trim().normalize("NFKC").replace(/\s+/g, " ").toLowerCase();
const normalizePhone = (s: string | null) => {
  const digits = (s ?? "").replace(/\D/g, "");
  return digits.length === 10 || (digits.length === 11 && digits.startsWith("1")) ? digits.slice(-10) : "";
};
const normalizeEmail = (s: string | null) => (s ?? "").trim().toLowerCase();

const date = (value: unknown): string | null => {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,6})?)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
};

export function normalizeSnapshot(value: unknown, now = Date.now()): LeadHistorySnapshot | null {
  const x = asObject(value);
  if (!x) return null;
  const checked = date(x.checked_at);
  const decision = x.decision as HistoryDecision;
  const detail = short(x.decision_detail, 600);
  const next = short(x.next_action, 400);
  const due = x.next_touch_at === null ? null : date(x.next_touch_at);
  if (!checked || Date.parse(checked) > now + 60_000 || !HISTORY_DECISIONS.includes(decision) ||
      detail === null || next === null || !next || (x.next_touch_at !== null && !due) ||
      !Array.isArray(x.events) || x.events.length > 100) return null;
  if ((decision === "declined" && due !== null) || (decision === "no_evidence" && x.events.length !== 0)) return null;
  const touches = new Map<string, HistoricalTouch>();
  for (const raw of x.events) {
    const e = asObject(raw);
    if (!e) return null;
    const at = date(e.at);
    const channel = e.channel as HistoryChannel;
    const direction = e.direction as HistoryDirection;
    const source_ref = short(e.source_ref, 180);
    const detail = short(e.detail, 500);
    if (!at || Date.parse(at) > Date.parse(checked) + 60_000 || !HISTORY_CHANNELS.includes(channel) ||
        !HISTORY_DIRECTIONS.includes(direction) || !source_ref || detail === null) return null;
    // Source references sometimes identify a conversation/project, not a unique message.
    // Retain separate original timestamps; only remove byte-equivalent observations.
    const touch = {at, channel, direction, source_ref, detail};
    touches.set(JSON.stringify(touch), touch);
  }
  const events = [...touches.values()].sort((a, b) => a.at.localeCompare(b.at) || a.channel.localeCompare(b.channel) || a.source_ref.localeCompare(b.source_ref) || a.detail.localeCompare(b.detail));
  if (decision === "attempt_observed" && !events.some(e => e.direction === "out")) return null;
  if (["response_observed", "declined"].includes(decision) && !events.some(e => e.direction === "in" && ["email", "sms", "whatsapp"].includes(e.channel))) return null;
  let tintwiz_stage: TintWizStageEvidence | undefined;
  if (x.tintwiz_stage !== undefined) {
    const evidence = asObject(x.tintwiz_stage);
    const stage = evidence?.stage as TintWizEvidenceStage;
    const project_ref = short(evidence?.project_ref, 80);
    if (!evidence || !TINTWIZ_EVIDENCE_STAGES.includes(stage) || !project_ref || evidence.match !== "contact_only") return null;
    tintwiz_stage = { stage, project_ref, match: "contact_only" };
  }
  return { checked_at: checked, decision, decision_detail: detail, next_action: next, next_touch_at: due, events, ...(tintwiz_stage ? { tintwiz_stage } : {}) };
}

export function normalizeHistoryInput(value: unknown, now = Date.now()): HistoryInput | null {
  const x = asObject(value);
  const i = asObject(x?.identity);
  const snapshot = normalizeSnapshot(x, now);
  if (!i || !snapshot) return null;
  const name = short(i.name, 160);
  const phoneRaw = short(i.phone, 40);
  const emailRaw = short(i.email, 191);
  const created = date(i.created_minute);
  if (!name || phoneRaw === null || emailRaw === null || !created || (Date.parse(created) % 60_000 !== 0)) return null;
  const phone = normalizePhone(phoneRaw), email = normalizeEmail(emailRaw);
  if ((!phone && !email) || (phoneRaw && !phone) || (email && !email.includes("@"))) return null;
  if (Date.parse(snapshot.checked_at) < Date.parse(created) ||
      snapshot.events.some(e => Date.parse(e.at) < Date.parse(created) - 60_000)) return null;
  return { identity: { name: normalizeName(name), phone, email, created_minute: created }, ...snapshot };
}

/** Exact identity AND source creation minute, never a fuzzy contact join. */
export function historyMatches(input: HistoryInput, lead: HistoryLead): boolean {
  const i = input.identity;
  return normalizeName(lead.name) === i.name &&
    (!i.phone || normalizePhone(lead.phone) === i.phone) &&
    (!i.email || normalizeEmail(lead.email) === i.email) &&
    Math.floor(lead.created_at.getTime() / 60_000) === Math.floor(Date.parse(i.created_minute) / 60_000);
}

export function snapshotOf(row: HistoryInput): LeadHistorySnapshot {
  const { identity: _identity, ...snapshot } = row;
  return snapshot;
}

export function summarizeHistoricalTouches(snapshot: LeadHistorySnapshot) {
  const events = snapshot.events;
  return {
    first_observed: events[0] ?? null,
    first_outreach: events.find(e => e.direction === "out") ?? null,
    first_call: events.find(e => ["callrail", "zadarma_recording"].includes(e.channel)) ?? null,
    first_email: events.find(e => e.channel === "email" && e.direction === "out") ?? null,
    last_reply: [...events].reverse().find(e => e.direction === "in" && ["email", "sms", "whatsapp"].includes(e.channel)) ?? null,
  };
}
