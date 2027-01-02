import { missingRequiredFields, requiredFieldRules } from "@/features/crm-shell/contact-field-rules";
import { calculatePercentDeposit, calculateSuggestedDeposit, customDepositLimit, residentialDepositLegalCapOn } from "@/features/payments/policy";
import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { ROLE_CODES } from "@/lib/auth/constants";
import { logSalesActivity } from "@/features/sales/activity";
import { serializeProposalDetail, serializeProposalListItem, serializePublicProposal } from "@/features/proposals/serializers";
import { AGREEMENT_STATUSES, DEPOSIT_STATUSES, PROPOSAL_STATUSES } from "@/features/proposals/api";
import { lockVariantGroup, supersedeOtherVariants } from "@/features/proposals/variants";
import { onDepositPaid, onProposalApproved, onProposalSent } from "@/features/core/events";
import { getServiceCalculatorBootstrap } from "@/features/calculator/bootstrap";
import { calculateLineEconomics, calculateLineTotal, getServiceAddonById, getServiceTypeById } from "@/features/calculator/logic";
import { holidayGreetingLine } from "@/features/holidays/holiday-calendar";
import { getActiveHolidayDecor } from "@/features/holidays/holiday-settings";
import { buildProposalEmail, buildProposalSms } from "@/features/proposals/email";
import {
  describeProposalSendChannels,
  PROPOSAL_SEND_PROTECTED_STATUSES,
  proposalSendMode,
  type ProposalSendChannel,
} from "@/features/proposals/send-outcome";
import { sendPrimaryGmail } from "@/features/gmail/service";
import { getTwilioConfig, sendSms, sendWhatsApp, twilioErrorDetail, WHATSAPP_WINDOW_CLOSED, whatsappSessionOpen } from "@/features/twilio/service";
import { holdForClientHours } from "@/features/client-hours/queue";
import type { ClientMessageDraft } from "@/features/client-hours/worker";
import { normalizePhoneE164 } from "@/features/google-ads/normalization";
import { getEnv } from "@/lib/env";
import { runCrmEngine } from "@/features/crm-shell/engine";
import { readWorkspace } from "@/lib/operations-agent/legacy-workspace";
import { activeUsersWithRole, kickPushCycle } from "@/features/push/dispatcher";
import { notifyStaffByTelegramAndEmail } from "@/features/proposals/staff-notice";
import { addProposalViewedToWorkspace, proposalViewedMessage, proposalViewedNotifications, type ViewedProposal } from "@/features/proposals/viewed-notice";
import type { CalculatorCard } from "@/features/calculator/types";
import { proposalRecipientName } from "@/features/proposals/recipient";
import { protectedPaymentInstructions } from "@/features/payments/public-options";
import { depositPercentFromMode, legacyNoDepositUpfront, proposalSignatureRequired, proposalValidUntil } from "@/features/proposals/approval-policy";
import { clientEnglish } from "@/features/proposals/client-english";
import { allRoomsDeferred, resolveChoiceSelection } from "@/features/proposals/choice-groups";
import { clientPromoOffer, offerForSelection, offerHasDiscount, promoActive, proposalPromoOffer, publicValidThrough } from "@/features/proposals/promo-offer";
import { recalculateProposalTotalsWithPromo, syncUnpaidDepositToTotal } from "@/features/proposals/promo-totals";

type SessionLike = {
  user: {
    user_id: string;
  };
  roles: string[];
};

type ProposalDbClient = typeof prisma | Prisma.TransactionClient;

function isOwner(session: SessionLike) {
  return session.roles.includes(ROLE_CODES.OWNER);
}

function toNumber(value: { toString(): string } | null | undefined) {
  return value ? Number(value.toString()) : 0;
}

function jsonOrDbNull(value: Prisma.InputJsonValue | null | undefined) {
  return value ?? Prisma.DbNull;
}

function jsonOrUndefined(value: Prisma.InputJsonValue | null | undefined) {
  if (value === undefined) {
    return undefined;
  }

  return value ?? Prisma.DbNull;
}

export function buildProposalWhere(session: SessionLike, proposalId?: string) {
  if (isOwner(session)) {
    return proposalId ? { proposal_id: proposalId } : {};
  }

  return {
    ...(proposalId ? { proposal_id: proposalId } : {}),
    OR: [{ created_by: session.user.user_id }, { deal: { assigned_manager_id: session.user.user_id } }],
  };
}

async function getPipelineStatusId(statusCode: string) {
  const status = await prisma.pipelineStatus.findUnique({
    where: {
      status_code: statusCode,
    },
    select: {
      pipeline_status_id: true,
    },
  });

  return status?.pipeline_status_id ?? null;
}

function makeProposalAccessToken() {
  return `proposal_${crypto.randomUUID().replace(/-/g, "")}`;
}

function isProposalApproved(status: string) {
  return status === PROPOSAL_STATUSES.APPROVED;
}

function isProposalExpired(status: string) {
  return status === PROPOSAL_STATUSES.EXPIRED;
}

function isProposalSuperseded(status: string) {
  return status === PROPOSAL_STATUSES.SUPERSEDED;
}

function isProposalPublicLocked(status: string) {
  return status === PROPOSAL_STATUSES.AGREEMENT_SIGNED || isProposalApproved(status) || isProposalExpired(status);
}

function estimateLinePrice(serviceCode: string, sqft: number, thickness?: string | null) {
  switch (serviceCode) {
    case "SMART_FILM":
      return sqft * 85;
    case "SOLAR_FILM":
      return sqft * 19;
    case "SAFETY_FILM": {
      const base = sqft * 24;
      return thickness?.includes("8") ? base * 1.12 : base;
    }
    case "WASHING":
      return sqft * 1.5;
    case "REMOVAL":
      return sqft * 2.5;
    case "SILICONE":
      return sqft * 1.75;
    case "ELECTRICAL_WORK":
      return 350;
    default:
      return Math.max(100, sqft * 12);
  }
}

function asRecord(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  return value as Record<string, unknown>;
}

function normalizeDynamicFields(value: unknown): Prisma.InputJsonObject | null {
  const record = asRecord(value);

  if (!record) {
    return null;
  }

  const normalizedEntries = Object.entries(record).filter(([, entryValue]) => {
    if (entryValue === null || entryValue === undefined) {
      return false;
    }

    if (typeof entryValue === "string") {
      return entryValue.trim().length > 0;
    }

    return typeof entryValue === "number" || typeof entryValue === "boolean";
  });

  return normalizedEntries.length > 0
    ? (Object.fromEntries(normalizedEntries) as Prisma.InputJsonObject)
    : null;
}

function normalizeAddonsSnapshot(value: unknown) {
  if (!Array.isArray(value)) {
    return null;
  }

  const normalized = value
    .map((entry) => {
      const record = asRecord(entry);

      if (!record) {
        return null;
      }

      return {
        id:
          typeof record.id === "string" && record.id.trim()
            ? record.id.trim()
            : `addon-${crypto.randomUUID().replace(/-/g, "")}`,
        service_addon_id:
          typeof record.service_addon_id === "string" && record.service_addon_id.trim()
            ? record.service_addon_id.trim()
            : null,
        addon_code:
          typeof record.addon_code === "string" && record.addon_code.trim() ? record.addon_code.trim() : null,
        name_ru: typeof record.name_ru === "string" && record.name_ru.trim() ? record.name_ru.trim() : null,
        name_en: typeof record.name_en === "string" && record.name_en.trim() ? record.name_en.trim() : null,
        unit_type:
          typeof record.unit_type === "string" && record.unit_type.trim() ? record.unit_type.trim() : null,
        quantity:
          typeof record.quantity === "number"
            ? record.quantity
            : typeof record.quantity === "string" && record.quantity.trim()
              ? Number(record.quantity)
              : null,
        unit_price_override:
          typeof record.unit_price_override === "number"
            ? record.unit_price_override
            : typeof record.unit_price_override === "string" && record.unit_price_override.trim()
              ? Number(record.unit_price_override)
              : null,
        manual_label:
          typeof record.manual_label === "string" && record.manual_label.trim() ? record.manual_label.trim() : null,
      };
    })
    .filter(
      (
        entry,
      ): entry is {
        id: string;
        service_addon_id: string | null;
        addon_code: string | null;
        name_ru: string | null;
        name_en: string | null;
        unit_type: string | null;
        quantity: number | null;
        unit_price_override: number | null;
        manual_label: string | null;
      } =>
        Boolean(entry && (entry.service_addon_id || entry.addon_code || entry.manual_label || entry.name_ru || entry.name_en)),
    );

  return normalized.length > 0 ? normalized : null;
}

function normalizeCalculatorDynamicFields(value: unknown) {
  const record = asRecord(value);

  if (!record) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(record).map(([key, entryValue]) => {
      if (
        entryValue === null ||
        typeof entryValue === "string" ||
        typeof entryValue === "number" ||
        typeof entryValue === "boolean"
      ) {
        return [key, entryValue];
      }

      return [key, null];
    }),
  ) as Record<string, string | number | boolean | null>;
}

function normalizeCalculatorCards(value: unknown): CalculatorCard[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((entry, index) => {
      const record = asRecord(entry);

      if (!record) {
        return null;
      }

      const pricing = asRecord(record.pricing);
      const addonsSnapshot = normalizeAddonsSnapshot(record.addons);

      const card: CalculatorCard = {
        id: typeof record.id === "string" && record.id.trim() ? record.id.trim() : `card-${index + 1}`,
        service_type_id:
          typeof record.service_type_id === "string" && record.service_type_id.trim() ? record.service_type_id.trim() : null,
        selected_category_code:
          typeof record.selected_category_code === "string" && record.selected_category_code.trim()
            ? record.selected_category_code.trim()
            : null,
        selected_brand_code:
          typeof record.selected_brand_code === "string" && record.selected_brand_code.trim()
            ? record.selected_brand_code.trim()
            : null,
        film_id: typeof record.film_id === "string" && record.film_id.trim() ? record.film_id.trim() : null,
        dynamic_fields: normalizeCalculatorDynamicFields(record.dynamic_fields),
        pricing: {
          service_unit_price_override:
            pricing && typeof pricing.service_unit_price_override === "number"
              ? pricing.service_unit_price_override
              : pricing && typeof pricing.service_unit_price_override === "string" && pricing.service_unit_price_override.trim()
                ? Number(pricing.service_unit_price_override)
                : null,
          block_unit_price_override:
            pricing && typeof pricing.block_unit_price_override === "number"
              ? pricing.block_unit_price_override
              : pricing && typeof pricing.block_unit_price_override === "string" && pricing.block_unit_price_override.trim()
                ? Number(pricing.block_unit_price_override)
                : null,
        },
        addons: (addonsSnapshot ?? []).map((addon) => ({
          id: addon.id,
          service_addon_id: addon.service_addon_id,
          addon_code: addon.addon_code,
          name_ru: addon.name_ru,
          name_en: addon.name_en,
          unit_type: addon.unit_type,
          quantity: addon.quantity,
          unit_price_override: addon.unit_price_override,
          manual_label: addon.manual_label,
        })),
        notes: typeof record.notes === "string" ? record.notes : "",
      };

      return card.service_type_id ? card : null;
    })
    .filter((card): card is CalculatorCard => Boolean(card));
}

