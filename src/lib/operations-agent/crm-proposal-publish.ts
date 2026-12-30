import { Prisma } from "@prisma/client";

import { runCrmEngine, type EngineViewer } from "@/features/crm-shell/engine";
import { publishLegacyProposal, type LegacyProposalSnapshot } from "@/features/legacy-crm/publish-proposal";
import { ClientIdentityConflictError } from "@/features/sales/client-identity";
import { prisma } from "@/lib/db";
import { getEnv } from "@/lib/env";

import { commit, openProject, type ManagerResult, type PlanResult } from "./crm-project-manager";
import type { TaskScope } from "./crm-tasks";
import { readWorkspace } from "./legacy-workspace";

/**
 * Publishing a КП from the gateway (Claude, ChatGPT).
 *
 * Owner, 2026-12-29 (voice): «Да, делай ее и выпуск» — the assistant publishes a КП itself and gives him the
 * client link, without his computer. There is one way to publish and this is it: the checks, the total and the
 * snapshot come from the working CRM's own script (the `proposalPublish` model), the server part is the same
 * publishLegacyProposal the «Собрать КП» button calls, and the project gets the same marks and history line.
 *
 * It sends nothing: the letter to the client is another request (POST /proposals/{id}/send), never made here.
 */

type Row = Record<string, unknown>;
type Input = { actorUserId: string; scope: TaskScope; source: string; roles: string[] };

/** What the CRM's script answers for the project's current КП. */
export type ProposalPublishModel = {
  error?: string;
  proposal?: {
    id: string;
    version: number;
    status: string;
    proposalCode: string | null;
    canonicalProposalId: string | null;
    publishedAt: string | null;
    lastPublishedAt: string | null;
    updatedAt: string | null;
    expiresAt: string | null;
    shared: boolean;
    locked: boolean;
    needsNewVersion: boolean;
  };
  selections?: Row;
  issues?: string[];
  estimate?: { approved: boolean; issues: string[]; patch: Row | null; margin_pct: number | null };
  total?: number;
  paymentDue?: number;
  snapshot?: (LegacyProposalSnapshot & Row) | null;
};

type ServerProposal = {
  proposal_code: string | null;
  access_token: string;
  status: string;
  hide_sizes: boolean;
  sent_at: Date | null;
  client_viewed_at: Date | null;
  valid_until: Date | null;
};

const text = (value: unknown, max = 300) => (typeof value === "string" ? value.trim().slice(0, max) : typeof value === "number" ? String(value) : "");
const rows = (value: unknown): Row[] =>
  Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
const flag = (value: unknown) => value === true || value === "true";
const cents = (value: unknown) => Math.round(Number(value) * 100);
const money = (value: unknown) => "$" + (Number(value) || 0).toFixed(2);
const time = (value: unknown) => Date.parse(text(value, 40)) || 0;

/** The client's page of a published КП. */
export const proposalClientLink = (accessToken: string) => `${getEnv().appUrl.replace(/\/$/, "")}/proposal/${accessToken}`;

/** The owner's key works out the КП as the owner's own card does; a manager's key as that manager. */
export function publishViewer(payload: Row, scope: TaskScope): EngineViewer {
  if (scope) return { legacyUserIds: [...scope], role: "manager" };
  const owner = rows(payload.users).find((user) => user.role === "owner" && text(user.id, 80));
  return { legacyUserIds: owner ? [text(owner.id, 80)] : [], role: "owner" };
}

/**
 * A КП published before and edited since: the client link still shows the earlier content.
 * Editing windows or film clears the confirmed calculation and leaves the КП's own date alone, so both are looked at.
 */
export function changedSincePublishing(model: ProposalPublishModel, order: Row) {
  const prop = model.proposal;
  if (!prop?.canonicalProposalId) return false;
  if (model.estimate?.approved === false) return true;
  const published = Math.max(time(prop.lastPublishedAt), time(prop.publishedAt));
  return Math.max(time(prop.updatedAt), time(order.projectEstimateApprovedAt)) > published;
}

