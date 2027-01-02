/** Read models of the new interface. They are produced by the CRM's own code (private/legacy/crm-shell-models.js). */

export type CrmShellUser = { id: string; name: string; role: "owner" | "manager" | "installer" | "measurer"; roleLabel: string };

export type CrmProjectCard = {
  stageCode?: string;
  workDone?: boolean;
  measured?: boolean;
  externalReview?: boolean;
  id: string;
  number: string;
  client: string;
  address: string;
  miles?: number;
  status: string;
  sum: number;
  paid: number;
  debt: number;
  urgency: string;
  /** How long the project has been open. Leads are not on this board. */
  sla?: string;
  sourceTag?: { code: string; label: string; color: string; detail?: string | null } | null;
  /** Calendar/Kanban paint metadata only. */
  markerDirections?: string[];
  markerWorkKinds?: string[];
  accent: { label: string; color: string } | null;
  next: string;
  /** The working CRM's key of the next step, when it has one (add_services opens the service picker). */
  nextKey?: string;
  installationAt: string;
  /** The booked measurement (ISO); the period filter counts it with the day the project was made. */
  measurementAt?: string;
  /** When the project was made (ISO); the period filter of the projects list reads it. */
  createdAt?: string;
  services: number;
  servicesDone: number;
  tags?: Array<{ label: string; color: string }>;
  tagIds?: string[];
  /** Present on the main-screen priority rows. */
  manager?: string;
  managerId?: string;
  /** Owner only: margin percent from the working economics, or null when it cannot be read. */
  marginPct?: number | null;
  /** «Закрыт без замера»: counted from the sizes the manager typed, no measurer on site (Owner, 2026-12-17). */
  withoutMeasure?: boolean;
  /** What the manager skipped: «услуга», «почта», «адрес», «телефон». A mark, not a block (Owner, 2026-12-22). */
  missing?: string[];
  /** Material tracker on the kanban card: stage, ETA and neon progress. */
  material?: { stage: string; eta: string; progress: number; late: boolean } | null;
  /** Film on its way (Owner, 2026-12-28): the state and the day, never the supplier or the number. */
  delivery?: { title: string; day: string; tone: CrmDeliveryTone } | null;
  /** Active staff notes already stored on the project timeline. */
  notesCount?: number;
  notesPreview?: string;
};

export type CrmDeliveryTone = "good" | "plain" | "warn" | "bad";

export type CrmMaterialWaitRow = {
  delivery?: { title: string; day: string; note: string; tone: CrmDeliveryTone } | null;
  id: string;
  number: string;
  client: string;
  stage: string;
  eta: string;
  daysLate: number;
  late: boolean;
  progress: number;
  installAt: string;
};

export type CrmMaterialsWait = { user: CrmShellUser; enabled: boolean; rows: CrmMaterialWaitRow[] };

/** Orders closed without a measurement beside the measured ones; a percent is null when there is nothing to count. */
export type CrmWithoutMeasureStats = {
  count: number;
  sum: number;
  agreed: number;
  agreedSum: number;
  conversionPct: number | null;
  measuredCount: number;
  measuredConversionPct: number | null;
};

/** A client's tag of the shared list: «Не дозвонился», «Думает», «Дорого»… */
export type CrmProjectTag = { id: string; label: string; color: string };

export type CrmDirectionMargin = { key: string; title: string; count: number; revenue: number; film: number; installers: number; manager: number; otherDirect: number; direct: number; gross: number; marginPct: number | null; incomplete: number };

