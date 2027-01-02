import { findAcquisitionTouchpoint } from "@/features/google-ads/attribution";
import { foldBundleKpItems } from "@/features/legacy-crm/service-bundle";
import { Prisma } from "@prisma/client";

import { calculatePercentDeposit, customDepositLimit, residentialDepositLegalCapOn } from "@/features/payments/policy";
import { depositPercentFromMode } from "@/features/proposals/approval-policy";
import { normalizePromoOffer, offerForSelection, promoActive, promoSelectedTotal, type PromoOffer } from "@/features/proposals/promo-offer";
import { resolveChoiceSelection } from "@/features/proposals/choice-groups";
import { recalculateProposalTotalsWithPromo, syncUnpaidDepositToTotal } from "@/features/proposals/promo-totals";
import { prisma } from "@/lib/db";
import { buildClientReuseWhere, buildLeadScopeWhere, getRecordManagerScope } from "@/features/sales/access";
import { getEnv } from "@/lib/env";
import {
  ClientIdentityConflictError,
  findExistingClientByIdentity,
  lockClientIdentity,
  normalizeClientEmail,
} from "@/features/sales/client-identity";

type SessionLike = {
  user: { user_id: string; legacy_user_ids?: string[] };
  roles?: string[];
};

type LegacyProposalLine = {
  service_code?: string;
  room_name?: string;
  window_id?: string;
  title_en?: string;
  description_en?: string;
  description_ru?: string;
  quantity?: number;
  unit_label?: string;
  line_price?: number;
  measurement_snapshot?: Record<string, unknown>;
  dynamic_fields?: Record<string, unknown>;
  item_kind?: string;
  /** An extra the client ticks himself on the proposal page (Owner, 2026-10-24). */
  is_optional?: boolean;
  client_selected?: boolean;
};

export type LegacyProposalSnapshot = {
  token?: string;
  legacy_order_id?: string;
  canonical_lead_id?: string | null;
  order_number?: string;
  site_type?: string | null;
  lead_source?: string | null;
  lead_intent_service_code?: string | null;
  payment_due?: number | null;
  payment_mode?: string | null;
  /** Owner, 2026-12-18: «Скрыть размеры в КП» until the client approves (features/proposals/hide-sizes.ts). */
  hide_sizes?: boolean;
  /**
   * Owner, 2026-12-18: «по одному проекту несколько коммерческих предложений» — an option of the same
   * project (e.g. the whole house vs. without the facade). It names the project's main КП; the client sees
   * the options side by side and approves one of them.
   */
  variant_of_token?: string | null;
  independent_scope?: boolean;
  /** The option's English name the client sees (e.g. "Without the facade"). */
  variant_label?: string | null;
  /** Owner, 2026-12-21: the option's own warranty — whole years (1–25) and an English note for the client. */
  warranty_years?: number | null;
  warranty_note?: string | null;
  /**
   * Owner, 2026-12-24: this КП's own offer — film, base and promo price per sq ft, the dollars off while the
   * promo runs, its end (days from sending or a date), what is included, a video (proposals/promo-offer.ts).
   */
  offer?: unknown;
  title?: string;
  client?: {
    legacy_client_id?: string;
    /** The PostgreSQL client chosen by the manager after an identity conflict. */
    client_id?: string;
    name?: string;
    email?: string;
    phone?: string;
    address?: string;
  };
  items?: LegacyProposalLine[];
  kp_show_bundle_breakdown?: boolean;
};

function cleanText(value: unknown, maxLength: number) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function cleanMoney(value: unknown) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 10_000_000) return 0;
  return Math.round(number * 100) / 100;
}

function cleanSiteType(value: unknown) {
  const siteType = cleanText(value, 30).toUpperCase();
  return siteType === "RESIDENTIAL" || siteType === "COMMERCIAL" ? siteType : null;
}

/** Lines sharing a `choice_group` are alternatives: the client keeps exactly one. */
export function choiceGroupOf(fields: unknown) {
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) return "";
  const value = (fields as Record<string, unknown>).choice_group;
  return typeof value === "string" ? value.trim().slice(0, 60) : "";
}

/**
 * Owner, 2026-12-18: «метраж без замеров нельзя отправить… это жёсткое табу». A film line priced by sq ft
 * reaches the client only with the measured windows it was counted from (width and height of each), and
 * the windows add up to its footage. A typed total with no windows is refused here, not only in the CRM.
 */