function buildCalculatorItemTitles(
  card: CalculatorCard,
  serviceType: { name_ru: string; name_en: string },
  lineIndex: number,
) {
  const roomName = typeof card.dynamic_fields.room_name === "string" && card.dynamic_fields.room_name.trim()
    ? card.dynamic_fields.room_name.trim()
    : null;

  if (roomName) {
    return {
      title_ru: `${roomName} · ${serviceType.name_ru}`,
      title_en: `${roomName} · ${serviceType.name_en}`,
    };
  }

  return {
    title_ru: `${serviceType.name_ru} · расчет ${lineIndex}`,
    title_en: `${serviceType.name_en} · line ${lineIndex}`,
  };
}

function buildCalculatorItemDescription(
  card: CalculatorCard,
  lineAddons: ReturnType<typeof normalizeAddonsSnapshot>,
  film: {
    brand_name_ru: string;
    model_name_ru: string;
    brand_name_en: string;
    model_name_en: string;
    thickness: string | null;
  } | null,
) {
  const notes = card.notes.trim();
  const addonsLabel = lineAddons?.length
    ? lineAddons
        .map((addon) => addon.manual_label ?? addon.name_ru ?? addon.name_en ?? addon.addon_code ?? "addon")
        .join(", ")
    : null;

  return {
    description_ru: [film ? `${film.brand_name_ru} ${film.model_name_ru}` : null, film?.thickness ?? null, addonsLabel ? `Допы: ${addonsLabel}` : null, notes || null]
      .filter((value): value is string => Boolean(value))
      .join(" · "),
    description_en: [film ? `${film.brand_name_en} ${film.model_name_en}` : null, film?.thickness ?? null, notes || null]
      .filter((value): value is string => Boolean(value))
      .join(" · "),
  };
}

/**
 * Alternatives (dynamic_fields.choice_group, e.g. film variants): exactly one
 * line per group stays selected. The line the client just picked wins; if the
 * client unticked the last one, the recommended (first) line comes back.
 */
async function enforceProposalChoiceGroups(
  tx: ProposalDbClient,
  proposalId: string,
  requested: Array<{ proposal_item_id: string; client_selected: boolean }>,
) {
  const items = await tx.proposalItem.findMany({
    where: { proposal_id: proposalId, is_optional: true },
    select: { proposal_item_id: true, client_selected: true, dynamic_fields: true, sort_order: true, title_en: true },
    orderBy: { sort_order: "asc" },
  });
  // Owner, 2026-12-28: an option may be several lines sold together (smart film = four lines); they follow one tap.
  const picked = requested.filter((item) => item.client_selected).map((item) => item.proposal_item_id);
  // The lines were already saved as sent; the first picked line of a group (in the КП's order) decides it.
  const selection = resolveChoiceSelection(
    items.map((item) => ({ id: item.proposal_item_id, fields: item.dynamic_fields, selected: item.client_selected })),
    picked,
  );
  if (allRoomsDeferred(items.map(item => ({
    dynamic_fields: item.dynamic_fields, client_selected: selection.get(item.proposal_item_id) ?? item.client_selected,
  })))) throw new Error("Please keep at least one room in the proposal.");
  const chosenTitles: string[] = [];
  for (const item of items) {
    const selected = selection.get(item.proposal_item_id);
    if (selected === undefined) continue;
    if (selected) chosenTitles.push(item.title_en);
    if (item.client_selected !== selected) {
      await tx.proposalItem.update({
        where: { proposal_item_id: item.proposal_item_id },
        data: { client_selected: selected, selection_updated_at: new Date() },
      });
    }
  }
  return chosenTitles;
}

async function recalculateProposalTotals(tx: ProposalDbClient, proposalId: string) {
  // Owner, 2026-12-24: a running promo comes off the selected total; after it ends the base price applies.
  return recalculateProposalTotalsWithPromo(tx as Prisma.TransactionClient, proposalId);
}

function buildProposalItemTitle(
  roomName: string | null | undefined,
  serviceNameRu: string,
  serviceNameEn: string,
) {
  const room = roomName?.trim();

  return {
    title_ru: room ? `${room} · ${serviceNameRu}` : serviceNameRu,
    title_en: room ? `${room} · ${serviceNameEn}` : serviceNameEn,
  };
}

const proposalItemInclude = {
  measurement: {
    select: {
      measurement_id: true,
      room_name: true,
      office_name: true,
      zone_name: true,
      floor: true,
      window_id: true,
      width: true,
      height: true,
      sqft: true,
      quantity: true,
      glass_type: true,
      orientation: true,
      access_type: true,
      notes: true,
    },
  },
  service_type: {
    select: {
      service_type_id: true,
      service_code: true,
      name_ru: true,
      name_en: true,
    },
  },
  film: {
    select: {
      film_id: true,
      category_name_ru: true,
      category_name_en: true,
      brand_name_ru: true,
      brand_name_en: true,
      model_name_ru: true,
      model_name_en: true,
      thickness: true,
      // Характеристики уже хранятся в FilmCatalog, но раньше не
      // выбирались — поэтому клиент видел только название плёнки.
      vlt_percent: true,
      uv_rejection_percent: true,
      ir_rejection_percent: true,
      tser_percent: true,
    },
  },
} as const;

const proposalInclude = {
  deal: {
    include: {
      pipeline_status: {
        select: {
          status_code: true,
          name_ru: true,
          name_en: true,
          color_token: true,
        },
      },
      assigned_manager: {
        select: {
          user_id: true,
          full_name: true,
          email: true,
        },
      },
    },
  },
  client: {
    select: {
      client_id: true,
      client_code: true,
      name: true,
      phone: true,
      email: true,
      service_address: true,
    },
  },
  survey: {
    select: {
      survey_id: true,
      status: true,
      consultation: {
        select: {
          consultation_id: true,
          title: true,
          scheduled_start_at: true,
        },
      },
    },
  },
  created_by_user: {
    select: {
      user_id: true,
      full_name: true,
      email: true,
    },
  },
  proposal_items: {
    orderBy: {
      sort_order: "asc",
    },
    include: proposalItemInclude,
  },
  proposal_events: {
    orderBy: {
      created_at: "desc",
    },
    include: {
      actor_user: {
        select: {
          user_id: true,
          full_name: true,
        },
      },
    },
  },
  agreement: true,
  deposit: true,
  project: {
    select: {
      project_id: true,
      project_code: true,
      title: true,
      payment_status: {
        select: {
          status_code: true,
          name_ru: true,
        },
      },
      project_status: {
        select: {
          status_code: true,
          name_ru: true,
        },
      },
    },
  },
} as const;

async function createProposalEvent(
  tx: ProposalDbClient,
  input: {
    proposalId: string;
    actorUserId?: string | null;
    actorType: "manager" | "client" | "system";
    eventKey: string;
    message: string;
    metadata?: Prisma.InputJsonValue;
  },
) {
  await tx.proposalEvent.create({
    data: {
      proposal_id: input.proposalId,
      actor_user_id: input.actorUserId ?? null,
      actor_type: input.actorType,
      event_key: input.eventKey,
      message: input.message,
      metadata: input.metadata ?? Prisma.JsonNull,
    },
  });
}

async function notifyManager(
  tx: ProposalDbClient,
  input: {
    recipientUserId?: string | null;
    actorUserId?: string | null;
    proposalId: string;
    typeKey: string;
    title: string;
    message: string;
  },
) {
  if (!input.recipientUserId) {
    return;
  }

  await tx.notification.create({
    data: {
      recipient_user_id: input.recipientUserId,
      actor_user_id: input.actorUserId ?? null,
      entity_type: "proposal",
      entity_id: input.proposalId,
      type_key: input.typeKey,
      title: input.title,
      message: input.message,
    },
  });
}

async function updateDealStage(tx: typeof prisma, dealId: string, statusCode: string) {
  const pipelineStatusId = await getPipelineStatusId(statusCode);

  if (!pipelineStatusId) {
    return;
  }

  await tx.deal.update({
    where: {
      deal_id: dealId,
    },
    data: {
      pipeline_status_id: pipelineStatusId,
    },
  });
}

export async function getProposalList(session: SessionLike) {
  const proposals = await prisma.proposal.findMany({
    where: buildProposalWhere(session),
    orderBy: [{ updated_at: "desc" }],
    include: {
      deal: {
        include: {
          pipeline_status: {
            select: {
              status_code: true,
              name_ru: true,
              color_token: true,
            },
          },
        },
      },
      client: {
        select: {
          client_id: true,
          name: true,
          email: true,
        },
      },
      agreement: {
        select: {
          status: true,
        },
      },
      deposit: true,
      project: {
        select: {
          project_id: true,
          project_code: true,
          title: true,
        },
      },
      _count: {
        select: {
          proposal_items: true,
        },
      },
    },
  });

  return proposals.map(serializeProposalListItem);
}

export async function getSurveyReadyDeals(session: SessionLike) {
  const where = isOwner(session)
    ? {
        pipeline_status: {
          status_code: "SURVEY_COMPLETED",
        },
      }
    : {
        assigned_manager_id: session.user.user_id,
        pipeline_status: {
          status_code: "SURVEY_COMPLETED",
        },
      };

  const deals = await prisma.deal.findMany({
    where,
    orderBy: {
      updated_at: "desc",
    },
    include: {
      client: {
        select: {
          client_id: true,
          name: true,
        },
      },
      consultations: {
        where: {
          survey: {
            status: "completed",
          },
        },
        orderBy: {
          scheduled_start_at: "desc",
        },
        select: {
          consultation_id: true,
          title: true,
          survey: {
            select: {
              survey_id: true,
              status: true,
            },
          },
        },
      },
      _count: {
        select: {
          proposals: true,
        },
      },
    },
  });

  return deals.map((deal) => ({
    deal_id: deal.deal_id,
    deal_code: deal.deal_code,
    title: deal.title,
    client: deal.client,
    proposals_count: deal._count.proposals,
    latest_completed_survey: deal.consultations[0]?.survey
      ? {
          survey_id: deal.consultations[0].survey.survey_id,
          consultation_id: deal.consultations[0].consultation_id,
          title: deal.consultations[0].title,
        }
      : null,
  }));
}

