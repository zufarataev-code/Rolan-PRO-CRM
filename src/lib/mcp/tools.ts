import type { OperationsAgentAction } from "@/lib/operations-agent/policy";

/**
 * The tools a Claude or ChatGPT connector sees. Each one is an allowlisted
 * Operations Agent action, so the same rules, receipts and idempotency apply
 * as for the HMAC gateway. Nothing here deletes, pays, messages a client or
 * changes prices or payroll. Write tools appear only for a key whose owner
 * turned writes on.
 */

export type McpTool = {
  name: string;
  action: OperationsAgentAction;
  write: boolean;
  /** The step itself never repeats its work, so each call looks at the CRM anew instead of replaying the day's first answer. */
  repeatable?: true;
  description: string;
  inputSchema: Record<string, unknown>;
};

const paging = {
  limit: { type: "integer", minimum: 1, maximum: 100, description: "How many to return (default 20)." },
  offset: { type: "integer", minimum: 0, description: "Skip this many (for the next page)." },
};

const COLD_COMPANY = {
  type: "object",
  description: "One company. Any of these columns; extra keys are ignored.",
  properties: {
    companyName: { type: "string", description: "Company name (required)." },
    phone: { type: "string" },
    contactName: { type: "string" },
    contactTitle: { type: "string" },
    email: { type: "string" },
    website: { type: "string" },
    city: { type: "string" },
    address: { type: "string" },
    businessType: { type: "string", description: "e.g. restaurant, office, retail" },
    serviceInterest: { type: "string", description: "smart, protective, solar, decorative or unknown" },
    priority: { type: "string", description: "top5 for the most promising, else empty" },
    contactMethod: { type: "string", description: "phone (default) or visit/email" },
    notes: { type: "string" },
    source: { type: "string", description: "Where the row came from, e.g. google_maps" },
  },
  required: ["companyName"],
};