export type ServiceJob = { id:string; number:string; day:string; direction:string; service:string; revenue:number; direct:number; manager:number; gross:number };
export type CrmOverview = {
  user: CrmShellUser;
  activeCount: number;
  activeRevenue: number;
  activePaid: number;
  awaiting: number;
  reachedCount: number;
  lineTotal: number;
  lineDone: number;
  paidPct: number;
  reachedPct: number;
  linePct: number;
  awaitingPct: number;
  directions: { title: string; sum: number; color: string }[];
  funnel: { id: string; title: string; color: string; count: number; sum: number }[];
  month: { revenue: number; paid: number; created: number; clients: number; bars: { label: string; value: number }[] };
  /** Who owes by the one rule (orderClientOwes): finished installs first, then the largest debt. */
  owed?: { id: string; number: string; client: string; status: string; sum: number; paid: number; debt: number; done: boolean }[];
  owedTotal?: number;
  owedCount?: number;
  balances?: CrmBalances;
  payrollBreakdown?: CrmMoney["payroll"] | null;
  urgent?: { rows: CrmUrgentRow[]; proposalsWaiting: number };
  newLeads?: CrmNewLeads | null;
  /** Owner only: to pay this week, the same figure as «Зарплата». */
  payrollDue?: number | null;
  /** Owner only: money on the company's accounts. */
  bank?: Pick<CrmBankMoney, "connected" | "test" | "cash" | "availableCash" | "syncedAt"> & { needsLogin: boolean; balanceDates?: { institution: string; mask: string | null; updatedAt: string | null; needsLogin: boolean }[]; advertisingByDay?: Record<string, number> } | null;
  /** Owner only. Null for a manager. Numbers are omitted when the working CRM cannot count them. */
  ownerDesk?: { stockValue: number | null; team: number | null; marginPct: number | null } | null;
  attention: CrmProjectCard[];
  installs: { id: string; number: string; client: string; at: string; crew: string[]; address?: string }[];
  missedKp?: CrmMissedRow[];
  ownerHome?: CrmOwnerHome | null;
  periodPulse?: {
    period: "day" | "week" | "month" | "quarter" | "year" | "all";
    shift: number;
    start: string;
    end: string;
    weekStarts: "monday";
    timeZone: string;
    rows: { key: string; label: string; revenue: number; received: number; installs: number; works: number; payroll: number; costs: number; net: number; marginPct: number; advertisingAllocated?: number; advertisingCash?: number; projectFilm?: number; projectInstallers?: number; projectManager?: number; projectOtherDirect?: number }[];
    totals: { revenue: number; received: number; installs: number; works: number; payroll: number; payrollToPay: number; costs: number; net: number; marginPct: number };
    directionMargins?: CrmDirectionMargin[];
  serviceJobs?: ServiceJob[];
    conversion?: { measured: number; proposed: number; paid: number; paidSum: number };
    salesLifecycle?: CrmSalesLifecycle | null;
  } | null;
  fixedPulse?: {
    monthly: number;
    contribution: number;
    revenue: number;
    covered: number;
    pct: number;
    reached: boolean;
    above: number;
    beforeTax: number;
    tax: number;
    net: number;
  } | null;
};

/** One line of «Срочно сегодня»: money for finished work, an install today, a proposal without an answer. */
export type CrmSaleLifecycleRow = { id: string; number: string; client: string; price: number; paid: number; remaining: number; deposit: number | null; depositDay: string | null; completedDay: string | null; reason: string };
export type CrmSaleLifecycleGroup = { count: number; value: number; received: number; deposits: number; remaining: number; rows: CrmSaleLifecycleRow[] };
export type CrmSalesLifecycle = Record<"sold" | "completed" | "notStarted" | "inProgress" | "completedUnpaid" | "completedOutsidePeriod" | "review" | "depositReview" | "fullOnly" | "carryoverNotStarted" | "carryoverInProgress" | "carryoverCompletedUnpaid" | "activePaidReview" | "currentNotStarted" | "currentInProgress" | "currentCompletedUnpaid", CrmSaleLifecycleGroup>;

export type CrmUrgentRow =
  | { kind: "debt"; id: string; number: string; client: string; amount: number; days: number | null }
  | { kind: "install"; id: string; number: string; client: string; at: string; crew: string[] }
  | { kind: "proposal"; id: string; number: string; client: string; amount: number; days: number };

/** Fresh leads nobody has marked a call for. */
export type CrmNewLeads = { count: number; days: number; latest: { id: string; name: string; source: string; at: string }[] };

/** Later the same missed row can carry phone, SMS, email and recording matches. Empty until those feeds exist. */
export type CrmMissedTouch = {
  channel: "phone" | "sms" | "email" | "recording";
  matchedBy: "phone" | "email";
  at: string | null;
};

