import { SIGNED_WEBSITE_SOURCE } from "@/features/integrations/website-service-sms";
import { prisma } from "@/lib/db";
import { serializeClient, serializeDealCard, serializeFollowUp, serializeLead, serializeTask } from "@/features/sales/serializers";
import { getAllowedStageTransitions, isValidStageTransition } from "@/features/sales/pipeline";
import {
  ensureClosedWonConversion,
  ensureQualifiedLeadConversion,
} from "@/features/google-ads/conversion-events";
import { ROLE_CODES } from "@/lib/auth/constants";
import { buildClientAccessWhere, buildDealAccessWhere, buildLeadScopeWhere } from "@/features/sales/access";
import { websiteUpdateHistory } from "@/features/integrations/website-lead-updates";
import { callrailHistory } from "@/features/integrations/callrail";
import type { Prisma } from "@prisma/client";
import { deliveryLabel } from "./lead-delivery";
import { leadOutcomeStage } from "./lead-stages";
import { LEAD_RECONCILIATION_ACTION, normalizeSnapshot, type LeadHistorySnapshot } from "./lead-reconciliation-core";

function toNumber(value: { toString(): string } | null | undefined) {
  return value ? Number(value.toString()) : 0;
}

async function ensureActivePipelineReferenceData() {
  const [approvedStatus, proposalUpdatedStage] = await Promise.all([
    prisma.pipelineStatus.findUnique({
      where: {
        status_code: "APPROVED",
      },
      select: {
        pipeline_status_id: true,
        sort_order: true,
        is_active: true,
      },
    }),
    prisma.pipelineStatus.findUnique({
      where: {
        status_code: "PROPOSAL_UPDATED_BY_CLIENT",
      },
      select: {
        sort_order: true,
      },
    }),
  ]);

  if (
    approvedStatus?.pipeline_status_id &&
    approvedStatus.sort_order === 8 &&
    approvedStatus.is_active &&
    proposalUpdatedStage?.sort_order === 9
  ) {
    return;
  }

  await prisma.pipelineStatus.upsert({
    where: {
      status_code: "APPROVED",
    },
    update: {
      name_ru: "Proposal approved",
      name_en: "Proposal Approved",
      stage_group: "active",
      color_token: "emerald",
      is_closed: false,
      sort_order: 8,
      is_active: true,
    },
    create: {
      status_code: "APPROVED",
      name_ru: "Proposal approved",
      name_en: "Proposal Approved",
      stage_group: "active",
      color_token: "emerald",
      is_closed: false,
      sort_order: 8,
      is_active: true,
    },
  });

  const stageSortUpdates: Array<[string, number]> = [
      ["PROPOSAL_UPDATED_BY_CLIENT", 9],
      ["AGREEMENT_SIGNED", 10],
      ["DEPOSIT_PENDING", 11],
      ["DEPOSIT_PAID", 12],
      ["PROJECT_CREATED", 13],
      ["SCHEDULED", 14],
      ["IN_PROGRESS", 15],
      ["COMPLETED", 16],
      ["FINAL_PAYMENT_PENDING", 17],
      ["PAID", 18],
      ["CLOSED_WON", 19],
      ["CLOSED_LOST", 20],
      ["WARRANTY_SERVICE", 21],
    ];

  await Promise.all(
    stageSortUpdates.map(([statusCode, sortOrder]) =>
      prisma.pipelineStatus.updateMany({
        where: {
          status_code: statusCode,
        },
        data: {
          sort_order: sortOrder,
        },
      }),
    ),
  );
}