export async function getProposalById(session: SessionLike, proposalId: string) {
  const proposal = await prisma.proposal.findFirst({
    where: buildProposalWhere(session, proposalId),
    include: proposalInclude,
  });

  return proposal ? { ...serializeProposalDetail(proposal), phone_delivery: await proposalPhoneDelivery(proposal.proposal_id) } : null;
}

/**
 * Dec 24 (Jan's КП went out as «email + WhatsApp» and the WhatsApp came back undelivered): the КП window shows
 * what Twilio really reported for the КП's WhatsApp and SMS messages, newest first, with the SMS fallback.
 */
export async function proposalPhoneDelivery(proposalId: string) {
  let rows: Array<{ message_sid: string; status: string; error_code: string | null; to_number: string; sent_at: Date; raw_payload: unknown }> = [];
  try {
    rows = await prisma.twilioMessage.findMany({
      where: { direction: "out", raw_payload: { path: ["proposal_id"], equals: proposalId } },
      orderBy: { sent_at: "desc" },
      take: 6,
      select: { message_sid: true, status: true, error_code: true, to_number: true, sent_at: true, raw_payload: true },
    });
  } catch {
    rows = [];
  }
  return rows.map((row) => {
    const payload = row.raw_payload && typeof row.raw_payload === "object" && !Array.isArray(row.raw_payload)
      ? (row.raw_payload as Record<string, unknown>)
      : {};
    return {
      channel: payload.channel === "whatsapp" ? ("whatsapp" as const) : ("sms" as const),
      status: row.status,
      error_code: row.error_code,
      detail: row.error_code ? twilioErrorDetail(row.status, row.error_code) : null,
      to: row.to_number,
      at: row.sent_at.toISOString(),
      fallback_of: typeof payload.fallback_of === "string" ? payload.fallback_of : null,
      sms_fallback: typeof payload.sms_fallback === "string" ? payload.sms_fallback : null,
      sid: row.message_sid,
    };
  });
}

export async function createProposalFromSurvey(
  session: SessionLike,
  input: {
    deal_id: string;
    survey_id?: string | null;
    title?: string | null;
  },
) {
  const deal = await prisma.deal.findFirst({
    where: isOwner(session)
      ? {
          deal_id: input.deal_id,
        }
      : {
          deal_id: input.deal_id,
          assigned_manager_id: session.user.user_id,
        },
    include: {
      client: true,
    },
  });

  const dealClientId = deal?.client_id ?? null;

  if (!deal || !dealClientId || !deal.client) {
    return null;
  }

  const survey = input.survey_id
    ? await prisma.survey.findFirst({
        where: {
          survey_id: input.survey_id,
          consultation: {
            deal_id: deal.deal_id,
          },
        },
        include: {
          measurements: {
            orderBy: {
              sort_order: "asc",
            },
          },
          recommendations: {
            orderBy: [{ is_primary: "desc" }, { sort_order: "asc" }],
            include: {
              measurement: true,
              service_type: true,
              film: true,
            },
          },
        },
      })
    : await prisma.survey.findFirst({
        where: {
          status: "completed",
          consultation: {
            deal_id: deal.deal_id,
          },
        },
        orderBy: {
          completed_at: "desc",
        },
        include: {
          measurements: {
            orderBy: {
              sort_order: "asc",
            },
          },
          recommendations: {
            orderBy: [{ is_primary: "desc" }, { sort_order: "asc" }],
            include: {
              measurement: true,
              service_type: true,
              film: true,
            },
          },
        },
      });

  if (!survey) {
    return null;
  }

  const proposalAddons = await prisma.serviceAddon.findMany({
    where: {
      is_active: true,
      service_type_id: {
        in: survey.recommendations.map((recommendation) => recommendation.service_type_id),
      },
    },
    orderBy: [{ service_type: { sort_order: "asc" } }, { sort_order: "asc" }],
  });

  const optionalServiceTypes = await prisma.serviceType.findMany({
    where: {
      service_code: {
        in: ["WASHING", "REMOVAL", "SILICONE", "ELECTRICAL_WORK"],
      },
    },
  });

  const addonServiceMap = Object.fromEntries(
    optionalServiceTypes.map((item) => [item.service_code, item]),
  ) as Record<string, (typeof optionalServiceTypes)[number] | undefined>;

  const addonsByServiceTypeId = proposalAddons.reduce<Record<string, typeof proposalAddons>>((acc, addon) => {
    if (!acc[addon.service_type_id]) {
      acc[addon.service_type_id] = [];
    }

    acc[addon.service_type_id].push(addon);
    return acc;
  }, {});

  const proposal = await prisma.$transaction(async (tx) => {
    const created = await tx.proposal.create({
      data: {
        deal_id: deal.deal_id,
        client_id: dealClientId,
        survey_id: survey.survey_id,
        created_by: session.user.user_id,
        title: input.title?.trim() || `${deal.title} Proposal`,
        status: PROPOSAL_STATUSES.DRAFT,
        access_token: makeProposalAccessToken(),
        currency: deal.currency,
        client_message: "Review the proposed services below, keep the items you want, remove what you do not need, and sign the agreement when ready.",
      },
    });

    let sortOrder = 1;

    for (const recommendation of survey.recommendations) {
      const measurement = recommendation.measurement;
      const sqft = toNumber(measurement?.sqft);
      const measurementQuantity = toNumber(measurement?.quantity) || 1;
      const billableSqft = sqft * measurementQuantity;
      const serviceTitle = buildProposalItemTitle(
        measurement?.room_name,
        recommendation.service_type.name_ru,
        recommendation.service_type.name_en,
      );

      await tx.proposalItem.create({
        data: {
          proposal_id: created.proposal_id,
          measurement_id: measurement?.measurement_id ?? null,
          service_type_id: recommendation.service_type_id,
          film_id: recommendation.film_id,
          item_kind: "service",
          room_name: measurement?.room_name ?? null,
          zone_name: measurement?.zone_name ?? null,
          window_id: measurement?.window_id ?? null,
          title_ru: serviceTitle.title_ru,
          title_en: serviceTitle.title_en,
          description_ru: recommendation.film
            ? `${recommendation.film.brand_name_ru} ${recommendation.film.model_name_ru}`
            : recommendation.recommendation_notes,
          description_en: recommendation.film
            ? `${recommendation.film.brand_name_en} ${recommendation.film.model_name_en}`
            : recommendation.recommendation_notes,
          measurement_snapshot: measurement
            ? {
                room_name: measurement.room_name,
                office_name: measurement.office_name,
                zone_name: measurement.zone_name,
                floor: measurement.floor,
                window_id: measurement.window_id,
                width: toNumber(measurement.width),
                height: toNumber(measurement.height),
                sqft,
                quantity: measurementQuantity,
                total_sqft: billableSqft,
                glass_type: measurement.glass_type,
                orientation: measurement.orientation,
                access_type: measurement.access_type,
              }
            : undefined,
          dynamic_fields: {
            sqft: billableSqft,
            windows_qty: measurementQuantity,
            ...(recommendation.film?.thickness ? { thickness: recommendation.film.thickness } : {}),
          },
          addons_snapshot: [],
          quantity: billableSqft || 1,
          unit_label: recommendation.service_type.unit_type,
          line_price: estimateLinePrice(
            recommendation.service_type.service_code,
            billableSqft || 1,
            recommendation.film?.thickness,
          ),
          is_optional: false,
          client_selected: true,
          sort_order: sortOrder++,
        },
      });

      if (
        measurement &&
        recommendation.is_primary &&
        ["SMART_FILM", "SOLAR_FILM", "SAFETY_FILM"].includes(recommendation.service_type.service_code)
      ) {
        const optionalAddons = (addonsByServiceTypeId[recommendation.service_type_id] ?? []).filter(
          (addon) => addon.addon_code !== "OTHER",
        );

        for (const addon of optionalAddons) {
          const addonServiceType =
            addonServiceMap[addon.addon_code === "EXTRA_ELECTRICAL" ? "ELECTRICAL_WORK" : addon.addon_code] ??
            recommendation.service_type;
          const addonQuantity = addon.unit_type === "sqft" ? billableSqft || 0 : 1;
          const addonLinePrice =
            addon.addon_code === "OTHER"
              ? 0
              : addon.unit_type === "fixed"
                ? toNumber(addon.default_price)
                : addonQuantity * toNumber(addon.default_price);

          if (addon.unit_type === "sqft" && addonQuantity <= 0) {
            continue;
          }

          await tx.proposalItem.create({
            data: {
              proposal_id: created.proposal_id,
              measurement_id: measurement.measurement_id,
              service_type_id: addonServiceType.service_type_id,
              item_kind: "addon",
              room_name: measurement.room_name,
              zone_name: measurement.zone_name,
              window_id: measurement.window_id,
              title_ru: `${measurement.room_name} · ${addon.name_ru}`,
              title_en: `${measurement.room_name} · ${addon.name_en}`,
              description_ru: `Опционально для ${recommendation.service_type.name_ru}.`,
              description_en: `Optional add-on for ${recommendation.service_type.name_en}.`,
              measurement_snapshot: {
                room_name: measurement.room_name,
                zone_name: measurement.zone_name,
                window_id: measurement.window_id,
                sqft,
                quantity: measurementQuantity,
                total_sqft: billableSqft,
              },
              dynamic_fields:
                addon.unit_type === "sqft"
                  ? { sqft: billableSqft, windows_qty: measurementQuantity }
                  : Prisma.DbNull,
              addons_snapshot: [
                {
                  id: `proposal-addon-${addon.addon_code.toLowerCase()}`,
                  service_addon_id: addon.service_addon_id,
                  addon_code: addon.addon_code,
                  name_ru: addon.name_ru,
                  name_en: addon.name_en,
                  unit_type: addon.unit_type,
                  quantity: addonQuantity,
                  unit_price_override: toNumber(addon.default_price),
                  manual_label: null,
                },
              ],
              quantity: addonQuantity || 1,
              unit_label: addon.unit_type,
              line_price: addonLinePrice,
              is_optional: true,
              client_selected: false,
              sort_order: sortOrder++,
            },
          });
        }
      }
    }

    await recalculateProposalTotals(tx, created.proposal_id);
    await createProposalEvent(tx, {
      proposalId: created.proposal_id,
      actorUserId: session.user.user_id,
      actorType: "manager",
      eventKey: "proposal.created",
      message: "Proposal создан на основе survey и готов к редактированию.",
      metadata: {
        survey_id: survey.survey_id,
        deal_id: deal.deal_id,
      },
    });

    return created.proposal_id;
  });

  await logSalesActivity({
    actorUserId: session.user.user_id,
    entityType: "proposal",
    entityId: proposal,
    actionKey: "proposal.created",
    message: `Proposal создан для сделки ${deal.title}.`,
    metadata: {
      deal_id: deal.deal_id,
      survey_id: survey.survey_id,
    },
  });

  return getProposalById(session, proposal);
}