export type CrmMissedRow = {
  kind: "lead" | "proposal";
  id: string;
  href: string;
  manager: string;
  client: string;
  sum: number | null;
  days: number;
  reason: string;
  phone?: string | null;
  email?: string | null;
  touches: CrmMissedTouch[];
};

export type CrmLeadIntake = {
  today: number;
  week: number;
  month: number;
  sources: { today: CrmLeadSourceRow[]; week: CrmLeadSourceRow[]; month: CrmLeadSourceRow[] };
};

/** Owner home extras. Managers do not receive these. */
export type CrmOwnerHome = {
  leads: CrmLeadIntake | null;
  missed: CrmMissedRow[];
  leadCallSlaHours: number;
  proposalFollowUpDays: number;
};

export type CrmBankMoney = {
  connected: boolean;
  test: boolean;
  cash: number;
  availableCash?: number | null;
  cardDebt: number;
  accounts: { accountId: string; institution: string; name: string; mask: string | null; type: string; current: number | null; available?: number | null; needsLogin: boolean }[];
  syncedAt: string | null;
  /** The first day the bank has operations for. */
  since: string | null;
  spent: CrmMoneyGroup[];
  spentTotal: number;
};
export type CrmMoneyGroup = { code: string; label: string; total: number; count: number };
export type CrmPeriodId = "day" | "week" | "month" | "quarter" | "year" | "all";
/** `last` is the last day of the period, `end` the first day after it. */
export type CrmPeriodView = { period: CrmPeriodId; shift: number; start: string; last: string; end: string };
export type CrmBalances = {
  finished: { count: number; total: number };
  future: { count: number; total: number; received: number; price: number };
  review: { id: string; number: string; client: string; reason: string }[];
};
export type CrmDebtRow = { id: string; number: string; client: string; status: string; sum: number; paid: number; debt: number; source?: string; done: boolean; doneAt: string; installationAt: string };

/** «Деньги»: what we have, who owes, what came, what left, what is due to the team. */
export type CrmMoney = {
  user: CrmShellUser;
  period: CrmPeriodView;
  debt: { balances: CrmBalances; rows: CrmDebtRow[]; total: number; count: number };
  income: { total: number; count: number; methods: { label: string; total: number; count: number }[]; undated: { count: number; total: number } };
  payroll: { people: { id: string; name: string; role: string; accrued: number; carry: number; paid: number; due: number }[]; total: number; start: string; end: string };
  spentInCrm: CrmMoneyGroup[];
  fixedMonthly: number;
  /** Null when the bank part could not be read; the rest of the screen still works. */
  bank: CrmBankMoney | null;
};

export type CrmProfitLine = { key: string; label: string; amount: number; note?: string };
export type CrmProfit = {
  revenue: number;
  lines: CrmProfitLine[];
  left: number;
  leftPct: number | null;
  /** Where advertising and the office came from. */
  source: "bank" | "crm";
  /** Bank spending that is not in the table: already counted in projects, personal, or not sorted yet. */
  outside: { inProjects: number; owner: number; unsorted: number };
};
export type CrmLeadSourceRow = { code: string; label: string; color: string; leads: number; bought: number; sum: number };

/** «Аналитика»: what the company earned in a period. */
export type CrmAnalytics = {
  user: CrmShellUser;
  period: CrmPeriodView;
  projects: number;
  /** Projects whose road is not counted yet: their petrol is not in the costs. */
  noRoad: number;
  revenue: number;
  profit: CrmProfit;
  operating?: ReturnType<typeof import("./owner-home").ownerPeriodCosts>;
  rows: NonNullable<CrmOverview["periodPulse"]>["rows"];
  totals: NonNullable<CrmOverview["periodPulse"]>["totals"];
  managers: { id: string; name: string; count: number; sum: number }[];
  directions: { key: string; title: string; count: number; sum: number }[];
  directionMargins?: CrmDirectionMargin[];
  serviceJobs?: ServiceJob[];
  films: { label: string; area: number }[];
  fixedPulse: CrmOverview["fixedPulse"];
  /** Null when leads could not be read. */
  sources: CrmLeadSourceRow[] | null;
  bankSince: string | null;
};