export async function getSalesDashboard(managerId?: string) {
  await ensureActivePipelineReferenceData();
  const today = new Date();
  const startOfDay = new Date(today);
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date(today);
  endOfDay.setHours(23, 59, 59, 999);

  const leadWhere = managerId ? { assigned_manager_id: managerId } : {};
  const dealWhere = managerId ? { assigned_manager_id: managerId } : {};
  const projectWhere = managerId ? { manager_id: managerId } : {};

  const [
    newLeads,
    followUpsToday,
    consultationsToday,
    proposalsPending,
    depositsPending,
    projectsWaitingSchedule,
    projectsInProgress,
    finalPaymentsPending,
    recentActivity,
  ] = await Promise.all([
    prisma.lead.count({
      where: {
        ...leadWhere,
        pipeline_status: {
          status_code: "NEW_LEAD",
        },
      },
    }),
    prisma.followUp.count({
      where: {
        ...(managerId ? { assigned_to: managerId } : {}),
        status: "scheduled",
        due_at: {
          gte: startOfDay,
          lte: endOfDay,
        },
      },
    }),
    prisma.calendarEvent.count({
      where: {
        ...(managerId ? { assigned_user_id: managerId } : {}),
        event_type: {
          event_code: "CONSULTATION",
        },
        starts_at: {
          gte: startOfDay,
          lte: endOfDay,
        },
      },
    }),
    prisma.proposal.count({
      where: {
        status: {
          in: ["draft", "sent", "client_updated", "agreement_signed"],
        },
        deal: dealWhere,
      },
    }),
    prisma.deal.count({
      where: {
        ...dealWhere,
        pipeline_status: {
          status_code: {
            in: ["APPROVED", "DEPOSIT_PENDING"],
          },
        },
      },
    }),
    prisma.deal.count({
      where: {
        ...dealWhere,
        pipeline_status: {
          status_code: "PROJECT_CREATED",
        },
      },
    }),
    prisma.project.count({
      where: {
        ...projectWhere,
        project_status: {
          status_code: "IN_PROGRESS",
        },
      },
    }),
    prisma.deal.count({
      where: {
        ...dealWhere,
        pipeline_status: {
          status_code: "FINAL_PAYMENT_PENDING",
        },
      },
    }),
    prisma.activityLog.findMany({
      where: {
        ...(managerId ? { actor_user_id: managerId } : {}),
        entity_type: {
          in: ["lead", "deal", "follow_up", "task"],
        },
      },
      orderBy: {
        created_at: "desc",
      },
      take: 8,
    }),
  ]);

  return {
    kpis: {
      new_leads: newLeads,
      follow_ups_today: followUpsToday,
      consultations_today: consultationsToday,
      proposals_pending: proposalsPending,
      deposits_pending: depositsPending,
      projects_waiting_schedule: projectsWaitingSchedule,
      projects_in_progress: projectsInProgress,
      final_payments_pending: finalPaymentsPending,
    },
    recent_activity: recentActivity,
  };
}

export async function getPipelineBoard(managerId?: string) {
  await ensureActivePipelineReferenceData();
  const statuses = await prisma.pipelineStatus.findMany({
    where: {
      is_active: true,
    },
    orderBy: {
      sort_order: "asc",
    },
    include: {
      deals: {
        where: managerId
          ? {
              assigned_manager_id: managerId,
            }
          : undefined,
        include: {
          lead: true,
          client: true,
          pipeline_status: true,
          assigned_manager: {
            select: {
              user_id: true,
              full_name: true,
            },
          },
          follow_ups: {
            where: {
              status: "scheduled",
            },
            orderBy: {
              due_at: "asc",
            },
            take: 1,
            include: {
              assigned_to_user: {
                select: {
                  user_id: true,
                  full_name: true,
                },
              },
            },
          },
          tasks: {
            include: {
              assigned_to_user: {
                select: {
                  user_id: true,
                  full_name: true,
                },
              },
              created_by_user: {
                select: {
                  user_id: true,
                  full_name: true,
                },
              },
            },
          },
          projects: true,
          _count: {
            select: {
              follow_ups: true,
              tasks: true,
              projects: true,
            },
          },
        },
        orderBy: {
          updated_at: "desc",
        },
      },
    },
  });

  return statuses.map((status) => ({
    pipeline_status_id: status.pipeline_status_id,
    status_code: status.status_code,
    name_ru: status.name_ru,
    name_en: status.name_en,
    color_token: status.color_token,
    stage_group: status.stage_group,
    deals: status.deals.map(serializeDealCard),
  }));
}

export async function getPipelineStagesWithTransitions() {
  await ensureActivePipelineReferenceData();
  const statuses = await prisma.pipelineStatus.findMany({
    where: {
      is_active: true,
    },
    orderBy: {
      sort_order: "asc",
    },
  });

  return statuses.map((status) => ({
    pipeline_status_id: status.pipeline_status_id,
    status_code: status.status_code,
    name_ru: status.name_ru,
    name_en: status.name_en,
    stage_group: status.stage_group,
    color_token: status.color_token,
    is_closed: status.is_closed,
    sort_order: status.sort_order,
    allowed_next: getAllowedStageTransitions(status.status_code),
  }));
}

