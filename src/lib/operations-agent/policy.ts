export const OPERATIONS_AGENT_READ_ACTIONS = [
  "find_client",
  "find_project",
  "get_project",
  "find_lead_or_deal",
  "get_schedule",
  "list_cold_prospects",
  "find_crm_projects",
  "find_crm_clients",
  "get_crm_project",
  "list_proposals",
  "list_services",
  "list_calls",
  "list_client_messages",
  "bank_summary",
  "get_crm_payroll_evidence",
  "get_crm_stock_evidence",
  "get_call_review",
  "list_crm_team",
  "list_crm_tasks",
] as const;

export const OPERATIONS_AGENT_WRITE_ACTIONS = [
  "create_client",
  "update_client_contact_address",
  "create_manual_project",
  "update_project_notes",
  "record_project_expense",
  "record_crm_project_actual_cost",
  "correct_crm_project_actual_cost",
  "reconcile_crm_historical_stripe_receipt",
  "reconcile_crm_historical_stripe_deposit",
  "record_crm_historical_visits",
  "reconcile_crm_tintwiz_appointments",
  "create_task",
  "update_task",
  "create_consultation",
  "record_measurements",
  "add_project_note",
  "upsert_cold_prospects",
  "transcribe_call",
  "add_crm_task",
  "create_crm_project",
  "update_crm_project",
  "replace_crm_project_windows",
  "edit_crm_project_window",
  "set_crm_project_film",
  "create_crm_proposal",
  "update_crm_proposal",
  "publish_crm_proposal",
  "add_stock_receipt",
  "correct_stock_receipt_catalog",
  "draft_crm_measurements",
] as const;

export type OperationsAgentReadAction = (typeof OPERATIONS_AGENT_READ_ACTIONS)[number];
export type OperationsAgentWriteAction = (typeof OPERATIONS_AGENT_WRITE_ACTIONS)[number];
export type OperationsAgentAction = OperationsAgentReadAction | OperationsAgentWriteAction;

export function isOperationsAgentAction(action: string): action is OperationsAgentAction {
  return (
    (OPERATIONS_AGENT_READ_ACTIONS as readonly string[]).includes(action) ||
    (OPERATIONS_AGENT_WRITE_ACTIONS as readonly string[]).includes(action)
  );
}

export function isOperationsAgentWriteAction(action: string): action is OperationsAgentWriteAction {
  return (OPERATIONS_AGENT_WRITE_ACTIONS as readonly string[]).includes(action);
}

export function isHighRiskOperationsAction(action: string) {
  return /(delete|archive|refund|payment|invoice|send|message|bulk|price|warranty|credential)/i.test(action);
}