export type CrmProjectsBoard = {
  user: CrmShellUser;
  columns: { id: string; title: string; color: string; count: number; sum: number; hidden: number; cards: CrmProjectCard[] }[];
  tagList?: CrmProjectTag[];
  withoutMeasure?: CrmWithoutMeasureStats | null;
  /** Counts and the range label of the shared projects filter, when the request asked for one. */
  filter?: {
    unit: string;
    offset: number;
    label: string;
    periodCounts: Record<string, number>;
    stageCounts: Record<string, number>;
    tagCounts: Record<string, number>;
    withoutMeasureCount: number;
  };
};

/** `open`: the working card has a window for this stage that this person may open (schedule, sizes, proposal…). */
export type CrmStage = { state: "done" | "current" | "next" | "skipped"; color: string; label: string; hint: string; open?: boolean };

export type CrmProjectDetails = {
  id: string;
  number: string;
  status: string;
  client: { name: string; phone: string; address: string };
  manager: string;
  measurer: string;
  withoutMeasure?: boolean;
  /** What the manager skipped: «услуга», «почта», «адрес», «телефон». A mark, not a block (Owner, 2026-12-22). */
  missing?: string[];
  canSeeMoney: boolean;
  revenue: number;
  paid: number;
  paidPct: number;
  stagePct: number;
  stageDone: number;
  stageTotal: number;
  workPct: number;
  doneLines: number;
  windowCount: number;
  sizedCount: number;
  sqft: number;
  stages: CrmStage[];
  next: { title: string; sub: string; variant: string } | null;
  urgency: string;
  lines: { key: string; name: string; direction: string; color: string; qty: number; unit: string; price: number; crew: string[]; installationAt: string; status: "planned" | "in_progress" | "done" }[];
  windows: { key: string; roomId: string; room: string; name: string; size: string; sqft: number; film: string; verified: boolean }[];
  photos: { id: string; url: string; roomId: string; marks: { key: string; x: number; y: number }[] }[];
};

export type CrmProjectPage = { user: CrmShellUser; project: CrmProjectDetails | null };

/**
 * A lead's project as the leads screen and its analytics see it: where it stands on the board (funnel column id:
 * lead, consult, measure, proposal, install, payment, done), whether the client ordered (accepted the КП, went to
 * installation or paid) and its money (0 when this person may not see the project's money).
 */
export type CrmLeadLink = {
  projectId: string;
  number: string;
  archived: boolean;
  stage: string;
  ordered: boolean;
  sum: number;
  paid: number;
};

/** Leads that already have a project, by lead id. */
export type CrmLeadLinks = { user: CrmShellUser; links: Record<string, CrmLeadLink> };

export type CrmCalendarEvent = {
  tentative?: boolean;
  id: string;
  kind: "consultation" | "measure" | "install" | "complaint" | "task";
  /** Paint metadata only; not part of the existing work filters. */
  markerDirections?: string[];
  markerWorkKinds?: string[];
  markerWorkColor?: string;
  /** Work type of one service card: film, electric, finish, silicone, other. */
  workKind?: string;
  /** Every work type on the job. A job with several types counts in each installer chip. */
  workKinds?: string[];
  service?: string;
  title: string;
  color: string;
  at: string;
  /** Local day of the event, YYYY-MM-DD, in the viewer's time zone. */
  day: string;
  time: string;
  client: string;
  people: string;
  address: string;
  /** Where the working calendar's map already placed this address; null until it is found. */
  lat: number | null;
  lon: number | null;
  note: string;
  number: string;
  projectId: string;
  /** Funnel column of the project: measure, proposal, install… Empty for a lead visit. */
  stage?: string;
  tagIds?: string[];
  withoutMeasure?: boolean;
  /** Set when the event is a lead consultation that is not a project yet. */
  leadId?: string;
  /** The booked consultation behind a lead event, so a measurer can open it in his own screens. */
  consultationId?: string;
  lead?: boolean;
  /** False when an installer is looking at a teammate's install. */
  mine?: boolean;
  /** Number on the owner/manager map, matching the day card. */
  mapNumber?: number;
};

