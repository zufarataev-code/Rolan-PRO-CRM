import { randomBytes } from "node:crypto";

/**
 * Owner, 2026-12-07: «ты просто даёшь ему информацию, и он загружает».
 * The server copy of the browser's «Холодные звонки → Загрузить список» rule
 * (`coldImportRows` in private/legacy/rolanpro-crm-cloud.html, PR #679), so a
 * company sent by an AI through the CRM gateway lands exactly like a CSV row:
 *
 * - a company is matched by the last 10 digits of its phone, otherwise by
 *   name + city, so it is never added twice;
 * - an existing company only gets its empty fields filled; status, calls,
 *   tags, assignee and do-not-call are never touched;
 * - a new company starts as «Новая компания» with no calls.
 *
 * cold-import.test.ts runs the browser function and this one on the same rows
 * and requires the same result.
 */

export type ColdProspect = Record<string, unknown> & {
  id: string;
  companyName?: string;
  phone?: string;
  city?: string;
};

export type ColdImportResult = {
  added: number;
  updated: number;
  skipped: number;
  problems: string[];
  added_ids: string[];
  updated_ids: string[];
};

export const COLD_IMPORT_ALIASES: Record<string, string[]> = {
  companyName: ["companyname", "company", "компания", "название", "name"],
  contactName: ["contactname", "contact", "контакт", "представитель"],
  contactTitle: ["contacttitle", "title", "должность"],
  phone: ["phone", "телефон", "tel"],
  email: ["email", "e-mail", "почта"],
  website: ["website", "site", "сайт", "url"],
  city: ["city", "город"],
  address: ["address", "адрес"],
  businessType: ["businesstype", "type", "тип"],
  serviceInterest: ["serviceinterest", "service", "направление"],
  priority: ["priority", "приоритет"],
  contactMethod: ["contactmethod", "method", "способ"],
  notes: ["notes", "note", "заметка", "комментарий"],
  source: ["source", "источник"],
};

export const COLD_SERVICE_KEYS = ["smart", "protective", "solar", "decorative", "unknown"] as const;

const FILLABLE_FIELDS = [
  "phone",
  "contactName",
  "contactTitle",
  "email",
  "website",
  "city",
  "address",
  "businessType",
  "notes",
] as const;

const MAX_FIELD_CHARS = 2000;

export function coldPhoneKey(phone: unknown) {
  return String(phone || "").replace(/\D/g, "").slice(-10);
}

export function coldImportField(row: Record<string, unknown>, field: string) {
  const keys = Object.keys(row);
  const aliases = COLD_IMPORT_ALIASES[field] || [field.toLowerCase()];
  const key = keys.find((k) => aliases.includes(String(k).toLowerCase().replace(/[\s_]/g, "")));
  return key ? String(row[key] || "").trim().slice(0, MAX_FIELD_CHARS) : "";
}

export function coldImportKey(p: { phone?: unknown; companyName?: unknown; city?: unknown }) {
  const phone = coldPhoneKey(p.phone);
  if (phone.length >= 7) return "p:" + phone;
  return (
    "n:" +
    String(p.companyName || "").trim().toLowerCase() +
    "|" +
    String(p.city || "").trim().toLowerCase()
  );
}

function newProspectId() {
  return "cp_" + randomBytes(6).toString("base64url").replace(/[^a-z0-9]/gi, "").toLowerCase().slice(0, 8);
}

/**
 * Applies the rows to `prospects` in place (the same array the browser keeps in
 * `db.coldProspects`). `options.source` is the default source of a new company
 * when its row names none.
 */
