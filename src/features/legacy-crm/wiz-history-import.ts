import { createHash } from "node:crypto";

type Row = Record<string, unknown>;
type Workspace = { orders?: Row[]; archivedOrders?: Row[]; clients?: Row[] };
type Candidate = { row: Row; code: string; internal: string; address: string };

export function planWizHistoryCsv(rows: Row[], workspace: Workspace) {
  const value = (x: unknown) => String(x ?? '').trim();
  const norm = (x: unknown) => value(x).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const phone = (x: unknown) => {
    const v = value(x).replace(/\D/g, '');
    return v.length === 11 && v[0] === '1' ? v.slice(1) : v.length === 10 ? v : '';
  };
  const email = (x: unknown) => value(x).toLowerCase();
  const source = (x: unknown) => /^\d{5,16}$/.test(value(x)) ? value(x) : '';
  const orders = [...(workspace.orders || []), ...(workspace.archivedOrders || [])];
  const clients = workspace.clients || [];
  const existingSource = new Set(orders.flatMap(o => [source(o._wizCode), source((o._tintWizHistory as Row | undefined)?.shareCode), source((o._tintWizHistory as Row | undefined)?.internalCode)]).filter(Boolean));
  const existingPO = new Set(orders.map(o => norm(o.number)).filter(Boolean));
  const existingWizContact = new Set(clients.map(c => value(c._wizContactCode)).filter(Boolean));
  const existingPhone = new Set(clients.flatMap(c => [phone(c.phone), phone(c.phone2)]).filter(Boolean));
  const existingEmail = new Set(clients.map(c => email(c.email)).filter(Boolean));
  const existingAddress = new Set([...clients.map(c => c.address), ...orders.map(o => o.address)].map(norm).filter(Boolean));
  const existingNames = new Set(clients.map(c => norm(c.name)).filter(Boolean));
  const counts = new Map<string, number>();
  const keysFor = (row: Row) => [...new Set([
    ['source', source(row.code)],
    ['source', source(row.crm_tintwiz_internal_code)],
    ['po', norm(row.po_number)],
    ['contact', value(row.contact_code)],
    ...[...new Set([phone(row.contact_phone), phone(row.contact_phone2)])].map(v => ['phone', v]),
    ['email', email(row.contact_email)],
  ].filter(([, v]) => v).map(([k, v]) => k + ':' + v))];
  for (const row of rows) for (const k of keysFor(row)) counts.set(k, (counts.get(k) || 0) + 1);
  const plan: { ready: Candidate[]; existing: string[]; hold: string[]; notHistory: string[] } = { ready: [], existing: [], hold: [], notHistory: [] };
  for (const row of rows) {
    const code = source(row.code);
    const internal = source(row.crm_tintwiz_internal_code);
    const po = norm(row.po_number);
    const address = value(row.address || row.contact_address);
    if (existingSource.has(code) || (internal && existingSource.has(internal))) { plan.existing.push(code); continue; }
    if (value(row.status).toLowerCase() !== 'paid in full') { plan.notHistory.push(code); continue; }
    if (!code || !internal || !value(row.contact_name) ||
        !/^\d+\s+/.test(address) || !phone(row.contact_phone) ||
        keysFor(row).some(k => (counts.get(k) ?? 0) > 1) ||
        (po && existingPO.has(po)) ||
        existingWizContact.has(value(row.contact_code)) ||
        [phone(row.contact_phone), phone(row.contact_phone2)].some(v => v && existingPhone.has(v)) ||
        existingEmail.has(email(row.contact_email)) ||
        [norm(address), norm(row.contact_address)].some(v => v && existingAddress.has(v)) ||
        existingNames.has(norm(row.contact_name))) { plan.hold.push(code); continue; }
    plan.ready.push({ row, code, internal, address });
  }
  return plan;
}

/**
 * Bind the approved preview to the exact source rows and the deduplication
 * result recomputed under the primary workspace read lock. Unrelated edits
 * (for example background distance or notes) do not invalidate the preview,
 * but any changed ready/existing/hold classification or archive revision does.
 * Counts alone are insufficient: two different rows can trade classifications.
 */