function describe(model: ProposalPublishModel, dryRun: boolean): Row {
  const snapshot = model.snapshot;
  const items = rows(snapshot?.items);
  const films = [...new Set(items.flatMap((item) => {
    const materials = item.item_kind === "film" ? (item.dynamic_fields as Row | undefined)?.materials : null;
    return Array.isArray(materials) ? materials.map((name) => text(name, 160)).filter(Boolean) : [];
  }))];
  return {
    version: model.proposal?.version ?? 1,
    status: model.proposal?.status ?? "Draft",
    total: model.total ?? 0,
    payment_due: model.paymentDue ?? 0,
    film: films,
    // A new КП starts with the sizes hidden until the project says otherwise (features/proposals/hide-sizes.ts).
    sizes_shown: snapshot?.hide_sizes === false,
    windows: items.flatMap((item) => rows((item.measurement_snapshot as Row | undefined)?.windows)).map((win) => ({
      name: text(win.window_name, 120), room: text(win.room_name, 160), width_in: win.width_in, height_in: win.height_in, qty: win.quantity,
      ...(win.smart ? { smart_zones: (win.smart as Row).control_mode === "multi" ? "each zone by itself" : "all windows as one zone" } : {}),
    })),
    lines: items.map((item) => ({
      title: text(item.title_en, 180), quantity: item.quantity, unit: text(item.unit_label, 50), price: item.line_price,
      ...(item.is_optional === true ? { optional: true } : {}),
    })),
    ...(snapshot?.offer ? { offer: snapshot.offer } : {}),
    valid_until: null,
    valid_until_note: "The КП has no end date until it is sent from the CRM; then it is valid 5 days.",
    estimate_confirmed: model.estimate?.approved === true,
    // The CRM asks the owner once more here when the margin is under 20%; a key that may not see it gets null.
    ...(model.estimate?.margin_pct != null && model.estimate.margin_pct < 20 ? { low_margin_pct: model.estimate.margin_pct } : {}),
    problems: [...(model.issues ?? []), ...(model.estimate?.issues ?? [])],
    dry_run: dryRun,
  };
}

/** Why the КП cannot be published now, in words for the assistant; empty when it can. */
export function publishProblem(model: ProposalPublishModel, args: Row): string {
  const issues = [...(model.issues ?? []), ...(model.estimate?.issues ?? [])];
  if (issues.length) return `КП is not published: ${issues.join("; ")}.`;
  if (!model.snapshot) return "КП is not published: it could not be worked out.";
  // Pictures are cut out of the workspace before the calculation; none may reach the client's page as a stub.
  if (/"data:[^",]{0,100},"/.test(JSON.stringify(model.snapshot))) return "This КП carries a picture inside it; publish it from the CRM.";
  const expected = args.expected_total;
  const given = expected !== undefined && expected !== null && expected !== "";
  if (given && cents(expected) !== cents(model.total)) {
    return `КП is not published: its total is ${money(model.total)}, not ${money(expected)}. Nothing was changed.`;
  }
  if (!given && !model.estimate?.approved) {
    return `The calculation is not confirmed in the CRM. If ${money(model.total)} is right, call again with expected_total ${model.total}: that confirms it and publishes.`;
  }
  return "";
}

/** Saves the confirmed calculation as the CRM's «Подтвердить» does, before the КП is published. */
export function planConfirmEstimate(payload: Row, args: Row, input: { scope: TaskScope }, model: ProposalPublishModel): PlanResult {
  const open = openProject(payload, args, input, { windows: false });
  if (!open.ok) return open;
  const patch = model.estimate?.patch;
  if (model.estimate?.approved || !patch) return { ok: true, changed: false, order: open.found, client: open.client, detail: {}, summary: "" };
  const order = { ...open.found, ...patch };
  return {
    ok: true, changed: true, order, client: open.client, detail: {}, summary: "",
    payload: { ...payload, orders: open.orders.map((item) => (item === open.found ? order : item)) },
  };
}

