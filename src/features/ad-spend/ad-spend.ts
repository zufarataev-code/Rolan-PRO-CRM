/**
 * «Расход на рекламу» (owner, 2026-12-28): what each ad account spent in a month, beside the leads it brought.
 * It is an analysis figure, not a payment. «Реклама» in «Прибыль» stays what was paid by card, and the two are never added.
 */
export const AD_CHANNELS = [
  { id: "google", label: "Google", tags: ["google_ads", "google_lead_form"] },
  { id: "facebook", label: "Facebook", tags: ["meta"] },
] as const;

export type AdChannelId = (typeof AD_CHANNELS)[number]["id"];

export type AdSpend = {
  total: number;
  smart: number | null;
  protective: number | null;
  /** What is left of the total after the two directions; null when no direction is written. */
  other: number | null;
  /** The last day the figure covers, «2026-12-27»; null means the whole month. */
  through: string | null;
};

export type AdSpendRow = { channel: AdChannelId; label: string; spend: AdSpend | null; leads: number; costPerLead: number | null };

export type AdSpendReport = {
  /** «2026-12». */
  month: string;
  /** Today in Los Angeles. */
  today: string;
  rows: AdSpendRow[];
  /** Only when every channel is written: otherwise the total would look complete and would not be. */
  total: { spend: number; leads: number; costPerLead: number | null } | null;
};

export type AdSpendInput = { channel: AdChannelId; month: string; total: number | null; smart: number | null; protective: number | null; through: string | null };

const MAX = 9_999_999.99;
const cents = (value: number) => Math.round(value * 100);
const fromCents = (value: number) => value / 100;

/** «6 001,81», «6,001.81» and «$6001.81» are the same sum. Empty is null, anything unclear is undefined. */
export function parseAmount(text: string): number | null | undefined {
  const raw = text.replace(/[\s\u00a0\u202f$]/g, "");
  if (!raw) return null;
  let plain: string;
  if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(raw)) plain = raw.replace(/,/g, "");
  else if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(raw)) plain = raw.replace(/\./g, "").replace(",", ".");
  else if (/^\d+([.,]\d{1,2})?$/.test(raw)) plain = raw.replace(",", ".");
  else return undefined;
  const value = Number(plain);
  return value <= MAX ? value : undefined;
}

/** The month of a chosen period, by its first and last day: the running one while the period is not over, else the one it ends in. */
export function monthOfPeriod(from: string | null, to: string | null, today: string) {
  if (!from || !to || !realDay(from) || !realDay(to) || from > to) return today.slice(0, 7);
  return (from <= today && today <= to ? today : to).slice(0, 7);
}

export function lastDayOf(month: string) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
}

export function nextDay(day: string) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

function realDay(day: string) {
  const at = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : NaN;
  return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === day;
}

/** What the owner may save. A total of null takes the record away. */
export function checkAdSpend(body: unknown): { ok: true; value: AdSpendInput } | { ok: false; message: string } {
  const no = (message: string) => ({ ok: false as const, message });
  if (!body || typeof body !== "object") return no("Пустой запрос.");
  const source = body as Record<string, unknown>;
  const channel = AD_CHANNELS.find((item) => item.id === source.channel)?.id;
  if (!channel) return no("Выбери Google или Facebook.");
  const month = typeof source.month === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(source.month) ? source.month : null;
  if (!month) return no("Месяц указан неверно.");
  const sums: Record<"total" | "smart" | "protective", number | null> = { total: null, smart: null, protective: null };
  for (const key of ["total", "smart", "protective"] as const) {
    const value = source[key];
    if (value == null) continue;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > MAX) return no("Сумма указана неверно. Пример: 1250,40.");
    sums[key] = fromCents(cents(value));
  }
  const { total, smart, protective } = sums;
  if (total == null) {
    if (smart != null || protective != null) return no("Впиши, сколько потрачено всего.");
    return { ok: true, value: { channel, month, total: null, smart: null, protective: null, through: null } };
  }
  if (cents(smart ?? 0) + cents(protective ?? 0) > cents(total)) return no("Смарт и защитная вместе больше, чем потрачено всего.");
  let through: string | null = null;
  if (source.through != null && source.through !== "") {
    if (typeof source.through !== "string" || !realDay(source.through) || source.through.slice(0, 7) !== month) return no("Число должно быть из этого месяца.");
    // The last day of the month is the whole month.
    through = source.through === lastDayOf(month) ? null : source.through;
  }
  return { ok: true, value: { channel, month, total, smart, protective, through } };
}

export function adSpendOf(record: { total: number; smart: number | null; protective: number | null; through: string | null }): AdSpend {
  const { total, smart, protective, through } = record;
  const split = smart != null || protective != null;
  return { total, smart, protective, through, other: split ? fromCents(cents(total) - cents(smart ?? 0) - cents(protective ?? 0)) : null };
}

const perLead = (spend: number, leads: number) => (leads > 0 ? fromCents(Math.round(cents(spend) / leads)) : null);

/** `leads` holds the Los Angeles day of each lead of the month and its source tag. */
export function adSpendReport(input: {
  month: string;
  today: string;
  spend: Partial<Record<AdChannelId, AdSpend>>;
  leads: readonly { day: string; tag: string }[];
}): AdSpendReport {
  const rows = AD_CHANNELS.map(({ id, label, tags }): AdSpendRow => {
    const spend = input.spend[id] ?? null;
    // The spend up to the 27th is compared with the leads up to the 27th.
    const until = spend?.through ?? lastDayOf(input.month);
    const leads = input.leads.filter((lead) => (tags as readonly string[]).includes(lead.tag) && lead.day.slice(0, 7) === input.month && lead.day <= until).length;
    return { channel: id, label, spend, leads, costPerLead: spend ? perLead(spend.total, leads) : null };
  });
  const full = rows.every((row) => row.spend);
  const spend = fromCents(rows.reduce((sum, row) => sum + cents(row.spend?.total ?? 0), 0));
  const leads = rows.reduce((sum, row) => sum + row.leads, 0);
  return { month: input.month, today: input.today, rows, total: full ? { spend, leads, costPerLead: perLead(spend, leads) } : null };
}