export function applyColdImportRows(
  prospects: ColdProspect[],
  rows: Array<Record<string, unknown>>,
  options: { assignedTo?: string | null; source?: string; now?: string; newId?: () => string } = {},
): ColdImportResult {
  const result: ColdImportResult = { added: 0, updated: 0, skipped: 0, problems: [], added_ids: [], updated_ids: [] };
  const now = options.now ?? new Date().toISOString();
  const newId = options.newId ?? newProspectId;
  const byKey = new Map<string, ColdProspect>();
  prospects.forEach((p) => {
    byKey.set(coldImportKey(p), p);
    if (coldPhoneKey(p.phone)) byKey.set(coldImportKey({ companyName: p.companyName, city: p.city }), p);
  });

  rows.forEach((row, index) => {
    const item: Record<string, string> = {};
    Object.keys(COLD_IMPORT_ALIASES).forEach((field) => {
      item[field] = coldImportField(row, field);
    });
    if (!item.companyName) {
      result.skipped++;
      result.problems.push(`Строка ${index + 2}: нет названия компании`);
      return;
    }
    item.serviceInterest = (COLD_SERVICE_KEYS as readonly string[]).includes(item.serviceInterest)
      ? item.serviceInterest
      : "";
    item.priority = /top\s*5|топ/i.test(item.priority) ? "top5" : "";
    item.contactMethod = /visit|визит/i.test(item.contactMethod)
      ? "visit"
      : /mail|почт|письм/i.test(item.contactMethod)
        ? "email"
        : "phone";
    item.email = item.email.toLowerCase();

    const existing =
      byKey.get(coldImportKey(item)) ||
      byKey.get(coldImportKey({ companyName: item.companyName, city: item.city }));
    if (existing) {
      // Only empty fields are filled: status, calls, tags and assignee stay as they are.
      let changed = false;
      FILLABLE_FIELDS.forEach((field) => {
        if (item[field] && !String(existing[field] || "").trim()) {
          existing[field] = item[field];
          changed = true;
        }
      });
      if (item.serviceInterest && (!existing.serviceInterest || existing.serviceInterest === "unknown")) {
        existing.serviceInterest = item.serviceInterest;
        changed = true;
      }
      if (item.priority && !existing.priority) {
        existing.priority = item.priority;
        changed = true;
      }
      if (changed) {
        existing.updatedAt = now;
        result.updated++;
        result.updated_ids.push(existing.id);
        byKey.set(coldImportKey(existing), existing);
        byKey.set(coldImportKey({ companyName: existing.companyName, city: existing.city }), existing);
      } else {
        result.skipped++;
      }
      return;
    }

    if (!item.phone && item.contactMethod === "phone") {
      result.skipped++;
      result.problems.push(
        `${item.companyName}: нет телефона (для визита или письма укажите contactMethod = visit / email)`,
      );
      return;
    }

    const p: ColdProspect = {
      id: newId(),
      calls: [],
      status: "new",
      attempts: 0,
      createdAt: now,
      updatedAt: now,
      doNotCall: false,
      companyName: item.companyName,
      phone: item.phone,
      contactName: item.contactName,
      contactTitle: item.contactTitle,
      email: item.email,
      website: item.website,
      city: item.city,
      address: item.address,
      businessType: item.businessType,
      serviceInterest: item.serviceInterest || "unknown",
      priority: item.priority,
      contactMethod: item.contactMethod,
      notes: item.notes,
      source: item.source || options.source || "csv",
      assignedTo: options.assignedTo || null,
    };
    prospects.push(p);
    byKey.set(coldImportKey(p), p);
    byKey.set(coldImportKey({ companyName: p.companyName, city: p.city }), p);
    result.added++;
    result.added_ids.push(p.id);
  });

  return result;
}

/** A compact, call-history-free view of a company for an AI reader. */
export function coldProspectSummary(p: ColdProspect) {
  const calls = Array.isArray(p.calls) ? (p.calls as Array<Record<string, unknown>>) : [];
  const last = calls.length ? calls[calls.length - 1] : null;
  return {
    id: p.id,
    company_name: p.companyName ?? "",
    phone: p.phone ?? "",
    contact_name: p.contactName ?? "",
    email: p.email ?? "",
    website: p.website ?? "",
    city: p.city ?? "",
    business_type: p.businessType ?? "",
    service_interest: p.serviceInterest ?? "",
    status: p.status ?? "new",
    tag: p.tagLabel ?? null,
    priority: p.priority ?? "",
    contact_method: p.contactMethod ?? "phone",
    assigned_to: p.assignedTo ?? null,
    do_not_call: Boolean(p.doNotCall),
    attempts: Number(p.attempts) || 0,
    last_call_at: last ? (last.at ?? last.createdAt ?? null) : null,
    next_call_at: p.nextCallAt ?? null,
    notes: typeof p.notes === "string" ? p.notes.slice(0, 500) : "",
    source: p.source ?? "",
    created_at: p.createdAt ?? null,
  };
}