/** The same marks the CRM puts on the КП and the project once the server has published it. */
export function planMarkPublished(
  payload: Row,
  args: Row,
  input: { scope: TaskScope; source: string },
  published: { proposal_id: string; proposal_code: string | null; public_url: string; hide_sizes: boolean },
  prop: { id: string; selections?: Row },
  now = new Date(),
): PlanResult {
  const open = openProject(payload, args, input, { windows: false });
  if (!open.ok) return open;
  const proposals = rows(payload.proposals);
  const saved = proposals.find((item) => text(item.id, 80) === prop.id);
  if (!saved) return { ok: false, code: "not_found", message: "The КП draft is gone from the project." };
  const at = now.toISOString();
  const first = (text(saved.status, 40) || "Draft") === "Draft" && !saved.publishedAt;
  const next: Row = {
    ...saved,
    status: text(saved.status, 40) || "Draft",
    selections: saved.selections ?? prop.selections,
    canonicalProposalId: published.proposal_id,
    proposalCode: published.proposal_code || saved.proposalCode || null,
    canonicalPublicUrl: published.public_url,
    lastPublishedAt: at,
    ...(first ? { publishedAt: at } : {}),
  };
  const order: Row = { ...open.found, kpHideSizes: published.hide_sizes };
  if (first) {
    order.timeline = [
      ...rows(open.found.timeline),
      { at, key: "premium_proposal_published", by: open.by, note: "Ссылка на КП готова — ещё не отправлена клиенту", via: `ai_gateway:${input.source}` },
    ];
  }
  return {
    ok: true, changed: true, order, client: open.client, detail: {}, summary: "",
    payload: {
      ...payload,
      orders: open.orders.map((item) => (item === open.found ? order : item)),
      proposals: proposals.map((item) => (item === saved ? next : item)),
    },
  };
}

const defaultDeps = {
  readWorkspace,
  commit,
  engine: (payload: Row, viewer: EngineViewer, projectId: string) =>
    runCrmEngine<ProposalPublishModel>(payload, viewer, { model: "proposalPublish", projectId }),
  publish: publishLegacyProposal,
  serverProposal: (proposalId: string): Promise<ServerProposal | null> =>
    prisma.proposal.findUnique({
      where: { proposal_id: proposalId },
      select: { proposal_code: true, access_token: true, status: true, hide_sizes: true, sent_at: true, client_viewed_at: true, valid_until: true },
    }),
  candidates: (ids: string[]) =>
    prisma.client.findMany({ where: { client_id: { in: ids } }, select: { client_id: true, name: true, phone: true, email: true } } satisfies Prisma.ClientFindManyArgs),
};
export type PublishDeps = typeof defaultDeps;

const fail = (code: string, message: string) => ({ ok: false as const, code, message });

