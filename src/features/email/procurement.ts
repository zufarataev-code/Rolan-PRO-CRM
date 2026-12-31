const RESEND_API = "https://api.resend.com";

function emailAddress(value: string) {
  return (value.match(/<([^>]+)>/)?.[1] || value).trim().toLowerCase();
}

export function procurementEmailConfig() {
  const apiKey = (process.env.PROCUREMENT_EMAIL_API_KEY || process.env.MARKETING_EMAIL_API_KEY || "").trim();
  const from = (process.env.PROCUREMENT_EMAIL_FROM || process.env.MARKETING_EMAIL_FROM || "").trim();
  const replyTo = (
    process.env.PROCUREMENT_EMAIL_REPLY_TO ||
    process.env.MARKETING_EMAIL_REPLY_TO ||
    process.env.GMAIL_ALLOWED_ADDRESS ||
    "info@rolan-pro.com"
  ).trim();
  const workMailbox = (process.env.GMAIL_ALLOWED_ADDRESS || "info@rolan-pro.com").trim().toLowerCase();
  if (from && emailAddress(from) === workMailbox) {
    throw new Error("Procurement sender must not be the main Google Workspace mailbox.");
  }
  return { configured: Boolean(apiKey && from), provider: "resend" as const, from: from || null, replyTo: replyTo || null };
}

export function buildProcurementMessage(
  request: { number?: unknown; itemNameSnapshot?: unknown; qty?: unknown; unit?: unknown; neededBy?: unknown; note?: unknown; sheets?: unknown },
  vendor: { name?: unknown },
) {
  const number = String(request.number || "Purchase request");
  const vendorName = String(vendor.name || "Supplier");
  // Smart film is made at the factory by size: the supplier needs every sheet, not only the total area.
  const sheets = (Array.isArray(request.sheets) ? request.sheets : [])
    .map((row) => ({ width: Math.round(Number(row?.width)), height: Math.round(Number(row?.height)), qty: Math.round(Number(row?.qty)) }))
    .filter((row) => row.width > 0 && row.height > 0 && row.qty > 0);
  // The CRM's own note on such a request is for the team; the sizes below say the same to the supplier.
  const note = sheets.length && String(request.note || "").startsWith("На завод по размерам:") ? "" : request.note;
  const lines = [
    `Hello ${vendorName} team,`, "", "Please provide availability and an order confirmation for:",
    `Request: ${number}`,
    `Product: ${String(request.itemNameSnapshot || "Material")}`,
    `Quantity: ${String(request.qty || "")} ${String(request.unit || "")}`.trim(),
    request.neededBy ? `Needed by: ${String(request.neededBy)}` : "",
    ...(sheets.length ? ["Sheet sizes, width x height:", ...sheets.map((row) => `- ${row.width} x ${row.height} mm: ${row.qty} pcs`)] : []),
    note ? `Notes: ${String(note)}` : "",
    "", "Please reply with dealer price, availability, lead time, shipping terms, and your confirmed manufacturer SKU.",
    "", "Rolan PRO",
  ];
  return { subject: `Rolan PRO purchase request ${number}`, text: lines.filter(Boolean).join("\n") };
}

export async function sendProcurementEmail(input: {
  to: string;
  subject: string;
  text: string;
  idempotencyKey: string;
}) {
  const config = procurementEmailConfig();
  const apiKey = (process.env.PROCUREMENT_EMAIL_API_KEY || process.env.MARKETING_EMAIL_API_KEY || "").trim();
  if (!config.configured || !apiKey || !config.from) throw new Error("Procurement email is not configured.");
  const response = await fetch(`${RESEND_API}/emails`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": input.idempotencyKey,
    },
    body: JSON.stringify({
      from: config.from,
      to: [input.to],
      reply_to: config.replyTo,
      subject: input.subject,
      text: input.text,
    }),
  });
  const payload = await response.json().catch(() => null) as null | { id?: string; message?: string; error?: { message?: string } };
  if (!response.ok || !payload?.id) throw new Error(payload?.message || payload?.error?.message || `Procurement email API ${response.status}.`);
  return { id: payload.id };
}