export function filmFootageBackedByMeasurements(item: {
  itemKind: string;
  unitLabel: string;
  quantity: number;
  measurementSnapshot?: unknown;
}): boolean {
  if (item.itemKind !== "film" || !/sq\.?\s*ft/i.test(item.unitLabel)) return true;
  const snapshot = item.measurementSnapshot as { windows?: unknown } | undefined;
  const windows = Array.isArray(snapshot?.windows) ? (snapshot.windows as Record<string, unknown>[]) : [];
  if (!windows.length) return false;
  const num = (value: unknown) => (typeof value === "number" ? value : Number(value));
  // Codex review (PR 836): every window carries its measured area (the CRM always sends `sqft`, worked out
  // from width × height). A window without it is refused rather than skipping the check, and the line's
  // footage must match the sum of the measured areas.
  if (!windows.every((win) => win && num(win.width) > 0 && num(win.height) > 0 && Number.isFinite(num(win.sqft)) && num(win.sqft) > 0)) {
    return false;
  }
  const total = windows.reduce((sum, win) => sum + num(win.sqft), 0);
  return Math.abs(total - item.quantity) <= Math.max(1, item.quantity * 0.03);
}

function normalizeSnapshot(input: LegacyProposalSnapshot) {
  const token = cleanText(input.token, 120);
  const legacyOrderId = cleanText(input.legacy_order_id, 120);
  const clientName = cleanText(input.client?.name, 160);
  const email = normalizeClientEmail(cleanText(input.client?.email, 191)) || "";
  const phone = cleanText(input.client?.phone, 40);
  const siteType = cleanSiteType(input.site_type);
  const leadSource = cleanText(input.lead_source, 120) || null;
  const leadIntentServiceCode = cleanText(input.lead_intent_service_code, 50).toUpperCase() || null;
  const paymentDue = cleanMoney(input.payment_due);
  const paymentMode = cleanText(input.payment_mode, 40) || null;
  const variantOfToken = cleanText(input.variant_of_token, 120) || null;
  const variantLabel = cleanText(input.variant_label, 80) || null;
  const independentScope = input.independent_scope === true;
  if (independentScope && (!variantOfToken || !variantLabel)) throw new Error("Укажите проект и название отдельного КП.");
  if ((input.items?.length || 0) > 500) throw new Error("В КП больше 500 строк. Разделите помещения на отдельные КП.");
  const warrantyYearsRaw = Number(input.warranty_years);
  const warrantyYears = Number.isInteger(warrantyYearsRaw) && warrantyYearsRaw >= 1 && warrantyYearsRaw <= 25 ? warrantyYearsRaw : null;
  const warrantyNote = cleanText(input.warranty_note, 200) || null;
  if (variantOfToken && (!/^pp_[a-z0-9]+$/i.test(variantOfToken) || variantOfToken === token)) {
    throw new Error("The main proposal of this option is invalid.");
  }
  if (!/^pp_[a-z0-9]+$/i.test(token) || !legacyOrderId || !clientName) {
    throw new Error("Legacy proposal token, order and client are required.");
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Client email is invalid.");
  }

  const items = foldBundleKpItems(Array.isArray(input.items) ? input.items : [], input.kp_show_bundle_breakdown === true).slice(0, 500).map((item, index) => ({
    serviceCode: cleanText(item.service_code, 50) || "SOLAR_FILM",
    roomName: cleanText(item.room_name, 160) || null,
    windowId: cleanText(item.window_id, 80) || null,
    titleEn: cleanText(item.title_en, 180) || `Proposal item ${index + 1}`,
    descriptionEn: cleanText(item.description_en, 2_000) || null,
    descriptionRu: cleanText(item.description_ru, 2_000) || null,
    quantity: Math.max(0.01, cleanMoney(item.quantity) || 1),
    unitLabel: cleanText(item.unit_label, 50) || "item",
    linePrice: cleanMoney(item.line_price),
    measurementSnapshot: item.measurement_snapshot && typeof item.measurement_snapshot === "object"
      ? item.measurement_snapshot as Prisma.InputJsonValue
      : undefined,
    dynamicFields: {
      ...(item.dynamic_fields && typeof item.dynamic_fields === "object" && !Array.isArray(item.dynamic_fields)
        ? item.dynamic_fields
        : {}),
      independent_scope: independentScope,
      ...(siteType ? { site_type: siteType } : {}),
      ...(leadSource ? { lead_source: leadSource } : {}),
      ...(leadIntentServiceCode ? { lead_intent_service_code: leadIntentServiceCode } : {}),
    } as Prisma.InputJsonValue,
    itemKind: cleanText(item.item_kind, 40) || "service",
    isOptional: item.is_optional === true,
    // An option starts unticked unless the snapshot says the client chose it.
    clientSelected: item.is_optional === true ? item.client_selected === true : true,
  }));
  // A choice group (e.g. 2–3 film variants) is part of the scope: exactly one
  // line of each group is selected — the first pre-selected one, else the first.
  const groups = new Map<string, typeof items>();
  items.forEach((item) => {
    const group = choiceGroupOf(item.dynamicFields);
    if (!group) return;
    item.isOptional = true;
    groups.set(group, [...(groups.get(group) ?? []), item]);
  });
  // Owner, 2026-12-28: an option may be several lines (smart film = four); a group keeps one whole option.
  const selection = resolveChoiceSelection(
    [...groups.values()].flat().map((item, index) => ({ id: String(index), fields: item.dynamicFields, selected: item.clientSelected })),
  );
  [...groups.values()].flat().forEach((item, index) => { item.clientSelected = selection.get(String(index)) === true; });
  if (!items.some((item) => !item.isOptional || choiceGroupOf(item.dynamicFields))) {
    throw new Error("The proposal has no billable lines.");
  }
  const unmeasured = items.find((item) => !filmFootageBackedByMeasurements(item));
  if (unmeasured) {
    throw new Error(`КП не опубликовано: метраж «${unmeasured.titleEn}» не подтверждён размерами окон. Внесите окна с шириной и высотой в замер — метраж посчитается сам.`);
  }

  return {
    token,
    legacyOrderId,
    canonicalLeadId: cleanText(input.canonical_lead_id, 36) || null,
    legacyClientId: cleanText(input.client?.legacy_client_id, 120),
    orderNumber: cleanText(input.order_number, 80),
    title: cleanText(input.title, 180) || `${cleanText(input.order_number, 80) || "ROLANPRO"} Proposal`,
    clientName,
    chosenClientId: cleanText(input.client?.client_id, 60) || null,
    email,
    phone,
    address: cleanText(input.client?.address, 2_000),
    siteType,
    leadSource,
    leadIntentServiceCode,
    paymentDue,
    paymentMode,
    hideSizes: typeof input.hide_sizes === "boolean" ? input.hide_sizes : null,
    variantOfToken,
    independentScope,
    variantLabel,
    warrantyYears,
    warrantyNote,
    offer: normalizePromoOffer(input.offer),
    items,
  };
}