export async function getDealCardById(dealId: string, managerId?: string) {
  const deal = await prisma.deal.findFirst({
    where: buildDealAccessWhere(dealId, managerId),
    include: {
      lead: true,
      client: true,
      pipeline_status: true,
      assigned_manager: {
        select: {
          user_id: true,
          full_name: true,
        },
      },
      follow_ups: {
        include: {
          assigned_to_user: {
            select: {
              user_id: true,
              full_name: true,
            },
          },
        },
      },
      tasks: {
        include: {
          assigned_to_user: {
            select: {
              user_id: true,
              full_name: true,
            },
          },
          created_by_user: {
            select: {
              user_id: true,
              full_name: true,
            },
          },
        },
      },
      projects: true,
      _count: {
        select: {
          follow_ups: true,
          tasks: true,
          projects: true,
        },
      },
    },
  });

  if (!deal) {
    return null;
  }

  const [activity, latestConsultation, latestProposal, latestProject] = await Promise.all([
    prisma.activityLog.findMany({
      where: {
        entity_type: "deal",
        entity_id: dealId,
      },
      orderBy: {
        created_at: "desc",
      },
      take: 8,
    }),
    prisma.consultation.findFirst({
      where: {
        deal_id: dealId,
      },
      orderBy: [{ scheduled_start_at: "desc" }, { created_at: "desc" }],
      include: {
        assigned_consultant: {
          select: {
            user_id: true,
            full_name: true,
          },
        },
        survey: {
          select: {
            survey_id: true,
            status: true,
            completed_at: true,
            _count: {
              select: {
                measurements: true,
                recommendations: true,
                attachments_files: true,
              },
            },
          },
        },
      },
    }),
    prisma.proposal.findFirst({
      where: {
        deal_id: dealId,
        // Options the client did not pick (Owner, 2026-12-18) are not the deal's proposal.
        status: { not: "superseded" },
      },
      orderBy: {
        created_at: "desc",
      },
      include: {
        agreement: {
          select: {
            status: true,
            signed_at: true,
          },
        },
        deposit: {
          select: {
            deposit_id: true,
            amount: true,
            status: true,
            paid_at: true,
          },
        },
        project: {
          select: {
            project_id: true,
            project_code: true,
            title: true,
          },
        },
      },
    }),
    prisma.project.findFirst({
      where: {
        deal_id: dealId,
      },
      orderBy: {
        created_at: "desc",
      },
      include: {
        project_status: {
          select: {
            status_code: true,
            name_ru: true,
            color_token: true,
          },
        },
      },
    }),
  ]);

  return {
    ...serializeDealCard(deal),
    activity,
    workflow: {
      latest_consultation: latestConsultation
        ? {
            consultation_id: latestConsultation.consultation_id,
            title: latestConsultation.title,
            status: latestConsultation.status,
            location_address: latestConsultation.location_address,
            manager_notes: latestConsultation.manager_notes,
            scheduled_start_at: latestConsultation.scheduled_start_at,
            scheduled_end_at: latestConsultation.scheduled_end_at,
            assigned_consultant: latestConsultation.assigned_consultant,
            survey: latestConsultation.survey
              ? {
                  survey_id: latestConsultation.survey.survey_id,
                  status: latestConsultation.survey.status,
                  completed_at: latestConsultation.survey.completed_at,
                  counts: {
                    measurements: latestConsultation.survey._count.measurements,
                    recommendations: latestConsultation.survey._count.recommendations,
                    files: latestConsultation.survey._count.attachments_files,
                  },
                }
              : null,
          }
        : null,
      latest_proposal: latestProposal
        ? {
            proposal_id: latestProposal.proposal_id,
            title: latestProposal.title,
            status: latestProposal.status,
            survey_id: latestProposal.survey_id,
            selected_total_amount: toNumber(latestProposal.selected_total_amount),
            subtotal_amount: toNumber(latestProposal.subtotal_amount),
            currency: latestProposal.currency,
            sent_at: latestProposal.sent_at,
            agreement: latestProposal.agreement,
            deposit: latestProposal.deposit
              ? {
                  deposit_id: latestProposal.deposit.deposit_id,
                  amount: toNumber(latestProposal.deposit.amount),
                  status: latestProposal.deposit.status,
                  paid_at: latestProposal.deposit.paid_at,
                }
              : null,
            project: latestProposal.project,
          }
        : null,
      latest_project: latestProject
        ? {
            project_id: latestProject.project_id,
            project_code: latestProject.project_code,
            title: latestProject.title,
            install_date: latestProject.install_date,
            created_at: latestProject.created_at,
            project_status: latestProject.project_status,
          }
        : null,
    },
  };
}