export async function publishCrmProposal(args: Row, input: Input, deps: PublishDeps = defaultDeps): Promise<ManagerResult> {
  const workspace = await deps.readWorkspace();
  if (!workspace) return fail("workspace_not_initialized", "CRM workspace is not initialized.");
  const open = openProject(workspace.payload, args, input, { windows: false });
  if (!open.ok) return open;
  const projectId = text(open.found.id, 80);
  const calculate = (payload: Row) => deps.engine(payload, publishViewer(payload, input.scope), projectId);
  const model = calculate(workspace.payload);
  if (model.error === "no_proposal") return fail("not_found", "This project has no КП yet; create_crm_proposal makes the draft first.");
  if (model.error || !model.proposal) return fail("forbidden", "This key may not open the project's КП.");
  const prop = model.proposal;
  const dryRun = flag(args.dry_run);
  const finish = (summary: string, detail: Row, changed: boolean) =>
    deps.commit(() => ({ ok: true, changed: false, order: open.found, client: open.client, detail, summary }), input)
      .then((result): ManagerResult => (result.ok ? { ...result, changed } : result));

  // Published already: the same link, nothing published again. Publishing the same version again would rewrite
  // the lines on the link the client may be reading.
  if (prop.canonicalProposalId) {
    const server = await deps.serverProposal(prop.canonicalProposalId);
    const outdated = changedSincePublishing(model, open.found);
    const opened = Boolean(server?.sent_at || server?.client_viewed_at) || prop.shared;
    if (server && !(flag(args.republish) && outdated)) {
      const detail = {
        ...describe(model, dryRun),
        already_published: true,
        proposal_code: server.proposal_code,
        client_link: proposalClientLink(server.access_token),
        sizes_shown: !server.hide_sizes,
        valid_until: server.valid_until?.toISOString() ?? null,
        ...(server.valid_until ? { valid_until_note: undefined } : {}),
        sent_at: server.sent_at?.toISOString() ?? null,
        client_opened: Boolean(server.client_viewed_at),
        changed_since_publishing: outdated,
        ...(outdated ? {
          next: opened
            ? "The link shows the КП as it was published; the project changed since. create_crm_proposal makes a new version, then publish that one."
            : "The link shows the КП as it was published; the project changed since. republish true puts the changes on the same link.",
        } : {}),
      };
      return finish(`КП v${prop.version} ${server.proposal_code ?? ""} is already published; here is its client link. Nothing was published again or sent to the client.`, detail, false);
    }
    if (server && opened) {
      return fail("forbidden", `The client already has КП v${prop.version}; it is not rewritten. create_crm_proposal makes a new version, then publish that one.`);
    }
  }
  if (prop.shared) return fail("forbidden", `КП v${prop.version} is «${prop.status}» but has no client page of its own; make a new version with create_crm_proposal.`);

  const problem = publishProblem(model, args);
  if (dryRun) {
    return finish(
      `Dry run, nothing written. КП v${prop.version}: total ${money(model.total)}. ${problem || "It can be published."}`,
      { ...describe(model, true), can_publish: !problem, ...(problem ? { next: problem } : {}) },
      false,
    );
  }
  if (problem) return fail("invalid_payload", problem);

  // The calculation is confirmed on the data as it is at that moment, so an edit made in between is seen.
  let current = model;
  if (!model.estimate?.approved) {
    const confirmed = await deps.commit((payload) => {
      current = calculate(payload);
      const again = publishProblem(current, args);
      return again || current.proposal?.id !== prop.id ? fail("invalid_payload", again || "The project's КП changed meanwhile; try again.") : planConfirmEstimate(payload, args, input, current);
    }, input);
    if (!confirmed.ok) return confirmed;
  }

  const snapshot: LegacyProposalSnapshot = { ...current.snapshot };
  const clientId = text(args.client_id, 60);
  if (clientId) snapshot.client = { ...snapshot.client, client_id: clientId };
  let published: Awaited<ReturnType<PublishDeps["publish"]>>;
  try {
    published = await deps.publish({ user: { user_id: input.actorUserId, legacy_user_ids: input.scope ? [...input.scope] : [] }, roles: input.roles }, snapshot);
  } catch (error) {
    if (error instanceof ClientIdentityConflictError) {
      const found = await deps.candidates(error.candidateIds);
      return fail("client_identity_conflict", `The contact fits several client cards; call again with client_id of the right one: ${found.map((item) => `${item.client_id} (${[item.name, item.phone, item.email].filter(Boolean).join(", ")})`).join("; ")}.`);
    }
    return fail("proposal_publish_failed", error instanceof Error ? error.message : "The КП could not be published.");
  }
  const marked = await deps.commit((payload) => planMarkPublished(payload, args, input, published, { id: prop.id, selections: current.selections }), input);
  const detail = {
    ...describe({ ...current, estimate: { approved: true, issues: [], patch: null, margin_pct: null } }, false),
    already_published: false,
    proposal_code: published.proposal_code,
    client_link: published.public_url,
    sizes_shown: !published.hide_sizes,
    ...(marked.ok ? {} : { warning: `The link works, but the project card was not marked: ${marked.message}` }),
  };
  return finish(`КП v${prop.version} ${published.proposal_code ?? ""} published, total ${money(current.total)}. The client link is ready; nothing was sent to the client.`, detail, true);
}