export async function createProposalFromCalculator(
  session: SessionLike,
  input: {
    deal_id: string;
    title?: string | null;
    calculator_cards: unknown;
  },
) {
  const deal = await prisma.deal.findFirst({
    where: isOwner(session)
      ? {
          deal_id: input.deal_id,
        }
      : {
          deal_id: input.deal_id,
          assigned_manager_id: session.user.user_id,
        },
    include: {
      client: true,
    },
  });

  const dealClientId = deal?.client_id ?? null;

  if (!deal || !dealClientId || !deal.client) {
    return null;
  }

  const cards = normalizeCalculatorCards(input.calculator_cards);

  if (cards.length === 0) {
    return "empty_calculator" as const;
  }

  const bootstrap = await getServiceCalculatorBootstrap();

  const proposalId = await prisma.$transaction(async (tx) => {
    const created = await tx.proposal.create({
      data: {
        deal_id: deal.deal_id,
        client_id: dealClientId,
        survey_id: null,
        created_by: session.user.user_id,
        title: input.title?.trim() || `${deal.title} Proposal`,
        status: PROPOSAL_STATUSES.DRAFT,
        access_token: makeProposalAccessToken(),
        currency: deal.currency,
        client_message: "Review the proposed services below, keep the items you want, remove what you do not need, and sign the agreement when ready.",
      },
    });

    let sortOrder = 1;

    for (const [index, card] of cards.entries()) {
      const serviceType = getServiceTypeById(bootstrap.service_types, card.service_type_id);

      if (!serviceType) {
        continue;
      }

      const film =
        card.film_id
          ? await tx.filmCatalog.findUnique({
              where: {
                film_id: card.film_id,
              },
              select: {
                film_id: true,
                brand_name_ru: true,
                model_name_ru: true,
                brand_name_en: true,
                model_name_en: true,
                thickness: true,
              },
            })
          : null;

      const normalizedAddons = normalizeAddonsSnapshot(card.addons) ?? [];
      const line = calculateLineTotal(card, bootstrap);
      const economics = calculateLineEconomics(card, bootstrap);
      const titles = buildCalculatorItemTitles(card, serviceType, index + 1);
      const descriptions = buildCalculatorItemDescription(card, normalizedAddons, film);
      const quantity =
        Math.max(
          1,
          toNumber(card.dynamic_fields.sqft as string | number | null) ||
            toNumber(card.dynamic_fields.windows_qty as string | number | null) ||
            toNumber(card.dynamic_fields.blocks_qty as string | number | null),
        ) || 1;

      await tx.proposalItem.create({
        data: {
          proposal_id: created.proposal_id,
          measurement_id: null,
          service_type_id: serviceType.service_type_id,
          film_id: card.film_id,
          item_kind: "service",
          room_name:
            typeof card.dynamic_fields.room_name === "string" && card.dynamic_fields.room_name.trim()
              ? card.dynamic_fields.room_name.trim()
              : null,
          zone_name: null,
          window_id: null,
          title_ru: titles.title_ru,
          title_en: titles.title_en,
          description_ru: descriptions.description_ru || serviceType.name_ru,
          description_en: descriptions.description_en || serviceType.name_en,
          measurement_snapshot: Prisma.DbNull,
          dynamic_fields: {
            ...card.dynamic_fields,
            pricing: {
              service_unit_price_override: card.pricing.service_unit_price_override,
              block_unit_price_override: card.pricing.block_unit_price_override,
            },
            calculator_notes: card.notes || null,
            calculation_breakdown: line.breakdown,
            economics_snapshot: economics,
          } as Prisma.InputJsonValue,
          addons_snapshot: normalizedAddons as Prisma.InputJsonValue,
          quantity,
          unit_label: serviceType.unit_type,
          line_price: line.line_total,
          is_optional: false,
          client_selected: true,
          sort_order: sortOrder++,
        },
      });
    }

    await recalculateProposalTotals(tx, created.proposal_id);
    await createProposalEvent(tx, {
      proposalId: created.proposal_id,
      actorUserId: session.user.user_id,
      actorType: "manager",
      eventKey: "proposal.created",
      message: "Proposal создан из calculator и привязан к сделке.",
      metadata: {
        deal_id: deal.deal_id,
        source: "calculator",
      },
    });

    return created.proposal_id;
  });

  await logSalesActivity({
    actorUserId: session.user.user_id,
    entityType: "proposal",
    entityId: proposalId,
    actionKey: "proposal.created",
    message: `Proposal создан из calculator для сделки ${deal.title}.`,
    metadata: {
      deal_id: deal.deal_id,
      source: "calculator",
    },
  });

  return getProposalById(session, proposalId);
}

export async function updateProposal(
  session: SessionLike,
  proposalId: string,
  input: {
    title?: string;
    client_message?: string | null;
    notes?: string | null;
    expires_at?: string | null;
  },
) {
  const proposal = await prisma.proposal.findFirst({
    where: buildProposalWhere(session, proposalId),
    select: {
      proposal_id: true,
      status: true,
    },
  });

  if (!proposal) {
    return null;
  }

  if (isProposalApproved(proposal.status)) {
    return "locked" as const;
  }

  await prisma.proposal.update({
    where: {
      proposal_id: proposalId,
    },
    data: {
      title: input.title?.trim() || undefined,
      client_message: input.client_message !== undefined ? input.client_message?.trim() || null : undefined,
      notes: input.notes !== undefined ? input.notes?.trim() || null : undefined,
      expires_at: input.expires_at !== undefined ? (input.expires_at ? new Date(input.expires_at) : null) : undefined,
    },
  });

  return getProposalById(session, proposalId);
}

export async function addProposalItem(
  session: SessionLike,
  proposalId: string,
  input: {
    measurement_id?: string | null;
    service_type_id: string;
    film_id?: string | null;
    room_name?: string | null;
    zone_name?: string | null;
    window_id?: string | null;
    title_ru: string;
    title_en: string;
    description_ru?: string | null;
    description_en?: string | null;
    dynamic_fields?: Record<string, string | number | boolean | null> | null;
    addons_snapshot?: unknown[] | null;
    quantity?: number;
    unit_label?: string | null;
    line_price: number;
    is_optional?: boolean;
    client_selected?: boolean;
  },
) {
  const proposal = await prisma.proposal.findFirst({
    where: buildProposalWhere(session, proposalId),
    include: {
      proposal_items: {
        orderBy: {
          sort_order: "desc",
        },
        take: 1,
      },
    },
  });

  if (!proposal) {
    return null;
  }

  if (isProposalApproved(proposal.status)) {
    return "locked" as const;
  }

  await prisma.$transaction(async (tx) => {
    await tx.proposalItem.create({
      data: {
        proposal_id: proposalId,
        measurement_id: input.measurement_id ?? null,
        service_type_id: input.service_type_id,
        film_id: input.film_id ?? null,
        room_name: input.room_name?.trim() || null,
        zone_name: input.zone_name?.trim() || null,
        window_id: input.window_id?.trim() || null,
        title_ru: input.title_ru.trim(),
        title_en: input.title_en.trim(),
        description_ru: input.description_ru?.trim() || null,
        description_en: input.description_en?.trim() || null,
        dynamic_fields: jsonOrDbNull(normalizeDynamicFields(input.dynamic_fields)),
        addons_snapshot: jsonOrDbNull(normalizeAddonsSnapshot(input.addons_snapshot) as Prisma.InputJsonValue | null),
        quantity: input.quantity ?? 1,
        unit_label: input.unit_label?.trim() || null,
        line_price: input.line_price,
        is_optional: input.is_optional ?? false,
        client_selected:
          input.client_selected ?? (input.is_optional ? false : true),
        sort_order: (proposal.proposal_items[0]?.sort_order ?? 0) + 1,
      },
    });

    await recalculateProposalTotals(tx, proposalId);
    await createProposalEvent(tx, {
      proposalId,
      actorUserId: session.user.user_id,
      actorType: "manager",
      eventKey: "proposal.item_added",
      message: "Менеджер добавил новую строку в proposal.",
    });
  });

  await logSalesActivity({
    actorUserId: session.user.user_id,
    entityType: "proposal",
    entityId: proposalId,
    actionKey: "proposal.item_added",
    message: "В proposal добавлена новая строка.",
  });

  return getProposalById(session, proposalId);
}

export async function updateProposalItem(
  session: SessionLike,
  itemId: string,
  input: {
    service_type_id?: string;
    film_id?: string | null;
    room_name?: string | null;
    zone_name?: string | null;
    window_id?: string | null;
    title_ru?: string;
    title_en?: string;
    description_ru?: string | null;
    description_en?: string | null;
    dynamic_fields?: Record<string, string | number | boolean | null> | null;
    addons_snapshot?: unknown[] | null;
    quantity?: number;
    unit_label?: string | null;
    line_price?: number;
    is_optional?: boolean;
    client_selected?: boolean;
  },
) {
  const item = await prisma.proposalItem.findFirst({
    where: {
      proposal_item_id: itemId,
      proposal: buildProposalWhere(session),
    },
    select: {
      proposal_id: true,
      proposal: {
        select: {
          status: true,
        },
      },
    },
  });

  if (!item) {
    return null;
  }

  if (isProposalApproved(item.proposal.status)) {
    return "locked" as const;
  }

  await prisma.$transaction(async (tx) => {
    await tx.proposalItem.update({
      where: {
        proposal_item_id: itemId,
      },
      data: {
        service_type_id: input.service_type_id ?? undefined,
        film_id: input.film_id !== undefined ? input.film_id : undefined,
        room_name: input.room_name !== undefined ? input.room_name?.trim() || null : undefined,
        zone_name: input.zone_name !== undefined ? input.zone_name?.trim() || null : undefined,
        window_id: input.window_id !== undefined ? input.window_id?.trim() || null : undefined,
        title_ru: input.title_ru?.trim(),
        title_en: input.title_en?.trim(),
        description_ru: input.description_ru !== undefined ? input.description_ru?.trim() || null : undefined,
        description_en: input.description_en !== undefined ? input.description_en?.trim() || null : undefined,
        dynamic_fields:
          input.dynamic_fields !== undefined
            ? jsonOrUndefined(normalizeDynamicFields(input.dynamic_fields))
            : undefined,
        addons_snapshot:
          input.addons_snapshot !== undefined
            ? jsonOrUndefined(normalizeAddonsSnapshot(input.addons_snapshot) as Prisma.InputJsonValue | null)
            : undefined,
        quantity: input.quantity ?? undefined,
        unit_label: input.unit_label !== undefined ? input.unit_label?.trim() || null : undefined,
        line_price: input.line_price ?? undefined,
        is_optional: input.is_optional ?? undefined,
        client_selected:
          input.client_selected !== undefined
            ? input.client_selected
            : input.is_optional !== undefined
              ? !input.is_optional
              : undefined,
      },
    });

    await recalculateProposalTotals(tx, item.proposal_id);
  });

  return getProposalById(session, item.proposal_id);
}

