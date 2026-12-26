import { labels, workLabels, type History } from "./economics";

const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === "string" && v.length <= 400 && !v.includes("\0");
const uint = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0 && Number(v) <= 1e11;
const id = (v: unknown): v is string => text(v) && /^\d{1,22}$/.test(v);
const crmId = (v: unknown): v is string => text(v) && /^[a-z0-9_-]{0,50}$/i.test(v);
const day = (v: unknown): v is string =>
  text(v) &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
const texts = (v: unknown) => Array.isArray(v) && v.length <= 100 && v.every(text);
const only = (v: Record<string, unknown>, keys: string) =>
  Object.keys(v).every((k) => keys.split(" ").includes(k));
const film = (s: unknown) => text(s) && Object.hasOwn(labels, s);
export const maxBytes = 4_000_000;

// The format accepts no raw CRM documents, arbitrary markup, download paths or payment instructions.
export function isHistory(v: unknown): v is History {
  if (
    !object(v) ||
    !only(v, "version asOf clients rows bank receipts ownerRates payrollTransfers projectScope sourceEvidence") ||
    v.version !== 1 ||
    !day(v.asOf) ||
    !object(v.clients) ||
    !Array.isArray(v.rows) ||
    !v.rows.length ||
    v.rows.length > 5000
  )
    return false;
  if (v.projectScope !== undefined && (!object(v.projectScope) ||
    !only(v.projectScope, "from to") || !day(v.projectScope.from) || !day(v.projectScope.to) ||
    v.projectScope.from > v.projectScope.to || v.projectScope.to > v.asOf)) return false;
  const profile = v.ownerRates;
  if (profile !== undefined) {
    if (!object(profile) || !only(profile, "effectiveDate material labor dispatchMinimum managerPercent") ||
      !day(profile.effectiveDate) || !uint(profile.dispatchMinimum) ||
      !(profile.managerPercent === null || (typeof profile.managerPercent === "number" &&
        Number.isFinite(profile.managerPercent) && profile.managerPercent >= 0 && profile.managerPercent <= 100))) return false;
    for (const map of [profile.material, profile.labor]) {
      if (!object(map) || !Object.entries(map).every(([k, rate]) => film(k) && uint(rate) && rate <= 100000)) return false;
    }
  }
  if (v.payrollTransfers !== undefined) {
    if (!Array.isArray(v.payrollTransfers) || v.payrollTransfers.length > 5000) return false;
    const references = new Set<string>();
    for (const transfer of v.payrollTransfers) {
      if (!object(transfer) || !only(transfer, "id date recipient method cents classification verifiedBank sourceNote") ||
        !text(transfer.id) || !/^[a-z0-9_-]{1,128}$/i.test(transfer.id) || references.has(transfer.id) ||
        !day(transfer.date) || !text(transfer.recipient) || !transfer.recipient ||
        !["BMO_ZELLE", "CHASE_ZELLE", "PAYPAL"].includes(String(transfer.method)) ||
        !uint(transfer.cents) || !transfer.cents ||
        !["salary", "reimbursement", "unclassified"].includes(String(transfer.classification)) ||
        typeof transfer.verifiedBank !== "boolean" || !text(transfer.sourceNote)) return false;
      references.add(transfer.id);
    }
  }
  const clients = v.clients;
  for (const [key, p] of Object.entries(clients)) {
    if (
      !id(key) ||
      !object(p) ||
      !only(p, "id name company crm segment created closed paidJobs") ||
      p.id !== key ||
      !text(p.name) ||
      !text(p.company) ||
      !crmId(p.crm) ||
      typeof p.created !== "boolean" ||
      !uint(p.closed) ||
      !uint(p.paidJobs) ||
      !text(p.segment) ||
      !["repeat", "check", "other"].includes(p.segment) ||
      p.closed >= 2 !== (p.segment === "repeat")
    )
      return false;
  }
  const projects = new Set<string>(),
    invoices = new Set<string>(),
    seen = new Set<string>();
  let team: string[] | undefined;
  const linked = new Set<string>();
  for (const o of v.rows) {
    if (
      !object(o) ||
      !only(
        o,
        "id c po status inv bill paid price date day area panes lines flags hint installers loc crm crmPaid internal invoice history",
      ) ||
      !id(o.id) ||
      projects.has(o.id) ||
      !id(o.c) ||
      !Object.hasOwn(clients, o.c) ||
      !crmId(o.crm) ||
      !day(o.date) ||
      (o.day !== "" && !day(o.day)) ||
      !uint(o.area) ||
      !uint(o.panes) ||
      !texts(o.flags) ||
      ![o.status, o.po, o.inv, o.loc, o.installers].every(text) ||
      !text(o.hint) ||
      (o.hint && !o.hint.split(", ").every(film))
    )
      return false;
    if (
      (o.internal !== "" && !id(o.internal)) ||
      (o.invoice !== "" && (!id(o.invoice) || invoices.has(o.invoice)))
    )
      return false;
    if (
      ![o.paid, o.bill, o.price, o.crmPaid].every((n) => n === null || uint(n)) ||
      !Array.isArray(o.lines) ||
      o.lines.length > Object.keys(labels).length
    )
      return false;
    const h = o.history;
    if (h !== undefined) {
      if (!object(h) || !only(h, "state day basis team posted assigned protectedPay hold extrasCents") ||
        !text(h.state) || !Object.hasOwn(workLabels, h.state) ||
        !(h.day === "" || (day(h.day) && h.day.startsWith("2026-"))) ||
        (!h.day && ["done","sheet","crm"].includes(h.state)) ||
        !texts(h.basis) || !texts(h.team) || !Array.isArray(h.team) ||
        h.team.length !== 2 || !h.team[0] || !h.team[1] || h.team[0] === h.team[1] ||
        ![h.posted,h.assigned,h.protectedPay,h.hold].every(x => typeof x === "boolean") ||
        ((h.posted || h.assigned) && !o.crm) ||
        (h.extrasCents !== undefined && h.extrasCents !== null && !uint(h.extrasCents))) return false;
      // The yearly totals use a common column per worker. Keep that mapping stable.
      if (team && (team[0] !== h.team[0] || team[1] !== h.team[1])) return false;
      team = h.team;
      if (o.crm && linked.has(o.crm)) return false;
      if (o.crm) linked.add(o.crm);
    }
    projects.add(o.id);
    seen.add(o.c);
    if (o.invoice) invoices.add(o.invoice);
    let area = 0;
    const kinds = new Set();
    for (const line of o.lines) {
      if (
        !object(line) ||
        !only(line, h ? "k a n src models roll sizes widths" : "k a n src models") ||
        !film(line.k) ||
        kinds.has(line.k) ||
        !uint(line.a) ||
        !line.a ||
        !uint(line.n) ||
        !text(line.src) ||
        !texts(line.models)
      )
        return false;
      if (h && (!(line.roll === null || (uint(line.roll) && Number(line.roll) >= Number(line.a))) ||
        !texts(line.sizes) || !Array.isArray(line.sizes) || !text(line.widths) ||
        (line.roll !== null && (!line.sizes.length || !line.widths)))) return false;
      area += line.a;
      kinds.add(line.k);
    }
    if (area !== o.area) return false;
  }
  if (Object.keys(clients).length !== seen.size) return false;
  // Evidence is attached to an exact historical source row, not to an operational
  // write. No arbitrary URL, original contact details or executable data is accepted.
  if (v.sourceEvidence !== undefined) {
    if (!Array.isArray(v.sourceEvidence) || v.sourceEvidence.length > 5000) return false;
    const codes = new Set<string>();
    const paymentRefs = new Set<string>();
    const rowByCode = new Map(v.rows.map(o => [o.id, o]));
    for (const e of v.sourceEvidence) {
      if (!object(e) || !only(e, "code internal status direction evidence glassArea windows green greenValue greenValueBasis datedReceipts hold") ||
          !id(e.code) || codes.has(e.code) || !projects.has(e.code) || !id(e.internal) ||
          rowByCode.get(e.code)?.internal !== e.internal || !text(e.status) || !text(e.direction) || !texts(e.evidence) ||
          !(e.glassArea === null || uint(e.glassArea)) || typeof e.green !== "boolean" ||
          typeof e.hold !== "boolean" || !(e.greenValue === null || uint(e.greenValue)) ||
          !["invoice", "approved_quote", "unresolved", "not_green"].includes(String(e.greenValueBasis)) ||
          (!e.green && (e.greenValue !== null || e.greenValueBasis !== "not_green")) ||
          (e.green && e.greenValueBasis === "not_green") ||
          ((e.greenValueBasis === "invoice" || e.greenValueBasis === "approved_quote") !== (e.greenValue !== null)) ||
          !Array.isArray(e.windows) || e.windows.length > 1000 ||
          !Array.isArray(e.datedReceipts) || e.datedReceipts.length > 100) return false;
      codes.add(e.code);
      for (const w of e.windows) {
        if (!object(w) || !only(w, "room film qty widthIn heightIn operation") ||
            !text(w.room) || !w.room || !text(w.film) || !uint(w.qty) || !w.qty || Number(w.qty)>10000 ||
            ![w.widthIn, w.heightIn].every(n => typeof n === "number" && Number.isFinite(n) && n>0 && n<=10000) ||
            !["film_scope","removal"].includes(String(w.operation))) return false;
      }
      for (const r of e.datedReceipts) {
        if (!object(r) || !only(r,"invoice date cents") || !id(r.invoice) || !text(r.date) ||
            !/^2026-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(r.date) || !day(r.date.slice(0,10)) ||
            !uint(r.cents) || !r.cents) return false;
        const key = r.invoice + "|" + r.date + "|" + r.cents;
        if (paymentRefs.has(key)) return false;
        paymentRefs.add(key);
      }
    }
  }

  for (const group of [v.bank, v.receipts]) {
    if (!Array.isArray(group) || group.length > 5000) return false;
    for (const x of group) {
      if (
        !object(x) ||
        !only(x, "date channel cents source receipt paypal link agency") ||
        !day(x.date) ||
        !text(x.channel) ||
        (x.agency !== undefined && typeof x.agency !== "boolean") ||
        !uint(x.cents) ||
        !x.cents
      )
        return false;
      if (
        group === v.bank
          ? !text(x.source) || !["BMO", "Chase", "PayPal"].includes(x.source)
          : x.source !== undefined
      )
        return false;
      if (![x.receipt, x.paypal].every((d) => d === undefined || day(d))) return false;
      if (x.link !== undefined && (!text(x.link) || !/^https:\/\/mail\.google\.com\/mail\//.test(x.link)))
        return false;
    }
  }
  return true;
}

// Never combine people simply because they share a phone, email or CRM account.
export function clientSummary(data: History) {
  const result: Record<string, { contact: string; closed: number; paid: number | null }> =
    Object.create(null);
  const duplicates = new Set<string>();
  for (const p of Object.values(data.clients)) {
    if (!p.crm) continue;
    if (result[p.crm]) duplicates.add(p.crm);
    result[p.crm] = { contact: p.id, closed: p.closed, paid: null };
  }
  for (const id of duplicates) delete result[id];
  for (const order of data.rows) {
    const p = data.clients[order.c];
    const bucket = result[p.crm];
    if (bucket && order.paid != null) bucket.paid = (bucket.paid ?? 0) + order.paid;
  }
  return result;
}