export async function listConsultantOptions() {
  const consultants = await prisma.user.findMany({
    where: {
      is_active: true,
      user_accesses: {
        some: {
          is_active: true,
          role: {
            code: ROLE_CODES.CONSULTANT,
          },
        },
      },
    },
    orderBy: {
      full_name: "asc",
    },
    select: {
      user_id: true,
      full_name: true,
    },
  });

  return consultants;
}

/** Fields the leads screen needs for filters, counters and search. Full cards are loaded only for the open page. */
export async function listLeadSummaries(managerId?: string) {
  const leads = await prisma.lead.findMany({
    where: managerId ? buildLeadScopeWhere(managerId) : undefined,
    select: {
      lead_id: true,
      name: true,
      first_name: true,
      last_name: true,
      company_name: true,
      contact_title: true,
      customer_type: true,
      phone: true,
      email: true,
      source: true,
      source_tag: true,
      source_tag_detail: true,
      source_tag_method: true,
      notes: true,
      contact_tag: true,
      claimed_at: true,
      created_at: true,
      pipeline_status: { select: { status_code: true, name_ru: true, is_closed: true } },
      conversion_events: { where: { event_type: "converted_lead" }, select: { event_type: true, created_at: true, conversion_value: true, adjustments: { select: { adjustment_type: true } } } },
    },
    orderBy: { created_at: "desc" },
  });
  const reconciled = leads.length ? await prisma.activityLog.findMany({
    where: { entity_type: "lead", entity_id: { in: leads.map((lead) => lead.lead_id) }, action_key: LEAD_RECONCILIATION_ACTION },
    orderBy: [{ created_at: "desc" }, { activity_id: "desc" }],
    select: { entity_id: true, metadata: true },
  }) : [];
  const reconciliations = new Map<string, LeadHistorySnapshot>();
  for (const entry of reconciled) {
    if (!entry.entity_id || reconciliations.has(entry.entity_id)) continue;
    const snapshot = normalizeSnapshot(entry.metadata);
    if (snapshot) reconciliations.set(entry.entity_id, snapshot);
  }
  return leads.map((lead) => ({
    lead_id: lead.lead_id,
    name: lead.name,
    first_name: lead.first_name,
    last_name: lead.last_name,
    company_name: lead.company_name,
    contact_title: lead.contact_title,
    customer_type: lead.customer_type,
    phone: lead.phone,
    email: lead.email,
    source: lead.source,
    source_tag: lead.source_tag,
    source_tag_detail: lead.source_tag_detail,
    source_tag_method: lead.source_tag_method,
    notes: lead.notes,
    contact_tag: lead.contact_tag,
    claimed_at: lead.claimed_at?.toISOString() ?? null,
    created_at: lead.created_at.toISOString(),
    pipeline_status: lead.pipeline_status,
    converted: lead.conversion_events.length > 0,
    outcome_stage: leadOutcomeStage(lead.conversion_events),
    historical_reconciliation: reconciliations.get(lead.lead_id) ?? null,
  }));
}