/** Delivery channels used by sendProposal; tests pass stand-ins (no Gmail/Twilio calls). */
const defaultProposalDelivery = { sendPrimaryGmail, sendWhatsApp, sendSms, getTwilioConfig, holdForClientHours, whatsappSessionOpen };

async function marginGuardBlocksProposal(orderId?: string | null) {
  if (!orderId) return false;
  const workspace = await readWorkspace().catch(() => null);
  if (!workspace) return false;
  const settings = workspace.payload.settings as { automations?: { marginFlag?: boolean } } | undefined;
  if (settings?.automations?.marginFlag !== true) return false;
  const users = Array.isArray(workspace.payload.users) ? workspace.payload.users as Array<{ id?: string; role?: string }> : [];
  const owner = users.find((user) => user.role === "owner" && user.id);
  if (!owner?.id) return true;
  try {
    const result = runCrmEngine<{ blocked?: boolean; error?: string }>(
      workspace.payload,
      { legacyUserIds: [owner.id], role: "owner" },
      { model: "margin", projectId: orderId },
    );
    return result.blocked === true || Boolean(result.error);
  } catch {
    return true;
  }
}

export async function sendProposal(
  session: SessionLike,
  proposalId: string,
  delivery: Pick<typeof defaultProposalDelivery, "sendPrimaryGmail" | "sendWhatsApp" | "sendSms"> & {
    getTwilioConfig: () => { ready: boolean; whatsappReady: boolean };
    /** Owner, 2026-12-17: outside client hours the КП link waits for 8:00. Tests may leave it out. */
    holdForClientHours?: (draft: ClientMessageDraft) => Promise<{ send_at: string } | null>;
    /** Twilio 63016: whether the client wrote to us in WhatsApp within 24 hours. Tests may leave it out (open). */
    whatsappSessionOpen?: (phone: string) => Promise<boolean>;
  } = defaultProposalDelivery,
) {
  const proposal = await prisma.proposal.findFirst({
    where: buildProposalWhere(session, proposalId),
    include: {
      proposal_items: { orderBy: { sort_order: "asc" } },
      deposit: { select: { amount: true } },
      sent_pdf: { select: { proposal_id: true } },
      deal: {
        select: {
          deal_id: true,
          title: true,
          lead_id: true,
          assigned_manager_id: true,
          legacy_order_id: true,
        },
      },
      client: {
        select: {
          client_id: true,
          name: true,
          first_name: true,
          last_name: true,
          email: true,
          phone: true,
          service_address: true,
        },
      },
    },
  });

  if (!proposal) {
    return null;
  }

  // UI stage 1 review r4: an approved KP stays 409 «locked»; a KP the client signed gets its link
  // again but is never taken back to «sent» (that made /pay answer 409 proposal_not_approved).
  const sendMode = proposalSendMode(proposal.status);
  if (sendMode === "locked") {
    return "locked" as const;
  }

  // Owner, 2026-11-26 (#627): the proposal goes out from the server on every
  // channel the client has — email through Gmail, the link by WhatsApp or SMS
  // through Twilio. No sms:/wa.me links that depend on the manager's device.
  const recipient = proposal.client.email?.trim().toLowerCase() || "";
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient);
  const phone = normalizePhoneE164(proposal.client.phone) ?? "";
  if (!emailOk && !phone) {
    return "missing_contact" as const;
  }

  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } });
  const settings = workspace?.payload && typeof workspace.payload === "object"
    ? (workspace.payload as { settings?: unknown }).settings
    : undefined;
  const missing = missingRequiredFields(requiredFieldRules(settings).proposalSend, {
    firstName: proposal.client.first_name || proposal.client.name,
    lastName: proposal.client.last_name || "",
    phone: proposal.client.phone || "",
    email: proposal.client.email || "",
    address: proposal.client.service_address || "",
  });
  if (missing.length) return "missing_required_fields" as const;

  // Item 11 stays off until the owner turns the margin flag on.
  if (await marginGuardBlocksProposal(proposal.deal?.legacy_order_id)) {
    return "margin_blocked" as const;
  }

  const sentAt = proposal.sent_at ?? new Date();
  const snapshot = { ...proposal, sent_at: sentAt, valid_until: proposal.sent_at ? proposal.valid_until : proposalValidUntil(sentAt) };
  const pdf = proposal.sent_pdf ? null : await (await import("./sent-pdf")).renderSentProposalPdf(snapshot, publicProposalOffer(snapshot));
  const publicUrl = `${getEnv().appUrl.replace(/\/$/, "")}/proposal/${proposal.access_token}`;
  const message = buildProposalEmail({
    clientName: proposalRecipientName(proposal),
    proposalCode: proposal.proposal_code,
    proposalTitle: proposal.title,
    publicUrl,
    holidayLine: holidayGreetingLine(await getActiveHolidayDecor()),
    paymentMethods: await protectedPaymentInstructions()
      .then((pay) => ({ zelle: Boolean(pay.zelle_recipient), bank: Boolean(pay.bank_transfer_instructions) }))
      .catch(() => null),
  });
  const sms = buildProposalSms({
    clientName: proposalRecipientName(proposal),
    proposalCode: proposal.proposal_code,
    proposalTitle: proposal.title,
    publicUrl,
  });
  const channels: ProposalSendChannel[] = [];
  let delivered: { id?: string | null } = {};
  const meta = { proposalId: proposal.proposal_id };
  // The CRM project, so a КП for a project with weekend work agreed may also go on Saturday or Sunday.
  const legacyOrderId = proposal.deal?.legacy_order_id ?? null;
  if (emailOk) {
    try {
      const held = delivery.holdForClientHours
        ? await delivery.holdForClientHours({ channel: "email", to: recipient, subject: message.subject, body: message.body, kind: "proposal", legacyOrderId, actorUserId: session.user.user_id, meta })
        : null;
      if (held) {
        channels.push({ channel: "email", to: recipient, ok: true, id: null, scheduledAt: held.send_at });
      } else {
        delivered = await delivery.sendPrimaryGmail({ to: recipient, subject: message.subject, body: message.body });
        channels.push({ channel: "email", to: recipient, ok: true, id: delivered.id ?? null });
      }
    } catch (error) {
      channels.push({ channel: "email", to: recipient, ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (phone) {
    const twilio = delivery.getTwilioConfig();
    // WhatsApp first, inside the client's 24-hour WhatsApp window. Outside it Twilio accepts free text and
    // reports it undelivered minutes later (63016, Jan's КП on Dec 24), so the link goes by SMS instead.
    const windowOpen = twilio.whatsappReady
      ? (delivery.whatsappSessionOpen ? await delivery.whatsappSessionOpen(phone).catch(() => false) : true)
      : false;
    const attempts: Array<"whatsapp" | "sms"> = [...(windowOpen ? ["whatsapp" as const] : []), ...(twilio.ready ? ["sms" as const] : [])];
    if (twilio.whatsappReady && !windowOpen && !twilio.ready) {
      channels.push({ channel: "whatsapp", to: phone, ok: false, error: WHATSAPP_WINDOW_CLOSED });
    }
    let phoneHeld = false;
    if (attempts.length && delivery.holdForClientHours) {
      const first = attempts[0];
      try {
        const held = await delivery.holdForClientHours({
          channel: first,
          fallbackChannel: first === "whatsapp" && attempts.includes("sms") ? "sms" : null,
          to: phone, body: sms, kind: "proposal", legacyOrderId, actorUserId: session.user.user_id, meta,
        });
        if (held) {
          channels.push({ channel: first, to: phone, ok: true, id: null, scheduledAt: held.send_at });
          phoneHeld = true;
        }
      } catch (error) {
        channels.push({ channel: first, to: phone, ok: false, error: error instanceof Error ? error.message : String(error) });
        phoneHeld = true;
      }
    }
    for (const phoneChannel of phoneHeld ? [] : attempts) {
      try {
        // The WhatsApp message carries its SMS fallback: Twilio's «undelivered» callback sends the same text by SMS.
        const sent = phoneChannel === "whatsapp"
          ? await delivery.sendWhatsApp({
            to: phone, body: sms, clientId: proposal.client.client_id, actorUserId: session.user.user_id,
            rawPayload: { proposal_id: proposal.proposal_id, ...(attempts.includes("sms") ? { sms_fallback: true } : {}) },
          })
          : await delivery.sendSms({ to: phone, body: sms, clientId: proposal.client.client_id, actorUserId: session.user.user_id, rawPayload: { proposal_id: proposal.proposal_id } });
        channels.push({ channel: phoneChannel, to: phone, ok: true, id: sent.sid ?? null });
        break;
      } catch (error) {
        channels.push({ channel: phoneChannel, to: phone, ok: false, error: error instanceof Error ? error.message : String(error) });
      }
    }
  }
  if (!channels.some((item) => item.ok)) {
    const reasons = channels.map((item) => `${item.channel}: ${item.error}`).join("; ");
    throw new Error(reasons ? `Не удалось отправить КП — ${reasons}` : "Не удалось отправить КП: ни email, ни Twilio не настроены.");
  }
  const sendReport = describeProposalSendChannels(channels);

  const linkResent = await prisma.$transaction(async (tx) => {
    if (pdf) {
      const scheduled = channels.find(c => c.ok && c.scheduledAt)?.scheduledAt;
      await tx.proposalPdf.createMany({ data: [{
        proposal_id: proposalId, content: Uint8Array.from(pdf),
        queued_for: scheduled && !channels.some(c => c.ok && !c.scheduledAt) ? new Date(scheduled) : null,
      }], skipDuplicates: true });
    }
    // Conditional: a KP signed (or approved) before or during this send keeps its status,
    // signature history and pipeline stage; only the link went out again.
    const changed = sendMode === "send"
      ? await tx.proposal.updateMany({
        where: {
          proposal_id: proposalId,
          status: { notIn: PROPOSAL_SEND_PROTECTED_STATUSES },
        },
        data: {
          status: PROPOSAL_STATUSES.SENT,
          sent_at: sentAt,
          // Owner's rule «КП действует 5 дней»: counted from the first send; a resend keeps the date.
          ...(proposal.sent_at ? {} : { valid_until: snapshot.valid_until }),
        },
      })
      : { count: 0 };

    if (changed.count !== 1) {
      await createProposalEvent(tx, {
        proposalId,
        actorUserId: session.user.user_id,
        actorType: "manager",
        eventKey: "proposal.link_resent",
        message: `Ссылка на принятое КП отправлена клиенту повторно: ${sendReport.summary}. Статус и подпись не изменены.`,
        metadata: {
          recipient,
          phone,
          channels,
          public_url: publicUrl,
          gmail_message_id: delivered.id ?? null,
        },
      });
      return true;
    }

    await onProposalSent(tx, {
      actorUserId: session.user.user_id,
      proposalId,
      leadId: proposal.deal.lead_id ?? null,
      dealId: proposal.deal_id,
      managerUserId: proposal.deal.assigned_manager_id ?? null,
    });
    await createProposalEvent(tx, {
      proposalId,
      actorUserId: session.user.user_id,
      actorType: "manager",
      eventKey: "proposal.sent",
      message: `КП отправлено клиенту: ${sendReport.summary}.`,
      metadata: {
        recipient,
        phone,
        channels,
        public_url: publicUrl,
        gmail_message_id: delivered.id ?? null,
      },
    });
    return false;
  });

  await logSalesActivity({
    actorUserId: session.user.user_id,
    entityType: "proposal",
    entityId: proposalId,
    actionKey: linkResent ? "proposal.link_resent" : "proposal.sent",
    message: `${linkResent ? "Ссылка на подписанное КП отправлена повторно" : "КП отправлено клиенту"} по сделке ${proposal.deal.title} (${sendReport.summary}).`,
    metadata: {
      deal_id: proposal.deal_id,
      recipient,
      phone,
      channels,
      public_url: publicUrl,
      gmail_message_id: delivered.id ?? null,
    },
  });

  // Review r4: the screen names the channels that really delivered (see describeProposalSendChannels).
  const detail = await getProposalById(session, proposalId);
  return detail
    ? { ...detail, delivery: { delivered: sendReport.delivered, failed: sendReport.failed, summary: sendReport.summary, link_resent: linkResent } }
    : detail;
}

function serializeDepositRecord(deposit: {
  deposit_id: string;
  proposal_id: string;
  amount: { toString(): string };
  status: string;
  paid_at: Date | null;
  created_at: Date;
  updated_at: Date;
}) {
  return {
    deposit_id: deposit.deposit_id,
    proposal_id: deposit.proposal_id,
    amount: toNumber(deposit.amount),
    status: deposit.status,
    paid_at: deposit.paid_at,
    created_at: deposit.created_at,
    updated_at: deposit.updated_at,
  };
}

export async function approveProposal(session: SessionLike, proposalId: string) {
  const proposal = await prisma.proposal.findFirst({
    where: buildProposalWhere(session, proposalId),
    select: {
      proposal_id: true,
      deal_id: true,
      title: true,
      status: true,
      selected_total_amount: true,
      promo_offer: true,
      property_type: true,
      promo_accepted_at: true,
      sent_at: true,
      client_viewed_at: true,
      deal: {
        select: {
          lead_id: true,
          assigned_manager_id: true,
        },
      },
      project: {
        select: {
          project_id: true,
        },
      },
    },
  });

  if (!proposal) {
    return null;
  }

  // P0, 2026-12-06: a KP the client already signed online (AGREEMENT_SIGNED) is
  // approved as it is — the manager's «КП принято» must not overwrite the signature.
  if (proposal.project?.project_id || isProposalPublicLocked(proposal.status)) {
    return getProposalById(session, proposalId);
  }

  // Owner, 2026-12-18: the client already chose another option of this project.
  if (isProposalSuperseded(proposal.status)) {
    return "variant_superseded" as const;
  }

  if (toNumber(proposal.selected_total_amount) <= 0) {
    return "missing_selection" as const;
  }

  const outcome = await prisma.$transaction(async (tx) => {
    const variants = await lockVariantGroup(tx, proposalId);
    if (variants.otherChosen) return "variant_superseded" as const;
    // Conditional update: if the client signs online at the same moment, the
    // signature (AGREEMENT_SIGNED) stays and this approval changes nothing.
    // P0 review #6: the client's selection is re-checked in the same statement — a
    // selection emptied after the check above leaves the KP unapproved.
    const changed = await tx.proposal.updateMany({
      where: {
        proposal_id: proposalId,
        status: {
          notIn: [PROPOSAL_STATUSES.AGREEMENT_SIGNED, PROPOSAL_STATUSES.APPROVED, PROPOSAL_STATUSES.EXPIRED, PROPOSAL_STATUSES.SUPERSEDED],
        },
        selected_total_amount: { gt: 0 },
      },
      data: {
        status: PROPOSAL_STATUSES.APPROVED,
      },
    });
    const now = await tx.proposal.findUnique({
      where: { proposal_id: proposalId },
      select: { status: true, selected_total_amount: true },
    });
    if (changed.count !== 1) {
      return now && !isProposalPublicLocked(now.status) && toNumber(now.selected_total_amount) <= 0
        ? ("missing_selection" as const)
        : ("unchanged" as const);
    }

    // Owner, 2026-12-24: «КП принято» inside the promo keeps the promo price; after it, the base price.
    if (offerHasDiscount(proposalPromoOffer(proposal))) {
      if (!proposal.promo_accepted_at && promoActive(proposalPromoOffer(proposal), proposal)) {
        await tx.proposal.updateMany({ where: { proposal_id: proposalId, promo_accepted_at: null }, data: { promo_accepted_at: new Date() } });
      }
      const totals = await recalculateProposalTotals(tx, proposalId);
      // Codex review of PR 953: approved after the promo ended, the total goes back to the base price, and an
      // unpaid percentage deposit follows it here, as on the client's signature (a locked КP is not synced later).
      await syncUnpaidDepositToTotal(tx, { proposal_id: proposalId, property_type: proposal.property_type }, Number(totals.selected_total_amount));
    }
    await supersedeOtherVariants(tx, variants.group, proposalId);
    await onProposalApproved(tx, {
      actorUserId: session.user.user_id,
      proposalId,
      leadId: proposal.deal?.lead_id ?? null,
      dealId: proposal.deal_id,
      managerUserId: proposal.deal?.assigned_manager_id ?? null,
    });
    await createProposalEvent(tx, {
      proposalId,
      actorUserId: session.user.user_id,
      actorType: "manager",
      eventKey: "proposal.approved",
      message: "Менеджер зафиксировал выбранные клиентом позиции и перевел proposal в deposit-ready состояние.",
      metadata: {
        selected_total_amount: toNumber(now?.selected_total_amount ?? proposal.selected_total_amount),
      },
    });
    return "approved" as const;
  });

  if (outcome === "missing_selection") {
    return "missing_selection" as const;
  }
  if (outcome === "variant_superseded") {
    return "variant_superseded" as const;
  }
  if (outcome !== "approved") {
    return getProposalById(session, proposalId);
  }

  await logSalesActivity({
    actorUserId: session.user.user_id,
    entityType: "proposal",
    entityId: proposalId,
    actionKey: "proposal.approved",
    message: `Proposal ${proposal.title} approved и готов к deposit.`,
    metadata: {
      deal_id: proposal.deal_id,
    },
  });

  return getProposalById(session, proposalId);
}

export async function createDepositForProposal(
  session: SessionLike,
  input: {
    proposal_id: string;
    amount?: number | null;
  },
) {
  const proposal = await prisma.proposal.findFirst({
    where: buildProposalWhere(session, input.proposal_id),
    include: {
      deposit: true,
      deal: {
        select: {
          deal_id: true,
        },
      },
    },
  });

  if (!proposal) {
    return null;
  }

  if (!isProposalApproved(proposal.status)) {
    return "proposal_not_approved" as const;
  }

  const requestedAmount = input.amount ?? toNumber(proposal.selected_total_amount);

  if (requestedAmount <= 0) {
    return "invalid_amount" as const;
  }

  if (proposal.deposit) {
    return {
      deposit: serializeDepositRecord(proposal.deposit),
      proposal: await getProposalById(session, proposal.proposal_id),
    };
  }

  const deposit = await prisma.$transaction(async (tx) => {
    const created = await tx.deposit.create({
      data: {
        proposal_id: proposal.proposal_id,
        amount: requestedAmount,
        status: DEPOSIT_STATUSES.PENDING,
      },
    });

    await createProposalEvent(tx, {
      proposalId: proposal.proposal_id,
      actorUserId: session.user.user_id,
      actorType: "manager",
      eventKey: "deposit.created",
      message: "Для approved proposal создан deposit.",
      metadata: {
        deposit_id: created.deposit_id,
        amount: requestedAmount,
      },
    });

    return created;
  });

  await logSalesActivity({
    actorUserId: session.user.user_id,
    entityType: "proposal",
    entityId: proposal.proposal_id,
    actionKey: "deposit.created",
    message: `Создан deposit для proposal ${proposal.title}.`,
    metadata: {
      deal_id: proposal.deal_id,
      deposit_id: deposit.deposit_id,
      amount: requestedAmount,
    },
  });

  return {
    deposit: serializeDepositRecord(deposit),
    proposal: await getProposalById(session, proposal.proposal_id),
  };
}

export async function markDepositPaid(session: SessionLike, depositId: string) {
  const deposit = await prisma.deposit.findFirst({
    where: {
      deposit_id: depositId,
      proposal: buildProposalWhere(session),
    },
    include: {
      proposal: {
        select: {
          proposal_id: true,
          deal_id: true,
          title: true,
          status: true,
          deal: {
            select: {
              lead_id: true,
              assigned_manager_id: true,
            },
          },
        },
      },
    },
  });

  if (!deposit) {
    return null;
  }

  // The client's signature is the approval: a deposit received after an online
  // signature is recorded (Owner's walkthrough, 2026-10-25).
  if (!isProposalPublicLocked(deposit.proposal.status)) {
    return "proposal_not_approved" as const;
  }

  if (deposit.status === DEPOSIT_STATUSES.PAID) {
    return {
      deposit: serializeDepositRecord(deposit),
      proposal: await getProposalById(session, deposit.proposal.proposal_id),
    };
  }

  // P0 review #5: two /pay at the same moment (two devices) — only the request that
  // actually moves this deposit to «paid» stamps paid_at and writes the events; the
  // other gets the saved deposit with its original paid_at.
  const transition = await prisma.$transaction(async (tx) => {
    const changed = await tx.deposit.updateMany({
      where: {
        deposit_id: depositId,
        status: { not: DEPOSIT_STATUSES.PAID },
      },
      data: {
        status: DEPOSIT_STATUSES.PAID,
        paid_at: new Date(),
      },
    });
    const updated = await tx.deposit.findUniqueOrThrow({ where: { deposit_id: depositId } });
    if (changed.count !== 1) return { updated, moved: false };

    await onDepositPaid(tx, {
      actorUserId: session.user.user_id,
      proposalId: deposit.proposal.proposal_id,
      depositId,
      leadId: deposit.proposal.deal?.lead_id ?? null,
      dealId: deposit.proposal.deal_id,
      managerUserId: deposit.proposal.deal?.assigned_manager_id ?? null,
    });
    await createProposalEvent(tx, {
      proposalId: deposit.proposal.proposal_id,
      actorUserId: session.user.user_id,
      actorType: "manager",
      eventKey: "deposit.paid",
      message: "Deposit отмечен как оплаченный. Proposal готов к созданию проекта.",
      metadata: {
        deposit_id: updated.deposit_id,
        amount: toNumber(updated.amount),
      },
    });

    return { updated, moved: true };
  });
  const paid = transition.updated;

  if (!transition.moved) {
    return {
      deposit: serializeDepositRecord(paid),
      proposal: await getProposalById(session, deposit.proposal.proposal_id),
    };
  }

  await logSalesActivity({
    actorUserId: session.user.user_id,
    entityType: "proposal",
    entityId: deposit.proposal.proposal_id,
    actionKey: "deposit.paid",
    message: `Deposit по proposal ${deposit.proposal.title} отмечен как paid.`,
    metadata: {
      deal_id: deposit.proposal.deal_id,
      deposit_id: paid.deposit_id,
      amount: toNumber(paid.amount),
    },
  });

  return {
    deposit: serializeDepositRecord(paid),
    proposal: await getProposalById(session, deposit.proposal.proposal_id),
  };
}

/**
 * The client's proposal page. Reading it never marks the КП viewed by itself:
 * link previews (WhatsApp, iMessage, Telegram) and mail scanners fetch the link
 * seconds after it is sent, and every КП showed «Клиент открыл КП» about 7 s
 * after the send (Owner's full test run, 2026-12-18, PRC-100…104). The page
 * marks the view from the client's browser instead (recordPublicProposalView,
 * POST …/viewed), which bots do not run. `countAsClientView: true` is kept for
 * the client's own actions (ticking options, approving), which are a real visit.
 */
export async function getPublicProposal(accessToken: string, options: { countAsClientView?: boolean } = {}) {
  if (options.countAsClientView === true) {
    await recordPublicProposalView(accessToken);
  }
  let proposal = await prisma.proposal.findUnique({
    where: {
      access_token: accessToken,
    },
    include: proposalInclude,
  });
  if (!proposal) return null;

  // Owner, 2026-12-24: when the promo has ended since the total was last saved, the page, the approval and
  // the deposit go back to the base price. An approved КП keeps what the client approved.
  const offer = proposalPromoOffer(proposal);
  if (offerHasDiscount(offer) && !isProposalPublicLocked(proposal.status) && !isProposalSuperseded(proposal.status)) {
    const stale = await prisma.$transaction(async (tx) => {
      const before = Number(proposal!.selected_total_amount);
      const totals = await recalculateProposalTotals(tx, proposal!.proposal_id);
      if (Number(totals.selected_total_amount) === before) return false;
      await syncUnpaidDepositToTotal(tx, proposal!, Number(totals.selected_total_amount));
      return true;
    });
    if (stale) {
      proposal = await prisma.proposal.findUnique({ where: { access_token: accessToken }, include: proposalInclude });
      if (!proposal) return null;
    }
  }

  return {
    ...serializePublicProposal(proposal),
    variant_label: proposal.variant_label ?? null,
    valid_through: publicValidThrough(proposal),
    offer: publicProposalOffer(proposal),
    options: await publicProposalOptions(proposal),
  };
}

/** The base total of the lines the client has selected (the promo is not taken off here). */
function selectedBaseTotal(proposal: { proposal_items?: Array<{ line_price: unknown; client_selected: boolean }> }) {
  return (proposal.proposal_items ?? []).reduce((sum, item) => sum + (item.client_selected ? toNumber(item.line_price as any) : 0), 0);
}

function publicProposalOffer(proposal: any) {
  return clientPromoOffer(offerForSelection(proposalPromoOffer(proposal), proposal.proposal_items ?? null), proposal, selectedBaseTotal(proposal));
}

/**
 * Owner, 2026-12-24: «гибкая система» — the client sees the project's options side by side (film, price per
 * sq ft, promo and its end, total) and opens the one he wants to approve. Closed options are left out.
 */
async function publicProposalOptions(proposal: { proposal_id: string; variant_group: string | null }) {
  const group = proposal.variant_group;
  if (!group) return [];
  const members = await prisma.proposal.findMany({
    where: {
      OR: [{ variant_group: group }, { proposal_id: group }],
      status: { notIn: [PROPOSAL_STATUSES.SUPERSEDED, PROPOSAL_STATUSES.EXPIRED, "cancelled"] },
    },
    orderBy: { created_at: "asc" },
    select: {
      proposal_id: true,
      access_token: true,
      variant_label: true,
      status: true,
      promo_offer: true,
      promo_accepted_at: true,
      sent_at: true,
      client_viewed_at: true,
      selected_total_amount: true,
      proposal_items: { select: { line_price: true, client_selected: true, dynamic_fields: true, title_en: true, item_kind: true } },
    },
  });
  if (members.length < 2) return [];
  return members.map((member, index) => {
    const offer = clientPromoOffer(offerForSelection(proposalPromoOffer(member), member.proposal_items), member, selectedBaseTotal(member));
    return {
      token: member.access_token,
      current: member.proposal_id === proposal.proposal_id,
      label: clientEnglishLabel(member.variant_label, index),
      film: offer?.film ?? member.proposal_items.find((item) => item.item_kind === "film" && item.client_selected)?.title_en ?? null,
      area_sqft: offer?.area_sqft ?? null,
      base_per_sqft: offer?.base_per_sqft ?? null,
      promo_per_sqft: offer?.active ? offer.promo_per_sqft : null,
      base_total: offer?.base_total ?? toNumber(member.selected_total_amount),
      total: offer?.total ?? toNumber(member.selected_total_amount),
      promo_active: Boolean(offer?.active && offer.discount > 0),
      ends_at: offer?.active ? offer.ends_at : null,
      days_from_send: offer?.active ? offer.days_from_send : null,
      includes: offer?.includes ?? null,
    };
  });
}

function clientEnglishLabel(label: string | null, index: number) {
  const text = clientEnglish(label ?? "", "");
  return text || (index === 0 ? "Option 1" : `Option ${index + 1}`);
}

/**
 * The first time the client really opens the page, the КП is marked viewed and
 * the manager and owners are told (bell + phone push). Returns whether this
 * call was the first view; false when the КП is unknown or already viewed.
 */
export async function recordPublicProposalView(accessToken: string) {
  const existing = await prisma.proposal.findUnique({
    where: {
      access_token: accessToken,
    },
    select: { proposal_id: true, client_viewed_at: true },
  });

  if (!existing || existing.client_viewed_at) {
    return false;
  }

  // Only the request that actually flips client_viewed_at counts: two tabs
  // opening at once must not tell the manager twice.
  const firstView = await prisma.$transaction(async (tx) => {
    const marked = await tx.proposal.updateMany({
      where: {
        proposal_id: existing.proposal_id,
        client_viewed_at: null,
      },
      data: {
        client_viewed_at: new Date(),
      },
    });

    if (marked.count !== 1) {
      return false;
    }

    await createProposalEvent(tx, {
      proposalId: existing.proposal_id,
      actorType: "client",
      eventKey: "proposal.viewed",
      message: "Client opened the proposal page.",
    });

    return true;
  });

  if (firstView) {
    const proposal = await prisma.proposal.findUnique({
      where: { proposal_id: existing.proposal_id },
      include: proposalInclude,
    });
    // Outside the transaction and never thrown: the client's page opens
    // whatever happens to the notice.
    if (proposal) {
      await notifyProposalViewed({ ...proposal, client: { name: proposalRecipientName(proposal) } }).catch((error) =>
        console.error("[proposals] viewed notice failed", error instanceof Error ? error.message : error),
      );
    }
  }

  return firstView;
}

async function notifyProposalViewed(proposal: ViewedProposal) {
  const owners = await activeUsersWithRole(ROLE_CODES.OWNER);
  const rows = proposalViewedNotifications(proposal, owners);

  if (!rows.length) {
    return;
  }

  await prisma.notification.createMany({ data: rows });
  kickPushCycle();
  await addProposalViewedToWorkingCrm(proposal, rows[0].message);
  // Owner, 2026-12-12: the same people also hear it in the Telegram bot and by e-mail.
  const deal = await prisma.deal.findUnique({ where: { deal_id: proposal.deal_id }, select: { legacy_order_id: true } });
  await notifyStaffByTelegramAndEmail(rows.map((row) => row.recipient_user_id), { title: rows[0].title, message: rows[0].message, legacyOrderId: deal?.legacy_order_id ?? null });
}

/** Owner, 2026-12-12: «клиент дал апрув» reaches the manager and the owners in Telegram and by e-mail too. */
async function notifyProposalSigned(proposal: { proposal_id: string; deal_id: string; proposal_code: string | null; title: string; created_by: string; client_id?: string | null; deal: { assigned_manager_id: string | null } }) {
  try {
    const [owners, deal] = await Promise.all([
      activeUsersWithRole(ROLE_CODES.OWNER),
      prisma.deal.findUnique({ where: { deal_id: proposal.deal_id }, select: { legacy_order_id: true, client: { select: { name: true } } } }),
    ]);
    const message = proposalViewedMessage({ ...proposal, client: deal?.client ?? null });
    await notifyStaffByTelegramAndEmail([proposal.deal.assigned_manager_id || proposal.created_by, ...owners], { title: "Клиент принял КП", message, legacyOrderId: deal?.legacy_order_id ?? null });
  } catch (error) {
    console.error("[proposals] signed notice failed", error instanceof Error ? error.message : error);
  }
}

/** The bell people actually look at lives in the working CRM's workspace. */
async function addProposalViewedToWorkingCrm(proposal: ViewedProposal, message: string) {
  const deal = await prisma.deal.findUnique({
    where: { deal_id: proposal.deal_id },
    select: { legacy_order_id: true, assigned_manager: { select: { legacy_user_ids: true } } },
  });
  const manager = proposal.deal?.assigned_manager_id
    ? deal?.assigned_manager?.legacy_user_ids ?? []
    : (await prisma.user.findUnique({ where: { user_id: proposal.created_by }, select: { legacy_user_ids: true } }))?.legacy_user_ids ?? [];

  await prisma.$transaction(
    async (tx) => {
      const locked = await tx.$queryRaw<Array<{ payload: Prisma.JsonValue }>>(
        Prisma.sql`SELECT payload FROM legacy_workspaces WHERE workspace_id = 'primary' FOR UPDATE`,
      );
      if (!locked[0] || !locked[0].payload || typeof locked[0].payload !== "object") return;
      const payload = structuredClone(locked[0].payload) as Record<string, unknown>;
      const added = addProposalViewedToWorkspace(payload, {
        proposalId: proposal.proposal_id,
        legacyOrderId: deal?.legacy_order_id ?? null,
        managerLegacyIds: manager,
        message,
        now: new Date(),
      });
      if (!added) return;
      await tx.legacyWorkspace.update({
        where: { workspace_id: "primary" },
        data: { payload: payload as Prisma.InputJsonValue, revision: { increment: 1 } },
      });
    },
    { maxWait: 5_000, timeout: 20_000 },
  );
}

export async function updatePublicProposalSelections(
  accessToken: string,
  input: {
    items: Array<{
      proposal_item_id: string;
      client_selected: boolean;
    }>;
    client_message?: string | null;
  },
) {
  const proposal = await prisma.proposal.findUnique({
    where: {
      access_token: accessToken,
    },
    include: {
      deal: {
        select: {
          deal_id: true,
          title: true,
          assigned_manager_id: true,
        },
      },
    },
  });

  if (!proposal) {
    return null;
  }

  if (isProposalPublicLocked(proposal.status) || isProposalSuperseded(proposal.status)) {
    return "locked" as const;
  }

  await prisma.$transaction(async (tx) => {
    for (const item of input.items) {
      await tx.proposalItem.updateMany({
        where: {
          proposal_item_id: item.proposal_item_id,
          proposal_id: proposal.proposal_id,
          // Only extras are the client's to tick; the agreed scope stays as sent.
          is_optional: true,
        },
        data: {
          client_selected: item.client_selected,
          selection_updated_at: new Date(),
        },
      });
    }
    const chosenAlternatives = await enforceProposalChoiceGroups(tx, proposal.proposal_id, input.items);

    await tx.proposal.update({
      where: {
        proposal_id: proposal.proposal_id,
      },
      data: {
        status: PROPOSAL_STATUSES.CLIENT_UPDATED,
        client_message: input.client_message !== undefined ? input.client_message?.trim() || null : undefined,
        client_updated_at: new Date(),
      },
    });

    const totals = await recalculateProposalTotals(tx, proposal.proposal_id);
    // An unpaid standard deposit follows what the client picked (10%, capped).
    const deposit = await tx.deposit.findUnique({
      where: { proposal_id: proposal.proposal_id },
      select: { deposit_id: true, status: true, payment_reference: true },
    });
    const pickedPercent = depositPercentFromMode(deposit?.payment_reference);
    if (deposit && deposit.status !== "paid" && (pickedPercent !== null || !deposit.payment_reference || deposit.payment_reference === "deposit50")) {
      // The manager's 10% / 50% pick follows the client's selection too.
      const amount = pickedPercent !== null
        ? calculatePercentDeposit(toNumber(totals.selected_total_amount), pickedPercent, proposal.property_type)
        : calculateSuggestedDeposit(toNumber(totals.selected_total_amount), proposal.property_type);
      if (amount > 0) {
        await tx.deposit.update({
          where: { deposit_id: deposit.deposit_id },
          data: {
            amount,
            legal_cap_amount: proposal.property_type === "residential" && residentialDepositLegalCapOn() ? customDepositLimit(toNumber(totals.selected_total_amount), proposal.property_type) : null,
          },
        });
      }
    }
    await createProposalEvent(tx, {
      proposalId: proposal.proposal_id,
      actorType: "client",
      eventKey: "proposal.client_updated",
      message: "Client updated the selected services in the proposal.",
      metadata: {
        selected_items: input.items.filter((item) => item.client_selected).length,
      },
    });
    await notifyManager(tx, {
      recipientUserId: proposal.deal.assigned_manager_id,
      proposalId: proposal.proposal_id,
      typeKey: "proposal.client_updated",
      title: "Client updated proposal",
      message: chosenAlternatives.length
        ? `Клиент обновил выбор по proposal ${proposal.title}: ${chosenAlternatives.join("; ")}. В CRM нажмите «Забрать выбор клиента».`
        : `Клиент обновил выбор услуг по proposal ${proposal.title}.`,
    });
  });

  await logSalesActivity({
    entityType: "proposal",
    entityId: proposal.proposal_id,
    actionKey: "proposal.client_updated",
    message: `Клиент обновил выбранные услуги по proposal ${proposal.title}.`,
    metadata: {
      deal_id: proposal.deal.deal_id,
    },
  });

  return getPublicProposal(accessToken, { countAsClientView: true });
}

export async function signPublicAgreement(
  accessToken: string,
  input: {
    signer_name?: string | null;
    signer_email?: string | null;
    signer_title?: string | null;
    signature_text?: string | null;
    client_notes?: string | null;
    accepted_terms: boolean;
  },
  options: { signatureRequired?: boolean } = {},
) {
  const signatureRequired = options.signatureRequired ?? proposalSignatureRequired();
  const signerName = input.signer_name?.trim() || null;
  const signerEmail = input.signer_email?.trim().toLowerCase() || null;
  const signatureText = signatureRequired ? input.signature_text?.trim() || null : null;
  const proposal = await prisma.proposal.findUnique({
    where: {
      access_token: accessToken,
    },
    include: {
      deal: {
        select: {
          deal_id: true,
          assigned_manager_id: true,
          legacy_order_id: true,
        },
      },
      deposit: {
        select: {
          status: true,
          amount: true,
        },
      },
    },
  });

  if (!proposal) {
    return null;
  }

  if (isProposalExpired(proposal.status)) {
    return "expired" as const;
  }

  // Owner, 2026-12-18: the client already approved another option of this project.
  if (isProposalSuperseded(proposal.status)) {
    return "variant_superseded" as const;
  }

  if (signatureRequired && (!signerName || !signerEmail || !signatureText)) {
    return "signature_required" as const;
  }

  // Without a signature, pressing «Approve» is the client's acceptance.
  if (signatureRequired && !input.accepted_terms) {
    return "terms_required" as const;
  }

  if (isProposalApproved(proposal.status)) {
    return "locked" as const;
  }

  // Owner, 2026-12-18: an approved КП waits for its deposit for the validity period (5 days), then it is
  // annulled (src/features/proposals/deposit-wait.ts). The client sees the date on the proposal page.
  const approvedAt = new Date();
  // «Pay after completion» and financing owe nothing up front: no deposit date, no reminders, no annulment.
  const workspace = proposal.deal.legacy_order_id
    ? await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } })
    : null;
  const depositOwed = legacyNoDepositUpfront(workspace?.payload, proposal.deal.legacy_order_id, proposal.access_token)
    ? false
    : proposal.deposit
      ? proposal.deposit.status !== DEPOSIT_STATUSES.PAID && toNumber(proposal.deposit.amount) > 0
      : toNumber(proposal.selected_total_amount) > 0;
  const depositDueBy = depositOwed ? proposalValidUntil(approvedAt) : null;

  const signed = await prisma.$transaction(async (tx) => {
    const variants = await lockVariantGroup(tx, proposal.proposal_id);
    if (variants.otherChosen) return "variant_superseded" as const;
    await tx.agreement.upsert({
      where: {
        proposal_id: proposal.proposal_id,
      },
      update: {
        status: AGREEMENT_STATUSES.SIGNED,
        signer_name: signerName,
        signer_email: signerEmail,
        signer_title: input.signer_title?.trim() || null,
        signature_text: signatureText,
        client_notes: input.client_notes?.trim() || null,
        accepted_terms: true,
        signed_at: new Date(),
      },
      create: {
        proposal_id: proposal.proposal_id,
        status: AGREEMENT_STATUSES.SIGNED,
        signer_name: signerName,
        signer_email: signerEmail,
        signer_title: input.signer_title?.trim() || null,
        signature_text: signatureText,
        client_notes: input.client_notes?.trim() || null,
        accepted_terms: true,
        signed_at: new Date(),
      },
    });

    // Owner, 2026-12-24: approved inside the promo — the promo price stays the client's after it ends.
    const promoWon = promoActive(proposalPromoOffer(proposal), proposal, approvedAt);
    await tx.proposal.update({
      where: {
        proposal_id: proposal.proposal_id,
      },
      data: {
        status: PROPOSAL_STATUSES.AGREEMENT_SIGNED,
        client_updated_at: approvedAt,
        ...(depositDueBy ? { expires_at: depositDueBy } : {}),
        ...(promoWon && !proposal.promo_accepted_at ? { promo_accepted_at: approvedAt } : {}),
      },
    });

    const totals = await recalculateProposalTotals(tx, proposal.proposal_id);
    if (offerHasDiscount(proposalPromoOffer(proposal))) {
      await syncUnpaidDepositToTotal(tx, proposal, Number(totals.selected_total_amount));
    }
    await supersedeOtherVariants(tx, variants.group, proposal.proposal_id);
    await createProposalEvent(tx, {
      proposalId: proposal.proposal_id,
      actorType: "client",
      eventKey: signatureText ? "agreement.signed" : "proposal.approved",
      message: signatureText ? "Client signed the agreement." : "Client approved the proposal without a signature.",
      metadata: {
        signer_name: signerName,
        signer_email: signerEmail,
        signature: Boolean(signatureText),
        deposit_due_by: depositDueBy?.toISOString() ?? null,
      },
    });
    await notifyManager(tx, {
      recipientUserId: proposal.deal.assigned_manager_id,
      proposalId: proposal.proposal_id,
      typeKey: "agreement.signed",
      title: signatureText ? "Agreement signed" : "Proposal approved",
      message: signatureText
        ? `Клиент подписал agreement по proposal ${proposal.title}.`
        : `Клиент одобрил КП ${proposal.title}. Ждём аванс.`,
    });
    return "signed" as const;
  });
  if (signed === "variant_superseded") return "variant_superseded" as const;

  await logSalesActivity({
    entityType: "proposal",
    entityId: proposal.proposal_id,
    actionKey: "agreement.signed",
    message: signatureText
      ? `Клиент подписал agreement по proposal ${proposal.title}.`
      : `Клиент одобрил КП ${proposal.title}. Ждём аванс.`,
    metadata: {
      deal_id: proposal.deal.deal_id,
      signature: Boolean(signatureText),
    },
  });

  await notifyProposalSigned(proposal);

  return getPublicProposal(accessToken, { countAsClientView: true });
}