export async function updateLegacyProposalDeposit(session: SessionLike, input: { token?: unknown; amount?: unknown }) {
  const token = cleanText(input.token, 120);
  const amount = input.amount;
  if (!/^pp_[a-z0-9]+$/i.test(token) || typeof amount !== "number" || !Number.isFinite(amount)
    || amount < 0 || cleanMoney(amount) !== amount) throw new Error("Введите сумму аванса в долларах и центах.");
  const managerId = session.roles ? getRecordManagerScope({ user: session.user, roles: session.roles }) : undefined;
  return prisma.$transaction(async (tx) => {
    const filter: Prisma.ProposalWhereInput = {
      access_token: token,
      status: "draft",
      deal: { legacy_order_id: { not: null } },
    };
    const draft = await tx.proposal.findFirst({
      where: filter,
      select: { deal: { select: { legacy_order_id: true, assigned_manager_id: true } } },
    });
    if (!draft?.deal?.legacy_order_id) throw new Error("Этот черновик недоступен для редактирования. Откройте актуальное КП.");
    const [scope] = await tx.$queryRaw<{
      orderExists: boolean;
      managerId: string | null;
      testingMode: boolean | null;
      shared: boolean;
    }[]>`
      SELECT assigned.project IS NOT NULL AS "orderExists",
             assigned.project ->> 'managerId' AS "managerId",
             payload #>> '{settings,testingMode,on}' = 'true' AS "testingMode",
             EXISTS (
               SELECT 1 FROM jsonb_array_elements(payload -> 'proposals') AS proposals(proposal)
               WHERE proposal ->> 'token' = ${token} AND proposal ->> 'status' <> 'Draft'
             ) AS "shared"
      FROM legacy_workspaces
      LEFT JOIN LATERAL (
        SELECT project FROM jsonb_array_elements(payload -> 'orders') AS orders(project)
        WHERE project ->> 'id' = ${draft.deal.legacy_order_id}
        LIMIT 1
      ) assigned ON true
      WHERE workspace_id = 'primary'
    `;
    if (managerId && !scope?.testingMode) {
      const responsible = scope?.orderExists ? scope.managerId : draft.deal.assigned_manager_id;
      const managerIds = [managerId, ...(session.user.legacy_user_ids || [])];
      if (!responsible || !managerIds.includes(responsible)) {
        throw new Error("Менять аванс может владелец или ответственный менеджер проекта.");
      }
    }
    if (scope?.shared) throw new Error("КП уже открыто или отправлено. Откройте проект заново, чтобы сохранить аванс новой версией.");
    // Claim the draft row before reading its total or touching its deposit.
    const claimed = await tx.proposal.updateMany({ where: filter, data: { updated_at: new Date() } });
    if (!claimed.count) throw new Error("Этот черновик недоступен для редактирования. Откройте актуальное КП.");
    const proposal = await tx.proposal.findUniqueOrThrow({
      where: { access_token: token },
      select: { proposal_id: true, selected_total_amount: true, property_type: true, deposit: { select: { status: true } } },
    });
    if (proposal.deposit?.status === "paid") throw new Error("Аванс по этому КП уже оплачен.");
    const limit = customDepositLimit(Number(proposal.selected_total_amount), proposal.property_type);
    if (amount > limit) throw new Error(`Максимальный аванс по этому КП — $${limit.toFixed(2)}.`);
    const values = {
      amount,
      payment_reference: "custom",
      legal_cap_amount: proposal.property_type === "residential" && residentialDepositLegalCapOn() ? limit : null,
    };
    return tx.deposit.upsert({
      where: { proposal_id: proposal.proposal_id },
      update: values,
      create: { ...values, proposal_id: proposal.proposal_id, status: "pending" },
      select: { deposit_id: true },
    });
  });
}

