import { ensureCompanyIntake } from "./company-intake";
import type { QuickProjectDraft } from "./quick-project";

type Row = Record<string, unknown>;

// Replays are scoped to the submitting employee. A repeat job is possible even at the exact same site.
export function projectCreationCheck(orders: Row[], order: Row, formId: string, owner: boolean): { replay?: Row; other?: Row } {
  if (!formId || !order.managerId) return {};
  const replay = orders.find(item => item.managerId === order.managerId && item.creationFormId === formId);
  if (replay) return { replay };
  const normalize = (value: unknown) => String(value ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const site = normalize(order.address);
  if (!order.clientId || !site || order.quickEntryDraft) return {};
  const closed = new Set(["cancelled", "canceled", "lost", "archived", "installation_done", "act_signed", "payment_received", "completed", "review_received"]);
  const other = orders.find(item => (owner || item.managerId === order.managerId) &&
    item.clientId === order.clientId && normalize(item.address) === site && normalize(item.addressUnit) === normalize(order.addressUnit) &&
    !item.quickEntryDraft && !item.archived && !closed.has(String(item.status)));
  return other ? { other } : {};
}

/**
 * The workspace with one new project in it: the new or updated client card and the order, exactly as the
 * shell's form saves them. The form and the CRM gateway both save through here, so a project made by
 * Claude is the same record a manager makes by hand. The rest of the workspace is left as it is.
 */
export function withQuickProject<T extends { clients?: Row[]; orders?: Row[] }>(payload: T, draft: QuickProjectDraft, token: string, stampedAt: string) {
  const client = draft.client ? ensureCompanyIntake(draft.client, token, stampedAt) ?? draft.client : null;
  const updatedClient = draft.updatedClient ? ensureCompanyIntake(draft.updatedClient, token, stampedAt) ?? draft.updatedClient : null;
  const intake = (updatedClient ?? client)?.companyIntake as { token?: string } | undefined;
  const companyFormPath = intake?.token ? `/company-intake/${intake.token}` : null;
  const next = structuredClone(payload) as T & Row;
  next.clients = [...(next.clients ?? [])];
  next.orders = [...(next.orders ?? [])];
  if (client) next.clients.push(client);
  if (updatedClient) {
    const index = next.clients.findIndex((item) => item.id === updatedClient.id);
    if (index >= 0) next.clients[index] = updatedClient;
  }
  next.orders.push(draft.order);
  return { next, companyFormPath };
}