export type CrmCalendarMap = { lat: number; lon: number; zoom: number; office: string; key: string; mapId?: string; styles?: unknown[] | null };
export type CrmDistrictRow = { name: string; orders: number; revenue: number | null; average: number | null; projectIds: string[] };
export type CrmDistricts = { period: string; showMoney: boolean; rows: CrmDistrictRow[] };

export type CrmCalendar = { user: CrmShellUser; from: string; to: string; today: string; events: CrmCalendarEvent[]; map?: CrmCalendarMap };

export type CrmClientRow = {
  id: string;
  name: string;
  companyType: string;
  representative: string;
  phone: string;
  phoneVerified: boolean;
  email: string;
  address: string;
  b2b: boolean;
  regular: boolean;
  relationship: string;
  source: string;
  referredBy: string;
  projects: number;
  addresses: number;
  /** The client's addresses besides the main one, for the card's map links. */
  otherAddresses?: { label: string; address: string }[];
  revenue: number;
  debt: number;
  portal: boolean;
  lastAt: string;
  /** When the client was added (ISO); the period filter of the clients list reads it. */
  createdAt?: string;
  recent: { id: string; number: string; status: string }[];
  /** Lower-case name, company, person, phone, email and every address, for the search box. */
  search: string;
};

export type CrmClients = { user: CrmShellUser; counts: { all: number; b2c: number; b2b: number; regular: number }; clients: CrmClientRow[] };

export type CrmTaskRow = {
  id: string;
  title: string;
  /** The due day in the viewer's time zone, YYYY-MM-DD; empty when the task has no date. */
  dueKey: string;
  time: string;
  team: string[];
  responsible: string;
  /** The viewer is the one responsible or is on the task's team. */
  mine: boolean;
  client: string;
  clientId: string;
  /** The website/Facebook lead the task is about (PostgreSQL lead id); empty for other tasks. */
  leadId: string;
  /** The project the task is about; `open` — the viewer may open its card. */
  project: CrmProjectRef;
  /** The cold B2B contact the task is about. */
  prospect: { id: string; name: string } | null;
  /** The number to ring from the task: the client's, the lead's or the cold contact's. */
  phone: string;
  /** The task asks to call (title says so, a missed call, a lead's first contact): «Позвонить» comes first. */
  call: boolean;
  notes: string;
  color?: string;
  agent: boolean;
  done: boolean;
  doneAt: string;
};

export type CrmTasks = { user: CrmShellUser; open: CrmTaskRow[]; done: CrmTaskRow[]; doneTotal: number };

/** `open`: the viewer can see this project, so its card can be linked. */
export type CrmProjectRef = { id: string; label: string; open: boolean } | null;

export type CrmInventoryNeed = { id: string; kind: "film" | "supply"; name: string; qty: number; min: number; target: number; unit: string; vendor: string; critical: boolean; draft: string };

export type CrmPurchaseRow = {
  id: string;
  number: string;
  createdAt: string;
  item: string;
  qty: number;
  unit: string;
  project: CrmProjectRef;
  responsible: string;
  vendor: string;
  status: "draft" | "requested" | "approved" | "invoice_received" | "owner_decision" | "paid" | "ordered" | "received" | "cancelled";
  statusLabel: string;
  neededBy: string;
};

export type CrmFilmStock = { id: string; name: string; category: string; categoryLabel: string; rolls: number; lengthM: number; sqft: number; status: "ok" | "reorder" | "critical"; vendor: string };

export type CrmSupplyStock = { id: string; name: string; qty: number; min: number | null; unit: string; location: string; status: "ok" | "low" | "critical" };

export type CrmToolRow = { id: string; name: string; number: string; condition: string; problem: boolean; tone: "ok" | "warn" | "danger"; holder: string };

export type CrmMovementRow = { id: string; at: string; receipt: boolean; item: string; qty: number; unit: string; project: CrmProjectRef; who: string };

export type CrmInventory = {
  user: CrmShellUser;
  kpi: { stockValue: number; needs: number; out: number; active: number };
  needs: CrmInventoryNeed[];
  active: CrmPurchaseRow[];
  purchasesTotal: number;
  film: CrmFilmStock[];
  supplies: CrmSupplyStock[];
  tools: CrmToolRow[];
  movements: CrmMovementRow[];
};