export async function publishLegacyProposal(session: SessionLike, input: LegacyProposalSnapshot) {
  const snapshot = normalizeSnapshot(input);
  const existing = await prisma.proposal.findUnique({
    where: { access_token: snapshot.token },
    select: { proposal_id: true, status: true, deal_id: true, client_id: true, sent_at: true, client_viewed_at: true, promo_accepted_at: true, variant_group: true,
      proposal_items: { select: { dynamic_fields: true }, take: 1 } },
  });
  if (existing) {
    const fields = existing.proposal_items?.[0]?.dynamic_fields as Record<string, unknown> | undefined;
    if ((fields?.independent_scope === true) !== snapshot.independentScope || (snapshot.independentScope && existing.variant_group)) {
      throw new Error("Для смены типа создайте новое КП.");
    }
  }
  if (existing && ["agreement_signed", "approved", "finalized"].includes(existing.status)) {
    throw new Error("A signed proposal cannot be overwritten. Create a new proposal version.");
  }
  if (existing?.status === "superseded") {
    throw new Error("Клиент выбрал другой вариант КП. Этот вариант закрыт.");
  }

  const result = await prisma.$transaction(async (tx) => {
    const pipelineStatus = await tx.pipelineStatus.findUnique({
      where: { status_code: "PROPOSAL_SENT" },
      select: { pipeline_status_id: true },
    });
    if (!pipelineStatus) throw new Error("PROPOSAL_SENT pipeline status is not configured.");

    const serviceTypes = await tx.serviceType.findMany({
      where: { service_code: { in: [...new Set(snapshot.items.map(item => item.serviceCode)), "SOLAR_FILM"] } },
      select: { service_type_id: true, service_code: true },
    });
    const serviceTypeByCode = new Map(serviceTypes.map(item => [item.service_code, item.service_type_id]));
    const fallbackServiceTypeId = serviceTypeByCode.get("SOLAR_FILM") || serviceTypes[0]?.service_type_id;
    if (!fallbackServiceTypeId) throw new Error("No proposal service type is configured.");

    let clientId = existing?.client_id;
    let dealId = existing?.deal_id;
    // An option belongs to the main КП's deal and client: one project, one deal.
    let variantGroup: string | null = null;
    if (snapshot.variantOfToken) {
      const main = await tx.proposal.findUnique({
        where: { access_token: snapshot.variantOfToken },
        select: {
          proposal_id: true,
          deal_id: true,
          client_id: true,
          variant_group: true,
          deal: { select: { legacy_order_id: true } },
        },
      });
      if (!main || main.deal?.legacy_order_id !== snapshot.legacyOrderId) {
        throw new Error("Сначала опубликуйте основное КП этого проекта.");
      }
      if (existing && existing.deal_id !== main.deal_id) throw new Error("Этот вариант относится к другому проекту.");
      // Separate apartments share the deal and contact, never the mutually exclusive signing group.
      if (!snapshot.independentScope) {
        variantGroup = main.variant_group ?? main.proposal_id;
        const chosen = await tx.proposal.findFirst({
          where: {
            OR: [{ variant_group: variantGroup }, { proposal_id: variantGroup }],
            status: { in: ["agreement_signed", "approved", "finalized"] },
            ...(existing ? { proposal_id: { not: existing.proposal_id } } : {}),
          },
          select: { proposal_id: true },
        });
        if (chosen) throw new Error("Клиент уже выбрал один из вариантов КП. Новый вариант не нужен.");
        if (!main.variant_group) {
          await tx.proposal.update({ where: { proposal_id: main.proposal_id }, data: { variant_group: variantGroup } });
        }
      }
      clientId = main.client_id;
      dealId = main.deal_id;
    }
    if (!clientId || !dealId) {
      const contact = { email: snapshot.email, phone: snapshot.phone };
      await lockClientIdentity(tx, contact);
      const managerId = session.roles ? getRecordManagerScope({ user: session.user, roles: session.roles }) : undefined;
      // A client the manager picked after a conflict wins; it must be visible to them.
      const chosen = snapshot.chosenClientId
        ? await tx.client.findFirst({ where: { client_id: snapshot.chosenClientId, ...buildClientReuseWhere(managerId) } })
        : null;
      if (snapshot.chosenClientId && !chosen) throw new Error("Выбранный клиент недоступен.");
      const match = chosen ? null : await findExistingClientByIdentity(tx, contact);
      if (match?.conflictingClient) {
        throw new ClientIdentityConflictError(
          match.client.client_id,
          match.conflictingClient.client_id,
          match.matches.map((item) => item.client_id),
        );
      }
      const client = chosen
        ? chosen
        : match
        ? match.client
        : await tx.client.create({
        data: {
          client_code: `LEG-${crypto.randomUUID().slice(0, 8)}`,
          name: snapshot.clientName,
          email: snapshot.email || null,
          phone: snapshot.phone || null,
          service_address: snapshot.address || null,
          notes: `Imported from legacy client ${snapshot.legacyClientId || "unknown"}.`,
        },
      });
      clientId = client.client_id;
      // Google Ads spec §3: the opportunity keeps the acquisition touchpoint
      // (gclid/UTM) captured when this person first came in as a website lead.
      const sourceWorkspace = await tx.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } });
      const sourceProject = ((sourceWorkspace?.payload as any)?.orders || []).find((order: any) => order.id === snapshot.legacyOrderId);
      if (sourceProject?.canonicalLeadId && snapshot.canonicalLeadId && sourceProject.canonicalLeadId !== snapshot.canonicalLeadId) throw new Error("The original project lead cannot be replaced.");
      const sourceLeadId = sourceProject?.canonicalLeadId || snapshot.canonicalLeadId;
      const ownsProject = sourceProject?.canonicalLeadId === sourceLeadId && (!managerId || [session.user.user_id, ...(session.user.legacy_user_ids || [])].includes(sourceProject.managerId));
      const sourceLead = sourceLeadId ? await tx.lead.findFirst({
        where: { lead_id: sourceLeadId, ...(ownsProject ? {} : buildLeadScopeWhere(managerId)) }, select: { lead_id: true },
      }) : null;
      if (sourceLeadId && !sourceLead) throw new Error("The original lead is not accessible.");
      const touchpoint = await findAcquisitionTouchpoint(tx, sourceLead
        ? { lead_id: sourceLead.lead_id }
        : { legacy_order_id: snapshot.legacyOrderId });
      const touchpointId = touchpoint?.acquisition_touchpoint_id ?? null;
      const deal = await tx.deal.create({
        data: {
          deal_code: `LEG-${crypto.randomUUID().slice(0, 8)}`,
          client_id: clientId,
          attribution_touchpoint_id: touchpointId,
          lead_id: sourceLead?.lead_id ?? touchpoint?.lead_id ?? null,
          legacy_order_id: snapshot.legacyOrderId,
          assigned_manager_id: session.user.user_id,
          pipeline_status_id: pipelineStatus.pipeline_status_id,
          title: snapshot.title,
          estimated_value: snapshot.items.reduce((sum, item) => sum + item.linePrice, 0),
          currency: "USD",
          notes: `Imported from legacy order ${snapshot.legacyOrderId}.`,
        },
      });
      dealId = deal.deal_id;
    }

    // Publishing a proposal never rewrites an existing client card: a repeat
    // customer's new property is the job address of this proposal/project,
    // not the client's account address or name. Only contact fields the card
    // is missing are filled in, and only when no other client owns them.
    const contact = { email: snapshot.email, phone: snapshot.phone };
    await lockClientIdentity(tx, contact);
    const identityConflict = await findExistingClientByIdentity(tx, contact, clientId!);
    const current = await tx.client.findUnique({
      where: { client_id: clientId! },
      select: { email: true, phone: true },
    });
    if (!identityConflict && current) {
      await tx.client.update({
        where: { client_id: clientId! },
        data: {
          email: current.email ? undefined : snapshot.email || undefined,
          phone: current.phone ? undefined : snapshot.phone || undefined,
        },
      });
    }

    // The scope is the required lines plus the chosen alternative of each choice
    // group; plain options count once the client ticks them.
    const total = snapshot.items
      .filter((item) => !item.isOptional || (choiceGroupOf(item.dynamicFields) && item.clientSelected))
      .reduce((sum, item) => sum + item.linePrice, 0);
    // Owner, 2026-12-24: the lines stay at the base price; a running promo comes off what the client pays.
    // A line-by-line promo (solar film only, 2026-12-28) counts its dollars from the lines the client keeps.
    const selectionOffer = offerForSelection(
      snapshot.offer,
      snapshot.items.map((item) => ({ line_price: item.linePrice, client_selected: item.clientSelected, dynamic_fields: item.dynamicFields })),
    );
    const selectedTotal = promoSelectedTotal(
      snapshot.items.filter((item) => item.clientSelected).reduce((sum, item) => sum + item.linePrice, 0),
      selectionOffer,
      promoActive(selectionOffer, existing ?? {}),
    );
    const promoOffer = snapshot.offer ? (snapshot.offer as unknown as Prisma.InputJsonValue) : Prisma.DbNull;
    const proposal = existing
      ? await tx.proposal.update({
          where: { proposal_id: existing.proposal_id, status: existing.status },
          data: {
            title: snapshot.title,
            status: existing.status,
            subtotal_amount: total,
            selected_total_amount: selectedTotal,
            property_type: snapshot.siteType === "COMMERCIAL" ? "commercial" : "residential",
            recipient_name: snapshot.clientName,
            job_address: snapshot.address || null,
            ...(snapshot.hideSizes === null ? {} : { hide_sizes: snapshot.hideSizes }),
            ...(snapshot.variantLabel ? { variant_label: snapshot.variantLabel } : {}),
            ...(variantGroup || snapshot.independentScope ? { variant_group: variantGroup, variant_label: snapshot.variantLabel, warranty_years: snapshot.warrantyYears, warranty_note: snapshot.warrantyNote } : {}),
            promo_offer: promoOffer,
            client_message: "Review the saved project scope below, approve the proposal, and continue to payment when ready.",
            notes: `Canonical copy of legacy order ${snapshot.legacyOrderId}.`,
          },
        })
      : await tx.proposal.create({
          data: {
            deal_id: dealId!,
            client_id: clientId!,
            created_by: session.user.user_id,
            title: snapshot.title,
            status: "draft",
            access_token: snapshot.token,
            currency: "USD",
            subtotal_amount: total,
            selected_total_amount: selectedTotal,
            property_type: snapshot.siteType === "COMMERCIAL" ? "commercial" : "residential",
            recipient_name: snapshot.clientName,
            job_address: snapshot.address || null,
            // Owner, 2026-12-18 («Да» to sizes hidden from the start): a new КП hides the sizes unless the
            // manager turned the switch off for this project.
            hide_sizes: snapshot.hideSizes !== false,
            variant_group: variantGroup,
            variant_label: snapshot.variantLabel,
            warranty_years: variantGroup || snapshot.independentScope ? snapshot.warrantyYears : null,
            warranty_note: variantGroup || snapshot.independentScope ? snapshot.warrantyNote : null,
            promo_offer: promoOffer,
            client_message: "Review the saved project scope below, approve the proposal, and continue to payment when ready.",
            notes: `Canonical copy of legacy order ${snapshot.legacyOrderId}.`,
          },
        });

    if (existing) {
      await tx.proposalItem.deleteMany({ where: { proposal_id: proposal.proposal_id } });
    }
    await tx.proposalItem.createMany({
      data: snapshot.items.map((item, index) => ({
        proposal_id: proposal.proposal_id,
        service_type_id: serviceTypeByCode.get(item.serviceCode) || fallbackServiceTypeId,
        item_kind: item.itemKind,
        room_name: item.roomName,
        window_id: item.windowId,
        title_ru: item.titleEn,
        title_en: item.titleEn,
        description_ru: item.descriptionRu || item.descriptionEn,
        description_en: item.descriptionEn,
        measurement_snapshot: item.measurementSnapshot,
        dynamic_fields: item.dynamicFields,
        quantity: item.quantity,
        unit_label: item.unitLabel,
        line_price: item.linePrice,
        is_optional: item.isOptional,
        client_selected: item.clientSelected,
        sort_order: index + 1,
      })),
    });

    const existingDeposit = await tx.deposit.findUnique({
      where: { proposal_id: proposal.proposal_id },
      select: { deposit_id: true, status: true },
    });
    const legalCap = snapshot.siteType === "RESIDENTIAL" && residentialDepositLegalCapOn() ? Math.min(total * 0.1, 1_000) : null;
    const custom = snapshot.paymentMode === "custom";
    const propertyType = snapshot.siteType === "COMMERCIAL" ? "commercial" : "residential";
    // Owner, 2026-12-18: the manager picks 10% or 50% per КП. The server counts
    // the amount itself from the selected scope instead of trusting the browser.
    const pickedPercent = depositPercentFromMode(snapshot.paymentMode);
    const amount = pickedPercent !== null
      ? calculatePercentDeposit(selectedTotal, pickedPercent, propertyType)
      : custom
        ? Math.min(snapshot.paymentDue, customDepositLimit(selectedTotal, propertyType))
        : snapshot.paymentDue;
    if ((amount > 0 || custom) && existingDeposit?.status !== "paid") {
      await tx.deposit.upsert({
        where: { proposal_id: proposal.proposal_id },
        update: {
          amount,
          legal_cap_amount: legalCap,
          payment_reference: snapshot.paymentMode,
        },
        create: {
          proposal_id: proposal.proposal_id,
          amount,
          status: "pending",
          legal_cap_amount: legalCap,
          payment_reference: snapshot.paymentMode,
        },
      });
    } else if (snapshot.paymentDue === 0 && existingDeposit?.status === "pending") {
      await tx.deposit.delete({ where: { deposit_id: existingDeposit.deposit_id } });
    }

    if (!snapshot.independentScope) await tx.deal.update({
      where: { deal_id: dealId! },
      // An option does not change the deal's value: the main КП holds it until the client picks.
      data: variantGroup
        ? { pipeline_status_id: pipelineStatus.pipeline_status_id }
        : { estimated_value: total, pipeline_status_id: pipelineStatus.pipeline_status_id },
    });
    return proposal;
  });

  return {
    proposal_id: result.proposal_id,
    proposal_code: result.proposal_code,
    public_url: `${getEnv().appUrl.replace(/\/$/, "")}/proposal/${result.access_token}`,
    hide_sizes: result.hide_sizes,
  };
}