export async function listLeads(managerId?: string, page?: { take?: number; skip?: number; ids?: string[] }) {
  const uploadFields = { processing_status: true, updated_at: true, request_id: true, last_error: true } as const;
  const scope = managerId ? buildLeadScopeWhere(managerId) : undefined;
  const leads = await prisma.lead.findMany({
    where: page?.ids ? { AND: [scope ?? {}, { lead_id: { in: page.ids } }] } : scope,
    ...(page?.take ? { take: page.take, skip: page.skip ?? 0 } : {}),
    include: {
      website_service_sms_consent: { select: { phone: true, accepted_at: true, source_path: true, version: true } },
      pipeline_status: true,
      conversion_events: {
        where: { event_type: { in: ["qualified_lead", "converted_lead"] } },
        select: {
          event_type: true, created_at: true, conversion_value: true,
          upload_outboxes: { select: uploadFields },
          adjustments: { select: {
            adjustment_type: true, created_at: true, upload_outboxes: { select: uploadFields },
          } },
        },
      },
      meta_capi_outboxes: {
        select: { event_name: true, processing_status: true, updated_at: true, last_error_code: true },
        orderBy: [{ updated_at: "desc" }, { event_id: "asc" }],
      },
      city: {
        select: {
          name_ru: true,
          name_en: true,
        },
      },
      assigned_manager: {
        select: {
          user_id: true,
          full_name: true,
        },
      },
      _count: { select: { deals: true } },
    },
    orderBy: {
      created_at: "desc",
    },
  });

  const history = await websiteUpdateHistory(leads.filter(lead => lead.source === "website").map(lead => lead.lead_id));
  const calls = await callrailHistory(leads.map(lead => lead.lead_id));
  const changes = await prisma.activityLog.findMany({
    where: { entity_type: "lead", entity_id: { in: leads.map(lead => lead.lead_id) }, action_key: "lead.stage_changed" },
    orderBy: { created_at: "desc" },
    take: 200,
    select: { entity_id: true, created_at: true, metadata: true },
  });
  const reconciled = await prisma.activityLog.findMany({
    where: { entity_type: "lead", entity_id: { in: leads.map(lead => lead.lead_id) }, action_key: LEAD_RECONCILIATION_ACTION },
    orderBy: [{ created_at: "desc" }, { activity_id: "desc" }],
    select: { entity_id: true, metadata: true },
  });
  const reconciliations = new Map<string, LeadHistorySnapshot>();
  for (const entry of reconciled) {
    if (!entry.entity_id || reconciliations.has(entry.entity_id)) continue;
    const snapshot = normalizeSnapshot(entry.metadata);
    if (snapshot) reconciliations.set(entry.entity_id, snapshot);
  }
  return leads.map(lead => {
    const google = lead.conversion_events.flatMap(event => [
      ...googleLeadDeliveryRows(event.event_type, event.created_at, event.upload_outboxes),
      ...event.adjustments.flatMap(adjustment => googleLeadDeliveryRows(adjustment.adjustment_type, adjustment.created_at, adjustment.upload_outboxes)),
    ]).sort((a, b) => b.updated_at.getTime() - a.updated_at.getTime() || a.event_name.localeCompare(b.event_name));
    return {
      ...serializeLead(lead),
      signed_website_request: lead.external_source === SIGNED_WEBSITE_SOURCE,
      service_sms_consent: lead.website_service_sms_consent,
      delivery: { google, facebook: lead.meta_capi_outboxes.map(({ last_error_code, ...receipt }) => ({
        ...receipt, status_label: deliveryLabel("facebook", receipt.processing_status, last_error_code, lead.external_source || lead.source),
      })) },
      outcome_stage: leadOutcomeStage(lead.conversion_events.filter(event => event.event_type === "converted_lead")),
      stage_history: changes.filter(change => change.entity_id === lead.lead_id).slice(0, 10).map(change => ({ occurred_at: change.created_at, ...change.metadata as Record<string, unknown> })),
      historical_reconciliation: reconciliations.get(lead.lead_id) ?? null,
      website_updates: history.get(lead.lead_id) || [],
      callrail_calls: calls.get(lead.lead_id) || [],
    };
  });
}

function googleLeadDeliveryRows(event_name: string, createdAt: Date, uploads: { processing_status: string; updated_at: Date; request_id: string | null; last_error: Prisma.JsonValue }[]) {
  if (!uploads.length) return [{ event_name, processing_status: "not_queued", status_label: deliveryLabel("google", "not_queued"), updated_at: createdAt }];
  return uploads.map(upload => {
    const status = upload.processing_status === "submitted" && !upload.request_id && (event_name === "qualified_lead" || event_name === "converted_lead")
      ? "submitted_without_request_id" : upload.processing_status;
    const error = upload.last_error;
    const code = error && typeof error === "object" && !Array.isArray(error) ? error.code : null;
    return { event_name, updated_at: upload.updated_at, processing_status: status, status_label: deliveryLabel("google", status, code) };
  });
}

