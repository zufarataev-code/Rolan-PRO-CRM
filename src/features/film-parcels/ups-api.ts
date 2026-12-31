import { addDays, laDay, type ParcelNews, type ParcelStatus } from "./core";

/**
 * The official UPS tracking service. It answers by the number alone, so a number the owner hands over is followed even
 * when UPS writes no letters about it. The key is the owner's: «Центр управления» → UPS. The public tracking page is
 * never read by the CRM: UPS forbids programs there.
 */
export type UpsKey = { client_id: string; client_secret: string };
type Fetcher = typeof fetch;
type Row = Record<string, unknown>;

const HOST = "https://onlinetools.ups.com";
const TIMEOUT_MS = 12_000;

export class UpsApiError extends Error {
  constructor(readonly status: number) { super(`UPS answered ${status}.`); }
}

export async function upsToken(key: UpsKey, fetcher: Fetcher = fetch) {
  const response = await fetcher(`${HOST}/security/v1/oauth/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${Buffer.from(`${key.client_id}:${key.client_secret}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = (await response.json().catch(() => null)) as { access_token?: string } | null;
  if (!response.ok || !body?.access_token) throw new UpsApiError(response.status);
  return body.access_token;
}

export async function upsTrack(token: string, tracking: string, fetcher: Fetcher = fetch, now = new Date()): Promise<ParcelNews | null> {
  const response = await fetcher(`${HOST}/api/track/v1/details/${encodeURIComponent(tracking)}?locale=en_US`, {
    headers: { Authorization: `Bearer ${token}`, transId: `${tracking.slice(-8)}${now.getTime()}`.slice(0, 32), transactionSrc: "crm" },
    redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // UPS does not know the number yet: the label is made, the parcel is not handed over.
  if (response.status === 404) return null;
  if (!response.ok) throw new UpsApiError(response.status);
  return readUpsAnswer(await response.json().catch(() => null), tracking, now);
}

const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object") : []);
const row = (value: unknown): Row => (value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : {});
const day = (value: unknown) => { const match = String(value ?? "").match(/^(\d{4})(\d{2})(\d{2})$/); return match ? `${match[1]}-${match[2]}-${match[3]}` : null; };
const hour = (value: unknown) => { const match = String(value ?? "").match(/^(\d{2})(\d{2})/); return match ? `${match[1]}:${match[2]}` : ""; };

function statusOf(type: string, text: string): ParcelStatus {
  if (type === "D" || /^delivered/i.test(text)) return "delivered";
  if (/return(ed|ing) to/i.test(text)) return "returned";
  if (/pickup|access point/i.test(text) && !/origin|picked up/i.test(text)) return "pickup";
  if (/attempt/i.test(text)) return "attempt";
  if (type === "O" || /out for delivery/i.test(text)) return "today";
  if (type === "X" || /delay|exception|reschedul/i.test(text)) return "delayed";
  if (/customs|clearance/i.test(text) && !/cleared|released/i.test(text)) return "customs";
  if (["M", "MV"].includes(type) || /label|order processed/i.test(text)) return "label";
  return "transit";
}

/** UPS's answer → the same news a letter gives. Place names are not read at all. */
export function readUpsAnswer(answer: unknown, tracking: string, now = new Date()): ParcelNews | null {
  const parcel = rows(row(answer).trackResponse ? row(row(answer).trackResponse).shipment : [])
    .flatMap((shipment) => rows(shipment.package))
    .find((item) => !item.trackingNumber || String(item.trackingNumber).toUpperCase() === tracking);
  if (!parcel) return null;
  const last = rows(parcel.activity)[0];
  const current = row(parcel.currentStatus);
  const lastStatus = row(last?.status);
  const status = statusOf(String(lastStatus.type ?? current.type ?? "").toUpperCase(), String(current.description ?? lastStatus.description ?? ""));
  const dates = rows(parcel.deliveryDate);
  const dated = (type: string) => day(dates.find((item) => item.type === type)?.date);
  const deliveredOn = status === "delivered" ? dated("DEL") ?? day(last?.date) ?? laDay(now) : null;
  const eta = deliveredOn ?? dated("RDD") ?? dated("SDD") ?? (status === "today" ? laDay(now) : null);
  const time = row(parcel.deliveryTime);
  const [from, to] = [hour(time.startTime), hour(time.endTime)];
  const etaTime = status === "delivered" ? "" : ["EDW", "CDW", "IDW"].includes(String(time.type)) && from && to ? `${from}–${to}` : to ? `до ${to}` : "";
  const references = rows(parcel.referenceNumber).map((item) => String(item.number ?? "").trim()).filter(Boolean);
  return { tracking, at: now, status, eta, etaTime, deliveredOn, shipper: null, references };
}

/**
 * How often one number is asked about: every 6 hours, every 2 hours from the day before the expected day. The owner,
 * 2026-12-28: «UPS очень часто меняет даты… чтобы у нас была возможность перенести, предупредить клиента».
 */
export function upsCheckDue(parcel: { status: string; eta: string | null; checkedAt: Date | null; createdAt: Date }, now = new Date()) {
  if (["delivered", "returned"].includes(parcel.status)) return false;
  // A number nobody has any news of for 45 days is not asked about for ever.
  if (now.getTime() - parcel.createdAt.getTime() > 45 * 86_400_000 && (!parcel.eta || parcel.eta < addDays(laDay(now), -14))) return false;
  if (!parcel.checkedAt) return true;
  const near = parcel.eta !== null && parcel.eta <= addDays(laDay(now), 1);
  return now.getTime() - parcel.checkedAt.getTime() >= (near ? 2 : 6) * 3_600_000;
}

/** What one round asks about. The limit comes after the choice, so numbers nobody asks about any more take no place in it. */
export function upsBatch<T extends Parameters<typeof upsCheckDue>[0]>(parcels: T[], now = new Date(), limit = 60) {
  return parcels.filter((parcel) => upsCheckDue(parcel, now)).slice(0, limit);
}