/**
 * Owner, 2026-12-18: «Скрыть размеры в коммерческом предложении». Turns the client's view of the sizes off or
 * on for a published КП of a CRM project, any status: it changes only what the client page shows, never the
 * price or the lines. After the client approves, the page shows the sizes whatever this says.
 */
export async function setLegacyProposalHideSizes(session: SessionLike, input: { token?: unknown; hide?: unknown }) {
  const token = cleanText(input.token, 120);
  if (!/^pp_[a-z0-9]+$/i.test(token) || typeof input.hide !== "boolean") throw new Error("Не указано КП или выбор.");
  const proposal = await findManagedLegacyProposal(session, token);
  const updated = await prisma.proposal.update({
    where: { proposal_id: proposal.proposal_id },
    data: { hide_sizes: input.hide },
    select: { hide_sizes: true },
  });
  return { hide_sizes: updated.hide_sizes };
}

/** A published КП of a CRM project that this person may change: the owner, or the project's current manager. */
async function findManagedLegacyProposal(session: SessionLike, token: string) {
  const proposal = await prisma.proposal.findFirst({
    where: { access_token: token, deal: { legacy_order_id: { not: null } } },
    select: { proposal_id: true, status: true, property_type: true, deal: { select: { legacy_order_id: true, assigned_manager_id: true } } },
  });
  if (!proposal?.deal?.legacy_order_id) throw new Error("КП не найдено. Соберите его заново.");
  const managerId = session.roles ? getRecordManagerScope({ user: session.user, roles: session.roles }) : undefined;
  if (managerId) {
    // The project's current manager decides, as for the deposit: the deal keeps whoever published the КП,
    // while the CRM project may have been handed to another manager since.
    const [scope] = await prisma.$queryRaw<{ orderExists: boolean; managerId: string | null; testingMode: boolean | null }[]>`
      SELECT assigned.project IS NOT NULL AS "orderExists",
             assigned.project ->> 'managerId' AS "managerId",
             payload #>> '{settings,testingMode,on}' = 'true' AS "testingMode"
      FROM legacy_workspaces
      LEFT JOIN LATERAL (
        SELECT project FROM jsonb_array_elements(payload -> 'orders') AS orders(project)
        WHERE project ->> 'id' = ${proposal.deal.legacy_order_id}
        LIMIT 1
      ) assigned ON true
      WHERE workspace_id = 'primary'
    `;
    if (!scope?.testingMode) {
      const responsible = scope?.orderExists ? scope.managerId : proposal.deal.assigned_manager_id;
      const mine = [managerId, ...(session.user.legacy_user_ids || [])];
      if (!responsible || !mine.includes(responsible)) throw new Error("Это КП ведёт другой менеджер.");
    }
  }
  return proposal;
}