export function wizHistoryPreviewToken(
  rows: Row[], archiveRevision: number, plan: ReturnType<typeof planWizHistoryCsv>,
) {
  return createHash("sha256").update(JSON.stringify([
    archiveRevision, rows,
    plan.ready.map(({ code, internal, address }) => [code, internal, address]),
    plan.existing, plan.hold, plan.notHistory,
  ])).digest("hex");
}

export function buildWizHistoryEntries(ready: Candidate[], now: string, ownerId: string, nextId: () => string) {
  return ready.map(({ row, code, internal, address }) => {
    const clean = (v: unknown, max = 150) => String(v ?? '').replace(/[<>\r\n]/g, ' ').trim().slice(0, max);
    const safeDate = clean(row.created_at, 20);
    const day = /^\d{4}-\d{2}-\d{2}/.exec(safeDate)?.[0];
    const createdAt = day && Number.isFinite(Date.parse(day + 'T12:00:00Z')) ? day + 'T12:00:00.000Z' : now;
    const client = {
      id: 'c' + nextId(), name: clean(row.contact_name), company: clean(row.contact_company),
      phone: clean(row.contact_phone, 40), email: clean(row.contact_email, 160),
      address: clean(row.contact_address || address, 300), createdAt,
      type: /commercial/i.test(String(row.type ?? "")) ? 'commercial' : 'residential',
      source: 'direct', _wizContactCode: clean(row.contact_code, 50) || null,
    };
    const history = {
      shareCode: code, internalCode: internal || null, po: clean(row.po_number, 70),
      projectStatus: clean(row.status, 70), proposalStatus: clean(row.proposal_status, 70),
      invoiceStatus: clean(row.invoice_status, 70), quoteReference: clean(row.price, 40),
      invoiceReference: clean(row.invoice_total, 40), sourceCreatedAt: safeDate,
      sourceInstallAt: clean(row.first_install_at, 25), sourceAreaSqft: clean(row.total_area, 30),
      sourceNote: clean(row.first_note, 1800),
    };
    const reason = 'История TintWiz: справочно, без создания оплаты';
    const order = {
      id: 'o' + nextId(), number: history.po || 'WIZ-' + code, clientId: client.id,
      status: 'completed', createdAt, address: clean(address, 300), paid: 0,
      historyMode: true, _imported: true, _importSource: 'wiz', _wizCode: code,
      _tintWizHistory: history, measurements: { rooms: [] }, extraServices: [],
      archive: { at: now, by: ownerId, reason, cancelledRequestIds: [] },
      timeline: [{ at: now, key: 'project_archived', by: ownerId, note: reason }],
      notes: [reason, 'Статус в TintWiz: ' + history.projectStatus,
        history.quoteReference && 'КП (исходная сумма): ' + history.quoteReference,
        history.invoiceReference && 'Счёт (исходная сумма): ' + history.invoiceReference,
        history.sourceInstallAt && 'Монтаж (исходная дата): ' + history.sourceInstallAt,
        history.sourceNote].filter(Boolean).join('\n'),
    };
    return { client, order };
  });
}


/** Search of the isolated TintWiz archive (owner and manager, «Выполненные проекты»). Each row carries what the
 *  entry card needs to start a draft: the client's contacts, the job's address, dates, area, sums and note. */
export function searchWizHistory(entries: Row[], q: string, offset = 0) {
  const query = String(q ?? '').trim().toLowerCase().slice(0, 130);
  const digits = query.replace(/\D/g, '');
  const text = (v: unknown) => String(v ?? '').toLowerCase();
  const all = entries.map(entry => {
    const o = (entry.order ?? {}) as Row;
    const c = (entry.client ?? {}) as Row;
    const h = (o._tintWizHistory ?? {}) as Row;
    return {
      ...h, archiveId: o.id, number: o.number, address: o.address,
      name: c.name, company: c.company, phone: c.phone, email: c.email, clientType: c.type,
    };
  });
  const rows = all.filter(e => !query
    || [e.number, e.name, e.company, e.address, e.email, (e as Row).shareCode, (e as Row).po].some(v => text(v).includes(query))
    || (digits.length >= 4 && String(e.phone ?? '').replace(/\D/g, '').includes(digits)));
  const start = Math.max(0, Math.floor(Number(offset) || 0));
  return { entries: rows.slice(start, start + 25), total: rows.length, size: entries.length };
}