export async function listClients(managerId?: string) {
  const clients = await prisma.client.findMany({
    where: buildClientAccessWhere(undefined, managerId),
    include: {
      city: {
        select: {
          name_ru: true,
          name_en: true,
        },
      },
      _count: {
        select: {
          deals: true,
          projects: true,
        },
      },
    },
    orderBy: {
      created_at: "desc",
    },
  });

  return clients.map(serializeClient);
}

export async function listDeals(managerId?: string) {
  const deals = await prisma.deal.findMany({
    where: managerId
      ? {
          assigned_manager_id: managerId,
        }
      : undefined,
    include: {
      lead: true,
      client: true,
      pipeline_status: true,
      assigned_manager: {
        select: {
          user_id: true,
          full_name: true,
        },
      },
      follow_ups: {
        where: {
          status: "scheduled",
        },
        include: {
          assigned_to_user: {
            select: {
              user_id: true,
              full_name: true,
            },
          },
        },
      },
      tasks: {
        include: {
          assigned_to_user: {
            select: {
              user_id: true,
              full_name: true,
            },
          },
          created_by_user: {
            select: {
              user_id: true,
              full_name: true,
            },
          },
        },
      },
      projects: true,
      _count: {
        select: {
          follow_ups: true,
          tasks: true,
          projects: true,
        },
      },
    },
    orderBy: {
      updated_at: "desc",
    },
  });

  return deals.map(serializeDealCard);
}

export async function listFollowUps(managerId?: string) {
  const followUps = await prisma.followUp.findMany({
    where: managerId
      ? {
          assigned_to: managerId,
        }
      : undefined,
    include: {
      assigned_to_user: {
        select: {
          user_id: true,
          full_name: true,
        },
      },
      created_by_user: {
        select: {
          user_id: true,
          full_name: true,
        },
      },
    },
    orderBy: {
      due_at: "asc",
    },
  });

  return followUps.map(serializeFollowUp);
}

export async function listTasks(managerId?: string) {
  const tasks = await prisma.task.findMany({
    where: managerId
      ? {
          assigned_to: managerId,
        }
      : undefined,
    include: {
      assigned_to_user: {
        select: {
          user_id: true,
          full_name: true,
        },
      },
      created_by_user: {
        select: {
          user_id: true,
          full_name: true,
        },
      },
    },
    orderBy: {
      created_at: "desc",
    },
  });

  return tasks.map(serializeTask);
}

type MoveDealStageInput = {
  dealId: string;
  nextStatusCode: string;
  actorUserId: string;
  managerScopeId?: string;
  nextAction?: {
    typeKey: string;
    dueAt: Date;
    notes?: string | null;
  } | null;
};

