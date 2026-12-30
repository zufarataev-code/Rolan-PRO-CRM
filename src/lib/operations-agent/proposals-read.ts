import { prisma } from "@/lib/db";

import { proposalClientLink } from "./crm-proposal-publish";

/**
 * Owner, 2026-12-07: «периодически проверяй», which sent КП the client has
 * opened. Read-only list for the AI gateway: proposal, client, total, when it
 * was sent and when the client first opened it. Nothing here writes.
 */

type Args = Record<string, unknown>;

function bounds(args: Args, fallback = 20, max = 100) {
  return {
    limit: Math.min(Math.max(Number(args.limit) || fallback, 1), max),
    offset: Math.max(Number(args.offset) || 0, 0),
  };
}

function text(value: unknown, max = 160) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** viewed: "yes" | "no" | anything else = both. */
export function proposalListWhere(args: Args, managerUserId: string | null) {
  const viewed = text(args.viewed, 10).toLowerCase();
  const query = text(args.query);
  const since = text(args.sent_since, 40);
  const sinceDate = since && !Number.isNaN(Date.parse(since)) ? new Date(since) : null;
  const and: Record<string, unknown>[] = [];

  if (!args.include_drafts) and.push({ OR: [{ sent_at: { not: null } }, { status: { not: "draft" } }] });
  if (viewed === "yes") and.push({ client_viewed_at: { not: null } });
  if (viewed === "no") and.push({ client_viewed_at: null });
  if (sinceDate) and.push({ OR: [{ sent_at: { gte: sinceDate } }, { sent_at: null, created_at: { gte: sinceDate } }] });
  if (query) {
    and.push({
      OR: [
        { proposal_code: { contains: query, mode: "insensitive" } },
        { title: { contains: query, mode: "insensitive" } },
        { client: { name: { contains: query, mode: "insensitive" } } },
        { client: { phone: { contains: query } } },
        { client: { email: { contains: query, mode: "insensitive" } } },
      ],
    });
  }
  if (managerUserId) and.push({ OR: [{ deal: { assigned_manager_id: managerUserId } }, { created_by: managerUserId }] });

  return and.length ? { AND: and } : {};
}

export async function listProposalViews(args: Args, managerUserId: string | null) {
  const where = proposalListWhere(args, managerUserId);
  const { limit, offset } = bounds(args);
  const [total, rows] = await Promise.all([
    prisma.proposal.count({ where }),
    prisma.proposal.findMany({
      where,
      orderBy: [{ sent_at: { sort: "desc", nulls: "last" } }, { created_at: "desc" }],
      skip: offset,
      take: limit,
      select: {
        proposal_id: true,
        proposal_code: true,
        access_token: true,
        title: true,
        status: true,
        total_with_tax: true,
        selected_total_amount: true,
        sent_at: true,
        client_viewed_at: true,
        client_updated_at: true,
        created_at: true,
        client: { select: { name: true, phone: true, email: true } },
        deal: { select: { legacy_order_id: true, assigned_manager: { select: { full_name: true } } } },
      },
    }),
  ]);

  const items = rows.map((row) => {
    const total = Number(row.total_with_tax) || Number(row.selected_total_amount) || 0;
    return {
      proposal_code: row.proposal_code,
      title: row.title,
      status: row.status,
      client: row.client?.name ?? null,
      client_phone: row.client?.phone ?? null,
      client_email: row.client?.email ?? null,
      manager: row.deal?.assigned_manager?.full_name ?? null,
      total,
      sent_at: row.sent_at?.toISOString() ?? null,
      viewed: Boolean(row.client_viewed_at),
      client_viewed_at: row.client_viewed_at?.toISOString() ?? null,
      client_last_change_at: row.client_updated_at?.toISOString() ?? null,
      legacy_order_id: row.deal?.legacy_order_id ?? null,
      // Owner, 2026-12-29: a published КП's client link is given right here, no need to open the CRM for it.
      client_link: row.deal?.legacy_order_id && row.access_token ? proposalClientLink(row.access_token) : null,
    };
  });

  return { total, items };
}