const OFFER_LOCKED_STATUSES = ["agreement_signed", "approved", "finalized", "expired", "superseded"] as const;
const OFFER_LOCKED_MESSAGE = "Клиент уже принял решение по этому КП — акцию менять нельзя.";

/**
 * Owner, 2026-12-24: «гибкая система» — the manager sets or changes a КП's offer (base and promo price per
 * sq ft, promo end, what is included, video) from the КП window, also after sending. The lines stay as
 * they are; the selected total and an unpaid standard deposit follow the promo. An approved or closed КП
 * keeps what the client approved.
 */
export async function setLegacyProposalOffer(session: SessionLike, input: { token?: unknown; offer?: unknown }) {
  const token = cleanText(input.token, 120);
  if (!/^pp_[a-z0-9]+$/i.test(token)) throw new Error("Не указано КП.");
  const proposal = await findManagedLegacyProposal(session, token);
  if ((OFFER_LOCKED_STATUSES as readonly string[]).includes(proposal.status)) throw new Error(OFFER_LOCKED_MESSAGE);
  const offer: PromoOffer | null = normalizePromoOffer(input.offer);
  return prisma.$transaction(async (tx) => {
    // Codex review of PR 953: the client may sign between the check above and this write. The write itself
    // carries the status check, so an offer change never reprices a КП the client has already accepted.
    const changed = await tx.proposal.updateMany({
      where: { proposal_id: proposal.proposal_id, status: { notIn: [...OFFER_LOCKED_STATUSES] }, promo_accepted_at: null },
      data: { promo_offer: offer ? (offer as unknown as Prisma.InputJsonValue) : Prisma.DbNull },
    });
    if (changed.count !== 1) throw new Error(OFFER_LOCKED_MESSAGE);
    const totals = await recalculateProposalTotalsWithPromo(tx, proposal.proposal_id);
    await syncUnpaidDepositToTotal(tx, proposal, Number(totals.selected_total_amount));
    return { offer, selected_total_amount: Number(totals.selected_total_amount) };
  });
}