export async function moveDealStage(input: MoveDealStageInput) {
  const deal = await prisma.deal.findUnique({
    where: {
      deal_id: input.dealId,
    },
    include: {
      pipeline_status: true,
    },
  });

  if (!deal) {
    return {
      ok: false as const,
      code: "not_found",
    };
  }

  if (input.managerScopeId && deal.assigned_manager_id !== input.managerScopeId) {
    return {
      ok: false as const,
      code: "forbidden",
    };
  }

  if (!isValidStageTransition(deal.pipeline_status.status_code, input.nextStatusCode)) {
    return {
      ok: false as const,
      code: "invalid_transition",
      allowed: getAllowedStageTransitions(deal.pipeline_status.status_code),
    };
  }

  const nextStatus = await prisma.pipelineStatus.findUnique({
    where: {
      status_code: input.nextStatusCode,
    },
  });

  if (!nextStatus) {
    return {
      ok: false as const,
      code: "status_not_found",
    };
  }

  if (input.nextAction && input.nextAction.dueAt.getTime() <= Date.now()) {
    return {
      ok: false as const,
      code: "invalid_next_action_date",
    };
  }

  const isTerminalStage = nextStatus.is_closed || getAllowedStageTransitions(nextStatus.status_code).length === 0;
  const existingFutureAction = isTerminalStage
    ? null
    : await prisma.followUp.findFirst({
        where: {
          deal_id: deal.deal_id,
          status: "scheduled",
          due_at: {
            gt: new Date(),
          },
        },
        select: {
          follow_up_id: true,
        },
      });

  if (!isTerminalStage && !input.nextAction && !existingFutureAction) {
    return {
      ok: false as const,
      code: "next_action_required",
    };
  }

  await prisma.$transaction(async (tx) => {
    await tx.deal.update({
      where: {
        deal_id: deal.deal_id,
      },
      data: {
        pipeline_status_id: nextStatus.pipeline_status_id,
      },
    });

    if (deal.lead_id) {
      await tx.lead.updateMany({
        where: {
          lead_id: deal.lead_id,
        },
        data: {
          pipeline_status_id: nextStatus.pipeline_status_id,
        },
      });
    }

    await ensureQualifiedLeadConversion(tx, {
      dealId: deal.deal_id,
      leadId: deal.lead_id,
      clientId: deal.client_id,
      attributionTouchpointId: deal.attribution_touchpoint_id,
      pipelineStatusCode: nextStatus.status_code,
      occurredAt: new Date(),
      eventSource: "OTHER",
    });

    if (nextStatus.status_code === "CLOSED_WON") {
      const proposal = await tx.proposal.findFirst({
        where: {
          deal_id: deal.deal_id,
          status: { not: "superseded" },
        },
        orderBy: {
          updated_at: "desc",
        },
        select: {
          selected_total_amount: true,
          currency: true,
          agreement: {
            select: {
              status: true,
              signed_at: true,
            },
          },
          deposit: {
            select: {
              status: true,
              paid_at: true,
            },
          },
        },
      });

      const hasSignedAgreement = proposal?.agreement?.status === "signed" && Boolean(proposal.agreement.signed_at);
      const hasPaidDeposit = proposal?.deposit?.status === "paid" && Boolean(proposal.deposit.paid_at);
      if (hasSignedAgreement && hasPaidDeposit) {
        const conversionValue = proposal?.selected_total_amount ?? null;

      await ensureClosedWonConversion(tx, {
        dealId: deal.deal_id,
        legacyOrderId: deal.legacy_order_id ?? undefined,
        leadId: deal.lead_id,
        clientId: deal.client_id,
        attributionTouchpointId: deal.attribution_touchpoint_id,
        occurredAt: new Date(),
        conversionValue,
        currency: proposal?.currency ?? "USD",
        eventSource: "OTHER",
      });
      }
    }

    if (!isTerminalStage && input.nextAction) {
      const followUp = await tx.followUp.create({
        data: {
          deal_id: deal.deal_id,
          lead_id: deal.lead_id,
          type_key: input.nextAction.typeKey,
          status: "scheduled",
          due_at: input.nextAction.dueAt,
          notes: input.nextAction.notes?.trim() || null,
          assigned_to: deal.assigned_manager_id ?? input.actorUserId,
          created_by: input.actorUserId,
        },
      });

      await tx.activityLog.create({
        data: {
          actor_user_id: input.actorUserId,
          entity_type: "follow_up",
          entity_id: followUp.follow_up_id,
          action_key: "follow_up.created_with_stage_move",
          message: `Следующее действие назначено: ${input.nextAction.typeKey}.`,
          metadata: {
            deal_id: deal.deal_id,
            due_at: input.nextAction.dueAt.toISOString(),
          },
        },
      });
    }

    await tx.activityLog.create({
      data: {
        actor_user_id: input.actorUserId,
        entity_type: "deal",
        entity_id: deal.deal_id,
        action_key: "pipeline.manual_stage_change",
        message: `Сделка переведена из ${deal.pipeline_status.status_code} в ${nextStatus.status_code}.`,
        metadata: {
          old_status: deal.pipeline_status.status_code,
          new_status: nextStatus.status_code,
        },
      },
    });
  });

  const updated = await getDealCardById(deal.deal_id, input.managerScopeId);

  if (!updated) {
    return {
      ok: false as const,
      code: "not_found",
    };
  }

  return {
    ok: true as const,
    deal: updated,
    allowed_next: getAllowedStageTransitions(updated.pipeline_status.status_code),
  };
}