export const MCP_TOOLS: McpTool[] = [
  {
    name: "list_crm_project_files", action: "list_crm_project_files", write: false,
    description: "List existing project files and their stable IDs, rooms, categories, SHA-256 and size. Owner agent only. No file bytes or client message.",
    inputSchema: { type: "object", properties: { project: { type: "string", description: "Exact existing CRM project ID or R-number." }, include_removed: { type:"boolean", description:"Include reversible removed file records for restoration." } }, required: ["project"] },
  },
  {
    name: "edit_crm_project_file", action: "edit_crm_project_file", write: true, repeatable: true,
    description: "Owner's agent: rename or move one exact existing file, remove it from the project's active gallery, or restore it. First preview; apply only with owner's confirmation and exact reviewed token. Removal is reversible: original bytes remain in private CRM storage. No other data changes.",
    inputSchema: { type: "object", properties: {
      project: { type: "string" }, file_id: { type: "string" },
      operation: { type: "string", enum: ["update", "remove", "restore"] },
      mode: { type: "string", enum: ["preview", "apply"] },
      file_name: { type: "string" }, room_id: { type: "string" }, window_id: { type: "string" },
      category: { type: "string", enum: ["measurement", "before", "during", "after"] },
      confirm: { type: "boolean" }, review_token: { type: "string" }, idempotency_key: { type: "string" },
    }, required: ["project", "file_id", "operation", "mode"] },
  },
  {
    name: "upload_crm_project_file", action: "upload_crm_project_file", write: true, repeatable: true,
    description: "Attach an ORIGINAL photo, video or PDF directly to the owner's existing CRM project. From an authorized file, compute exact SHA-256 and byte count, split original bytes into 256 KiB (262144-byte) chunks; send each base64 chunk with the same metadata and its zero-based index. Up to 20 MiB total. Final response complete=true only after storage and canonical project readback. Same hash in one project is not duplicated; no prices, dates, measurements or client messages change. No browser or user's computer is required.",
    inputSchema: { type: "object", properties: {
      project: { type: "string", description: "Exact existing project ID or R-number" },
      file_name: { type: "string" }, content_type: { type: "string" },
      size_bytes: { type: "integer", minimum: 1, maximum: 20971520 },
      sha256: { type: "string", description: "Lowercase SHA-256 of whole original, not the part." },
      chunk_index: { type: "integer", minimum: 0, maximum: 79 },
      file_base64: { type: "string", description: "Base64 of this 256 KiB raw byte chunk. Final chunk may be shorter." },
      category: { type: "string", enum: ["measurement", "before", "during", "after"] },
      room_id: { type: "string", description: "Optional exact existing project room id." },
      window_id: { type: "string", description: "Optional exact existing window ID in this room." },
      idempotency_key: { type: "string" },
    }, required: ["project", "file_name", "content_type", "size_bytes", "sha256", "chunk_index", "file_base64"] },
  },
  {
    name: "find_crm_projects",
    action: "find_crm_projects",
    write: false,
    description:
      "Search RolanPRO CRM projects (orders) by number (R-…), client name, phone, email or address. Returns status, client, address, booked visit times (consultation, measurement, installation), client SMS consent, approved total, paid, last event. Newest first.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Text or phone to search. Empty = latest projects." },
        status: {
          type: "string",
          description:
            "new, consultation_scheduled, measurement_scheduled, measurement_done, proposal_sent, proposal_accepted, installation_scheduled, installation_done, act_signed, payment_received, completed, review_received",
        },
        include_archived: { type: "boolean", description: "Also search projects the owner archived." },
        ...paging,
      },
    },
  },
  {
    name: "get_crm_project",
    action: "get_crm_project",
    write: false,
    description:
      "Load one CRM project by the id find_crm_projects returns (or its number, R-…): client, address, status, dates, and the stored card (windows, films, services, crew). Photos are left out.",
    inputSchema: { type: "object", properties: { project_id: { type: "string" } }, required: ["project_id"] },
  },
  {
    name: "find_crm_clients",
    action: "find_crm_clients",
    write: false,
    description: "Search RolanPRO CRM clients by name, company, phone, email or address. Shows how many projects each has.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", description: "Text or phone to search." }, ...paging },
      required: ["query"],
    },
  },
  {
    name: "find_lead_or_deal",
    action: "find_lead_or_deal",
    write: false,
    description: "Search incoming website leads and deals by code, name, phone or email.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
  },
  {
    name: "list_proposals",
    action: "list_proposals",
    write: false,
    description:
      "List sent proposals (КП, PRC-…) with the client, manager, total, when it was sent, whether and when the client first opened the link, and client_link, the client's page itself (opening it marks the КП as viewed, so give the link, do not open it). Filter viewed=yes|no, by text (code, title, client name, phone, email) or sent_since. Newest sent first.",
    inputSchema: {
      type: "object",
      properties: {
        viewed: { type: "string", enum: ["yes", "no", "any"], description: "yes = the client opened it, no = not yet. Default any." },
        query: { type: "string" },
        sent_since: { type: "string", description: "ISO date, e.g. 2026-12-01" },
        include_drafts: { type: "boolean", description: "Also list КП that were never sent (published but not sent ones too)." },
        ...paging,
      },
    },
  },
  {
    name: "list_cold_prospects",
    action: "list_cold_prospects",
    write: false,
    description:
      "List companies in the cold-call base («Холодные звонки → База»): status, last call, tag, notes. Filter by text, status, city, tag or date added.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        status: { type: "string", description: "new, called, callback, interested, not_interested, …" },
        city: { type: "string" },
        tag: { type: "string" },
        added_since: { type: "string", description: "ISO date, e.g. 2026-12-01" },
        limit: { type: "integer", minimum: 1, maximum: 200, description: "Default 50." },
        offset: { type: "integer", minimum: 0 },
      },
    },
  },
  {
    name: "list_services",
    action: "list_services",
    write: false,
    description:
      "Every service RolanPRO works with (server, database, OpenAI, Twilio, Zadarma, Gmail, Stripe, Plaid/banks, ads, sites…): what it is for, whose account it is, where it opens and whether it is working right now. Never returns keys or passwords.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_calls",
    action: "list_calls",
    write: false,
    description: "Latest company phone calls (Zadarma), newest first: direction, client phone, extension, result, seconds, recorded or not.",
    inputSchema: {
      type: "object",
      properties: {
        phone: { type: "string", description: "Client phone (any format) or an extension like 100." },
        direction: { type: "string", description: "in or out" },
        since: { type: "string", description: "ISO date-time: only calls updated after it." },
        ...paging,
      },
    },
  },
  {
    name: "list_client_messages",
    action: "list_client_messages",
    write: false,
    description: "SMS and WhatsApp with clients (Twilio), newest first: text, from, to, delivery status, linked CRM project. Read only — does not send.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Text, phone, CRM project id or client id." },
        direction: { type: "string", description: "in or out" },
        channel: { type: "string", description: "sms or whatsapp" },
        since: { type: "string", description: "ISO date-time." },
        limit: { type: "integer", minimum: 1, maximum: 200, description: "Default 30." },
        offset: { type: "integer", minimum: 0 },
      },
    },
  },
  {
    name: "bank_summary",
    action: "bank_summary",
    write: false,
    description:
      "Bank accounts and cards connected to the CRM (BMO, Chase…): balances, last 4 digits, and operations with category. Filter by account, month (YYYY-MM) and direction. Read only — cannot move money.",
    inputSchema: {
      type: "object",
      properties: {
        account_id: { type: "string", description: "From accounts[].account_id; empty = all accounts." },
        month: { type: "string", description: "YYYY-MM" },
        direction: { type: "string", description: "in (money received) or out (money spent)" },
        limit: { type: "integer", minimum: 1, maximum: 200, description: "Default 50." },
        offset: { type: "integer", minimum: 0 },
      },
    },
  },
  {
    name: "get_call_review",
    action: "get_call_review",
    write: false,
    description:
      "The text of a phone call (speech-to-text of the Zadarma recording) and its Russian review: summary, manager mistakes, next step. Works for calls already turned into text; otherwise says so.",
    inputSchema: {
      type: "object",
      properties: { call_id: { type: "string", description: "call_id from list_calls." } },
      required: ["call_id"],
    },
  },
  {
    name: "transcribe_call",
    action: "transcribe_call",
    write: true,
    description:
      "Turn a recorded call into text and a review, and store it on the call (same as «Разобрать звонок» in the CRM). Uses the server's speech-recognition and AI balance once per call; a call already done is returned at no cost. Only for calls with recorded = true.",
    inputSchema: {
      type: "object",
      properties: {
        call_id: { type: "string", description: "call_id from list_calls." },
        again: { type: "boolean", description: "Redo a call that already has text (costs again)." },
        idempotency_key: { type: "string", description: "Optional. Pass a new value to retry after a failure the same day." },
      },
      required: ["call_id"],
    },
  },
  {
    name: "list_crm_team",
    action: "list_crm_team",
    write: false,
    description: "People of the RolanPRO team in the CRM: id, name, role (owner, manager, measurer, installer…). Use the id or name to set a task.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_crm_tasks",
    action: "list_crm_tasks",
    write: false,
    description: "Tasks of the CRM («Задачи»), nearest deadline first: title, who is responsible, due date, notes. status: open (default), overdue, done or all.",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", description: "open, overdue, done or all" },
        responsible: { type: "string", description: "CRM user id or name." },
        query: { type: "string", description: "Text in the title or notes." },
        ...paging,
      },
    },
  },
  {
    name: "add_crm_task",
    action: "add_crm_task",
    write: true,
    description:
      "Set a task for a person of the team; it appears in the CRM's «Задачи» for them, marked as set through the gateway. The same title for the same person at the same time is never added twice. Cannot close, change or delete tasks.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "What to do, in Russian, up to 160 characters." },
        responsible: { type: "string", description: "CRM user id or name (see list_crm_team)." },
        due_at: { type: "string", description: "ISO date-time with offset, e.g. 2026-12-08T10:00:00-08:00. Default: in 24 hours." },
        project: { type: "string", description: "Optional project number (R-…) or id: links the task to that project's client." },
        notes: { type: "string", description: "Details for the person." },
        idempotency_key: { type: "string", description: "Optional." },
      },
      required: ["title", "responsible"],
    },
  },
  {
    name: "create_crm_client",
    action: "create_client",
    write: true,
    description: "Create a client card. A matching phone or email is not overwritten; the existing cards are returned.",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string" }, phone: { type: "string" }, email: { type: "string" } },
      required: ["name"],
    },
  },
  {
    name: "add_crm_project_expense",
    action: "record_project_expense",
    write: true,
    description: "Record an expense note only; it does NOT update project fact cost or profitability. For an actual direct cost use record_crm_project_actual_cost. No payment or money movement.",
    inputSchema: {
      type: "object",
      properties: {
        project_id: { type: "string" },
        category: { type: "string" },
        amount: { type: "number" },
        paid_at: { type: "string" },
        idempotency_key: { type: "string" },
      },
      required: ["project_id", "category", "amount"],
    },
  },
  {
    name:"reconcile_crm_tintwiz_appointments",action:"reconcile_crm_tintwiz_appointments",write:true,repeatable:true,
    description:"Owner-only review and import exact past scheduled TintWiz appointment events on existing completed imported projects via the canonical appointment-history planner. Up to 100 existing project records. Exact source IDs, Pacific times and current paid totals required. Preview and confirm; no new project, payroll, actual completion or schedule activation.",
    inputSchema:{type:"object",properties:{mode:{type:"string",enum:["preview","apply"]},entries:{type:"array",items:{type:"object",properties:{orderId:{type:"string"},sourceCode:{type:"string"},existingPaid:{type:"number"},replacesInstallationAt:{type:["string","null"]},events:{type:"array",items:{type:"object",properties:{eventId:{type:"string"},kind:{type:"string",enum:["consultation","measure","install"]},type:{type:"string",enum:["scheduled"]},scheduledAt:{type:"string"},scheduledEnd:{type:["string","null"]},sourceAssignee:{type:"string"},sourceLabel:{type:"string"}},required:["eventId","kind","type","scheduledAt"]}}},required:["orderId","sourceCode","existingPaid","events"]}},review_token:{type:"string"},confirm:{type:"boolean"},idempotency_key:{type:"string"}},required:["mode","entries"]}
  },
  {
    name:"record_crm_historical_visits", action:"record_crm_historical_visits",write:true,repeatable:true,
    description:"Owner-only batch record factual past consultations, measurements, electrical/film/other installation visits on an existing project. Use exact date and source evidence, team names/IDs, optionally existing expense row IDs; no new appointment, expense, payroll, stock, client notice or project status. Preview, confirm and apply once.",
    inputSchema:{type:"object",properties:{mode:{type:"string",enum:["preview","apply"]},project:{type:"string"},visits:{type:"array",items:{type:"object",properties:{date:{type:"string"},kind:{type:"string",enum:["consultation","measure","electric","film","install","complaint"]},evidence_ref:{type:"string"},people:{type:"array",items:{type:"string"}},expense_ids:{type:"array",items:{type:"string"}},confirm_existing_costs_paid_outside_crm:{type:"boolean"}},required:["date","kind","evidence_ref"]}},review_token:{type:"string"},confirm:{type:"boolean"},idempotency_key:{type:"string"}},required:["mode","project","visits"]}
  },
  {
    name: "reconcile_crm_historical_stripe_deposit",
    action: "reconcile_crm_historical_stripe_deposit",
    write: true,
    repeatable: true,
    description: "Owner-only record a first partial TintWiz deposit, OR reconcile already-paid imported aggregate using reconcile_existing=true, exact existing total and full captured receipts; never increases existing paid. Use the exact accepted source proposal (not an invoice) and project/share IDs, actual dated gross, approved total, provider identity, and matching active CRM client. Preview first; owner confirms the exact amount, source evidence and token before apply. Never creates a charge, invoice, signature, approval of the CRM proposal, operational status, warehouse movement or client notice. External approved amount is saved as evidence; any price or scope mismatch requires separate review.",
    inputSchema:{type:"object",properties:{mode:{type:"string",enum:["preview","apply"]},project:{type:"string",description:"Exact existing canonical project ID or unique number."},tintwiz_project_id:{type:"string",description:"Exact internal source project ID."},tintwiz_share_id:{type:"string",description:"Exact source share project ID."},tintwiz_proposal_id:{type:"string",description:"Exact accepted source proposal number; never fabricate an invoice."},reconcile_existing:{type:"boolean",description:"Reconcile an existing imported paid aggregate, no additional cash."},expected_existing_paid:{type:"number"},source_payer_email:{type:"string",description:"Reviewed payer email from exact imported source when CRM email absent."},review_archived_source:{type:"boolean",description:"Explicit owner-reviewed original archive contact row plus independently verified paid Checkout proposal; existing single deposit only, blank/known placeholder contact email only."},source_contact_code:{type:"string"},source_archive_ref:{type:"string",description:"Stable exact reference for original archive row."},source_contact_phone:{type:"string"},source_site_address:{type:"string"},source_contact_email_absent:{type:"boolean"},tintwiz_invoice_id:{type:"string"},settlement_charge_id:{type:"string"},settlement_amount:{type:"number"},settlement_paid_at:{type:"string"},source_proposal_status:{type:"string",enum:["approved"]},source_payment_kind:{type:"string",enum:["deposit"]},source_approved_total:{type:"number",description:"Approved external contract gross USD, greater than deposit."},charge_id:{type:"string",description:"Verified Stripe charge ch_…; no credentials."},expected_amount:{type:"number",description:"Actually captured gross USD deposit from source."},source_paid_at:{type:"string",description:"Actual source payment timestamp including offset."},review_token:{type:"string"},confirm:{type:"boolean"},idempotency_key:{type:"string"}},required:["mode","project","tintwiz_project_id","tintwiz_share_id","tintwiz_proposal_id","source_proposal_status","source_payment_kind","source_approved_total","charge_id","expected_amount","source_paid_at"]},
  },
  {
    name: "reconcile_crm_historical_stripe_receipt",
    action: "reconcile_crm_historical_stripe_receipt",
    write: true,
    repeatable: true,
    description: "Owner-only historical final payment ALREADY captured in Stripe, not a new payment or advance. Verify the exact historical TintWiz project/invoice and captured provider charge. Preview first; owner confirms project, gross, date, evidence and exact review token before apply. May attach an exact pre-existing finance operation instead of duplicating it. Existing/ambiguous receipt, draft, refund, deposit, or duplicate identity is held for review. Never requests a charge, changes bank balances, pays wages, orders stock, messages a client or marks a project complete. Fees/net are reference evidence, not an extra expense or payout.",
    inputSchema:{type:"object",properties:{mode:{type:"string",enum:["preview","apply"]},project:{type:"string",description:"Exact existing canonical project id or unique number."},tintwiz_project_id:{type:"string",description:"Exact internal source project id."},tintwiz_share_id:{type:"string",description:"Exact source share project id; not its URL."},tintwiz_invoice_id:{type:"string",description:"Exact source invoice number."},charge_id:{type:"string",description:"Verified Stripe charge ch_…; no credentials."},expected_amount:{type:"number",description:"Gross USD receipt from the source invoice."},source_paid_at:{type:"string",description:"Actual source payment timestamp incl. timezone, not a date alone."},review_token:{type:"string"},confirm:{type:"boolean"},idempotency_key:{type:"string"}},required:["mode","project","tintwiz_project_id","tintwiz_share_id","tintwiz_invoice_id","charge_id","expected_amount","source_paid_at"]},
  },
  {
    name: "record_crm_project_actual_cost",
    action: "record_crm_project_actual_cost",
    write: true,
    repeatable: true,
    description: "Owner only: record a verified internal direct project cost in the existing project's actual expense rows, not merely a note. First mode=preview, then owner confirms the exact amount, project, evidence and review_token; mode=apply writes once. Do not use for wages, inventory purchases/consumption, invoices, bank transfers or customer receipts. owner_work means the owner's work cost, not a payout. Evidence is globally unique; an ambiguous existing expense or operation stops the write. No cash or stock movement.",
    inputSchema: { type: "object", properties: {
      mode: {type:"string",enum:["preview","apply"]}, project:{type:"string",description:"Exact existing project ID, preferably, or unique number."},
      category:{type:"string",enum:["equipment","rent","delivery","consumables","gas","customs","owner_work","subcontractor","other"]},
      label:{type:"string",description:"Purpose of this cost without private payment credentials."}, amount:{type:"number",description:"Actual USD cost, not paid-cash amount or wages."},
      evidence_ref:{type:"string",description:"Stable one-per-cost reference from dated receipt or owner statement, not invented. Same reference never creates another expense."},
      incurred_on:{type:"string",description:"Optional actual cost date YYYY-MM-DD; not payment date."},
      service_id:{type:"string",description:"Optional exact existing service row key, otherwise whole project."}, review_token:{type:"string"}, confirm:{type:"boolean"}, idempotency_key:{type:"string"}
    }, required:["mode","project","category","label","amount","evidence_ref"] },
  },
  {
    name: "correct_crm_project_actual_cost", action: "correct_crm_project_actual_cost", write: true, repeatable: true,
    description: "Owner only: correct one existing direct non-payroll project expense by exact project and expense IDs. Read current type, amount, actualAmount and actual (null for absent), preview exact evidence-backed correction, then confirm token. Updates the same row; never adds an expense, changes cash, payroll, inventory or signed scope. Existing accounting links hold for separate reconciliation.",
    inputSchema: {type:"object",properties:{mode:{type:"string",enum:["preview","apply"]},project:{type:"string"},expense_id:{type:"string"},expected_type:{type:"string"},expected_amount:{type:"number"},expected_actual_amount:{type:["number","null"]},expected_actual:{type:["boolean","null"]},amount:{type:"number"},evidence_ref:{type:"string"},review_token:{type:"string"},confirm:{type:"boolean"},idempotency_key:{type:"string"}},required:["mode","project","expense_id","expected_type","expected_amount","expected_actual_amount","expected_actual","amount","evidence_ref"]},
  },
  {
    name: "create_crm_project",
    action: "create_crm_project",
    write: true,
    description:
      "Create a new project in the working CRM, the same way the CRM's «Новый проект» form does: a new client card (or the existing one, found by phone or email) and a project in status «new», marked as created through the gateway. Same field rules as the form: a first name, phone and address are required for a new client; email and last name are optional unless the owner sets them as required. A running project moved over from TintWiz (from_tintwiz) may have no email. The same client at the same address twice in a day is one project, not two. Cannot change or delete projects, set prices or message the client.",
    inputSchema: {
      type: "object",
      properties: {
        first_name: { type: "string", description: "Client's first name." },
        last_name: { type: "string", description: "Client's last name." },
        name: { type: "string", description: "Full name, when first and last are not given separately." },
        phone: { type: "string", description: "Client's phone, 10 digits (US)." },
        email: { type: "string", description: "Client's email. Optional by default; the CRM owner can require it for new cards." },
        from_tintwiz: { type: "boolean", description: "A running project moved over from TintWiz: the email may be left empty, and the project's history says where it came from." },
        address: { type: "string", description: "Project (object) address: street, city, state, ZIP." },
        service: { type: "string", description: "Direction: smart_film, solar_film, protective_film, decorative_film, privacy_film, general_works (or a word like «смарт», «solar»)." },
        source: { type: "string", enum: ["website", "call", "whatsapp", "direct", "google", "facebook", "instagram", "referral", "repeat"], description: "Where the client came from. Default direct." },
        account_type: { type: "string", enum: ["b2c", "b2b"], description: "Default b2c; b2b when company_name is given." },
        company_name: { type: "string", description: "Company, for a business client." },
        relationship: { type: "string", enum: ["one_time", "regular"], description: "For b2b: regular or one-time client. Default one_time." },
        client_id: { type: "string", description: "Optional CRM client id (from find_crm_clients) to add the project to an existing client." },
        responsible: { type: "string", description: "Manager of the project: CRM user id or name (see list_crm_team). Default: the owner (or the key's own manager)." },
        notes: { type: "string", description: "What the client wants, for the team." },
        idempotency_key: { type: "string", description: "Optional." },
      },
      required: ["phone", "address"],
    },
  },
  {
    name: "update_crm_project",
    action: "update_crm_project",
    write: true,
    description:
      "Change an existing project in the working CRM with the same rules as the CRM card: the client's name, phone, email and company, the project address, the consultation, measurement and installation dates, the measurer, manager and installers, an early status and the notes. " +
      "Booking a measurement needs the address and a measurer (with one measurer in the team it is theirs when no name is given); it moves a new project or one at the consultation step to «measurement_scheduled», as «Назначить замер» does. " +
      "Installation is planned only after the proposal is accepted, and the whole crew of the planned services moves with its date. Every change is written to the project's history as made through the gateway. " +
      "Times are Los Angeles time unless an offset is given. Archived and closed projects are changed only in the CRM. Cannot delete projects, set prices, record payments, change payroll or message the client.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project id or its number R-… (see find_crm_projects)." },
        first_name: { type: "string", description: "Client's first name." },
        last_name: { type: "string", description: "Client's last name. An empty string or «none» clears it." },
        company_name: { type: "string", description: "Company, for a business client. An empty string or «none» clears it." },
        phone: { type: "string", description: "Client's phone, 10 digits (US)." },
        email: { type: "string", description: "Client's email. An empty string or «none» clears it." },
        address: { type: "string", description: "Project (object) address: street, city, state, ZIP." },
        consultation_at: { type: "string", description: "Consultation date and time, e.g. 2026-12-19 09:00 (LA time), or ISO. Only before the measurement." },
        measurement_at: { type: "string", description: "Measurement visit date and time, e.g. 2026-12-19 09:00 (LA time), or ISO." },
        measurement_until: { type: "string", description: "Optional end of the measurement window: HH:MM the same day, ISO, or «none» to drop it." },
        installation_at: { type: "string", description: "Installation date and time (only after the proposal is accepted)." },
        measurer: { type: "string", description: "Measurer: CRM user id or name with the role measurer (see list_crm_team)." },
        manager: { type: "string", description: "Manager of the project: CRM user id or name (see list_crm_team)." },
        installers: {
          oneOf: [{ type: "array", items: { type: "string" } }, { type: "string" }],
          description: "Installers (ids or names, a list or comma-separated); replaces the crew of the planned services.",
        },
        status: { type: "string", enum: ["new", "consultation_scheduled", "measurement_scheduled"], description: "Only these early steps; later steps are made in the CRM." },
        notes: { type: "string", description: "Replaces the project's notes for the team. An empty string or «none» clears them." },
        note_append: { type: "string", description: "Adds a line to the project's notes for the team." },
        idempotency_key: { type: "string", description: "Optional." },
      },
      required: ["project"],
    },
  },
  {
    name: "add_crm_measurements",
    action: "record_measurements",
    write: true,
    description: "Add measurement rows to a consultation: room name, width and height. Existing rows are not overwritten.",
    inputSchema: {
      type: "object",
      properties: {
        consultation_id: { type: "string" },
        measurements: { type: "array", items: { type: "object" } },
        idempotency_key: { type: "string" },
      },
      required: ["consultation_id", "measurements"],
    },
  },
  {
    name: "add_measurements_from_text",
    action: "draft_crm_measurements",
    write: true,
    description: "Read dictated or typed window sizes and store them as a draft on the project. Confirmed measurements stay until a person confirms the draft in the CRM. The capture switch must be on.",
    inputSchema: {
      type: "object",
      properties: {
        project_id: { type: "string", description: "Project id or number." },
        text: { type: "string", description: "Notes with rooms and sizes such as 36 x 60." },
      },
      required: ["project_id", "text"],
    },
  },
  {
    name: "add_measurements_from_photo",
    action: "draft_crm_measurements",
    write: true,
    description: "Same draft as add_measurements_from_text, when the sizes were read from a photo or sketch. Pass the sizes as text. Confirmed measurements stay until a person confirms the draft. The capture switch must be on.",
    inputSchema: {
      type: "object",
      properties: {
        project_id: { type: "string" },
        text: { type: "string", description: "Sizes read from the photo, such as 36 x 60." },
      },
      required: ["project_id", "text"],
    },
  },
  {
    name: "replace_crm_project_windows",
    action: "replace_crm_project_windows",
    write: true,
    description:
      "Replace the measured windows of an existing project with a list of glass sizes in inches, each row with its room. " +
      "The rooms in the list become the project's rooms: a room with the same name keeps its id, a room not in the list is removed, and a glass of the same size keeps its film, photos and proposal choices. " +
      "Use dry_run: true first to see the current windows and the totals before and after, without writing. The old windows are kept in the project history. " +
      "Refused once the proposal is accepted and for archived projects. Cannot delete projects, set prices, record payments or message the client.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project id or its number R-… (see find_crm_projects)." },
        windows: {
          type: "array",
          maxItems: 200,
          description: "All glass sizes of the project after the change, one row per size, in order.",
          items: {
            type: "object",
            properties: {
              room: { type: "string", description: "Room name, e.g. «Гостиная». The same name as an existing room keeps that room. Default «Окна»." },
              width_in: { type: "number", description: "Glass width in inches, e.g. 30." },
              height_in: { type: "number", description: "Glass height in inches, e.g. 50." },
              qty: { type: "integer", description: "How many glasses of this size. Default 1." },
              name: { type: "string", description: "Optional label, e.g. «Окно 1»." },
              type: { type: "string", description: "Optional CRM window type, e.g. picture, sliding_door. Default picture (one pane)." },
            },
            required: ["width_in", "height_in"],
          },
        },
        verified: { type: "boolean", description: "Mark the sizes as measured on site. Default true." },
        dry_run: { type: "boolean", description: "Only show the current windows and what would change; write nothing." },
        idempotency_key: { type: "string", description: "Optional." },
      },
      required: ["project"],
    },
  },
  {
    name: "edit_crm_project_window",
    action: "edit_crm_project_window",
    write: true,
    description:
      "Change one window of a project, as a manager does on the card: op add puts a new window in a room (a new room is made if needed), " +
      "op change sets its size, count, type, name, side, film or moves it to another room, op remove takes it out (it stays saved in the project). " +
      "Sizes in inches. dry_run: true shows the result without writing. Refused once the proposal is accepted and for archived projects.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project id or its number R-… (see find_crm_projects)." },
        op: { type: "string", enum: ["add", "change", "remove"], description: "add, change or remove." },
        window: { type: "string", description: "For change and remove: the window's id or name (replace_crm_project_windows with dry_run lists them)." },
        room: { type: "string", description: "For add: the room to put it in. For change: the room to move it to." },
        width_in: { type: "number", description: "Glass width in inches." },
        height_in: { type: "number", description: "Glass height in inches." },
        qty: { type: "integer", description: "How many glasses of this size." },
        name: { type: "string", description: "Window label, e.g. «Окно 3»." },
        type: { type: "string", description: "CRM window type, e.g. picture, sliding_door. Default picture for a new window." },
        side: { type: "string", enum: ["in", "out"], description: "Film inside or outside." },
        film: { type: "string", description: "A CRM catalog film: its id or brand and model." },
        verified: { type: "boolean", description: "Mark the size as measured on site. Default true for a new window." },
        dry_run: { type: "boolean", description: "Show the result; write nothing." },
        idempotency_key: { type: "string", description: "Optional." },
      },
      required: ["project", "op"],
    },
  },
  {
    name: "set_crm_project_film",
    action: "set_crm_project_film",
    write: true,
    description:
      "Put a film from the CRM catalog on a project's windows: the whole project (it also becomes the project's film), one room, or listed windows. " +
      "Only films in the catalog that are not archived. As in the CRM card, a film of another direction moves the windows to that direction, under its service that sells the film and at that service's price per sq ft; " +
      "with no such service the call is refused and nothing changes. dry_run: true shows what would change. Refused once the proposal is accepted.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project id or its number R-…." },
        film: { type: "string", description: "Catalog film id, or its brand and model, e.g. «Rolan PRO SP-05»." },
        room: { type: "string", description: "Only this room." },
        windows: { type: "array", maxItems: 200, items: { type: "string" }, description: "Only these windows (ids or names)." },
        dry_run: { type: "boolean", description: "Show what would change; write nothing." },
        idempotency_key: { type: "string", description: "Optional." },
      },
      required: ["project", "film"],
    },
  },
  {
    name: "create_crm_proposal",
    action: "create_crm_proposal",
    write: true,
    description:
      "Prepare a commercial proposal (КП) draft for a project from its windows, as the CRM's КП screen does: a new version after the last one. " +
      "Choose rooms and windows to leave out, the film for all or for single windows, payment (deposit_10, deposit_50, full, custom with custom_deposit, after_completion, financing), " +
      "hide_sizes and how many days it is valid. Prices come from the CRM catalog; no manual prices or discounts. Nothing is sent to the client: publish_crm_proposal then publishes the draft and gives the client link.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project id or its number R-…." },
        exclude_rooms: { type: "array", items: { type: "string" }, description: "Rooms (names or ids) left out of the КП." },
        exclude_windows: { type: "array", items: { type: "string" }, description: "Windows (names or ids) left out of the КП." },
        include_rooms: { type: "array", items: { type: "string" }, description: "Rooms put back in." },
        include_windows: { type: "array", items: { type: "string" }, description: "Windows put back in." },
        film: { type: "string", description: "Catalog film for every window in the КП (id or brand and model)." },
        window_films: {
          type: "array",
          maxItems: 200,
          description: "Film for single windows.",
          items: { type: "object", properties: { window: { type: "string" }, film: { type: "string" } }, required: ["window", "film"] },
        },
        payment: { type: "string", enum: ["deposit_10", "deposit_50", "full", "custom", "after_completion", "financing"], description: "How the client pays." },
        custom_deposit: { type: "number", description: "Deposit in dollars for payment custom." },
        hide_sizes: { type: "boolean", description: "Hide window sizes in the КП." },
        expires_days: { type: "integer", description: "Days the КП is valid, 1–90. Default 14." },
        dry_run: { type: "boolean", description: "Show the КП draft; write nothing." },
        idempotency_key: { type: "string", description: "Optional." },
      },
      required: ["project"],
    },
  },
  {
    name: "update_crm_proposal",
    action: "update_crm_proposal",
    write: true,
    description:
      "Change the project's latest КП draft with the same fields as create_crm_proposal. Refused once the client has it (sent, viewed or signed): then create_crm_proposal makes a new version. Nothing is sent to the client.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project id or its number R-…." },
        exclude_rooms: { type: "array", items: { type: "string" }, description: "Rooms left out of the КП." },
        exclude_windows: { type: "array", items: { type: "string" }, description: "Windows left out of the КП." },
        include_rooms: { type: "array", items: { type: "string" }, description: "Rooms put back in." },
        include_windows: { type: "array", items: { type: "string" }, description: "Windows put back in." },
        film: { type: "string", description: "Catalog film for every window in the КП." },
        window_films: {
          type: "array",
          maxItems: 200,
          description: "Film for single windows.",
          items: { type: "object", properties: { window: { type: "string" }, film: { type: "string" } }, required: ["window", "film"] },
        },
        payment: { type: "string", enum: ["deposit_10", "deposit_50", "full", "custom", "after_completion", "financing"], description: "How the client pays." },
        custom_deposit: { type: "number", description: "Deposit in dollars for payment custom." },
        hide_sizes: { type: "boolean", description: "Hide window sizes in the КП." },
        expires_days: { type: "integer", description: "Days the КП is valid from now, 1–90." },
        dry_run: { type: "boolean", description: "Show the change; write nothing." },
        idempotency_key: { type: "string", description: "Optional." },
      },
      required: ["project"],
    },
  },
  {
    name: "publish_crm_proposal",
    action: "publish_crm_proposal",
    write: true,
    repeatable: true,
    description:
      "Publish the project's current КП and get the client link, the same way the CRM's «Собрать КП» button does: same checks, same total, same history. Sends NOTHING to the client: no letter, no SMS; the owner passes the link on himself. Call with dry_run first: it shows the total, films, windows, whether sizes are shown, and what is missing. If the calculation is not confirmed in the CRM yet, expected_total must equal the shown total; that confirms it. A КП published before is not published again: its link is returned. Prices are never changed here.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project id or its number R-…." },
        dry_run: { type: "boolean", description: "Show what the client would get; write nothing." },
        expected_total: { type: "number", description: "The total in dollars from dry_run. Another total stops the publishing; needed when the calculation is not confirmed yet." },
        republish: { type: "boolean", description: "Put later changes on the same link. Only for a КП the client has not been sent or opened; otherwise make a new version." },
        client_id: { type: "string", description: "Client card to use when the answer was client_identity_conflict." },
        idempotency_key: { type: "string", description: "Optional." },
      },
      required: ["project"],
    },
  },
  {
    name: "add_stock_receipt",
    action: "add_stock_receipt",
    write: true,
    description:
      "Receive a supplier's invoice into the CRM warehouse, the same way «Склад → Принять рулон» does: each roll gets its own code (RP-YYMM-NNNN), a stock movement and a purchase receipt in Finance; a film not in the catalog and a supplier not in the list are added. Tax, fees and shipping are spread over the rolls by price, so the rolls carry the total paid. The same supplier + invoice number is received only once. Owner's key only. Pays nothing and changes no prices.",
    inputSchema: {
      type: "object",
      properties: {
        supplier: { type: "string", description: "Supplier, e.g. Nexfil." },
        invoice_number: { type: "string", description: "Supplier's invoice number, e.g. NL261217-D." },
        date: { type: "string", description: "Date received, YYYY-MM-DD. Default today." },
        lines: {
          type: "array",
          minItems: 1,
          maxItems: 50,
          items: {
            type: "object",
            properties: {
              film: { type: "string", description: "Film's full name, e.g. «Elegance 20%»." },
              brand: { type: "string", description: "Brand. Default: the supplier." },
              short_name: { type: "string", description: "Optional short model code." },
              category: { type: "string", enum: ["solar", "smart", "protective", "decorative", "privacy"], description: "Film category (safety film = protective)." },
              width_in: { type: "number", description: "Roll width in inches, e.g. 60." },
              width_mm: { type: "number", description: "Or width in mm, e.g. 1524." },
              length_ft: { type: "number", description: "Roll length in feet, e.g. 100." },
              length_m: { type: "number", description: "Or length in meters." },
              rolls: { type: "integer", minimum: 1, maximum: 50, description: "Number of equal rolls. Default 1." },
              unit_price: { type: "number", description: "Price of one roll before tax and fees." },
              lot: { type: "string", description: "Optional lot / batch." },
            },
            required: ["film", "category", "unit_price"],
          },
        },
        tax: { type: "number", description: "Sales tax of the invoice." },
        fee: { type: "number", description: "Card / processing fee of the invoice." },
        shipping: { type: "number", description: "Shipping of the invoice." },
        total: { type: "number", description: "Invoice total, checked against the lines + tax + fee + shipping." },
        idempotency_key: { type: "string", description: "Optional." },
      },
      required: ["supplier", "invoice_number", "lines"],
    },
  },
  {
    name: "add_cold_prospects",
    action: "upsert_cold_prospects",
    write: true,
    description:
      "Add companies to the cold-call base, up to 500 per call, with the same rule as the CRM's CSV upload: a company already in the base (same phone, or same name and city) is not duplicated, only its empty fields are filled. Never changes status, calls, tags or who it is assigned to. Safe to repeat.",
    inputSchema: {
      type: "object",
      properties: {
        companies: { type: "array", minItems: 1, maxItems: 500, items: COLD_COMPANY },
        assigned_to: { type: "string", description: "Optional CRM user id to assign new companies to. Empty = shared base." },
        idempotency_key: { type: "string", description: "Optional. Same key + same companies = same result, no second write." },
      },
      required: ["companies"],
    },
  },
];

export function toolsFor(allowWrites: boolean) {
  return MCP_TOOLS.filter((tool) => allowWrites || !tool.write);
}

export function mcpToolListing(allowWrites: boolean) {
  return toolsFor(allowWrites).map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    annotations: {
      readOnlyHint: !tool.write,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  }));
}
