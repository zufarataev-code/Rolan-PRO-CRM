/** Client cabinet and serviced buildings. Stored on the existing CRM workspace, not a second database. */

export type Row = Record<string, unknown>;

export type CabinetEligible = "regular_or_b2b" | "regular" | "b2b" | "all";

export type ClientCabinetSettings = {
  /** Ships OFF. The owner turns the public cabinet on in Settings. */
  enabled: boolean;
  linkHours: number;
  codeMinutes: number;
  codeLength: number;
  eligible: CabinetEligible;
};

export type CabinetContact = {
  id: string;
  name: string;
  role: string;
  phone: string;
  email: string;
};

export type BonusEntry = {
  id: string;
  at: string;
  kind: "accrued" | "paid";
  amount: number;
  note: string;
  by: string;
};

export type BuildingType = "business_center" | "residential";

export type ServicedBuilding = {
  id: string;
  name: string;
  type: BuildingType;
  address: string;
  managerClientId: string;
  exclusive: boolean;
  contractFrom: string;
  contractTo: string;
  units: string[];
  notes: string;
  createdAt: string;
  updatedAt: string;
};

export type CabinetPhoto = { url: string; label: string };

export type CabinetWorkItem = {
  id: string;
  number: string;
  object: string;
  unit: string;
  buildingName: string;
  date: string;
  services: string;
  sqft: number;
  photos: CabinetPhoto[];
  actSigned: boolean;
  actLabel: string;
};

export type CabinetPayment = { amount: number; date: string; method: string };

export type CabinetOrderItem = {
  id: string;
  number: string;
  status: string;
  statusLabel: string;
  amount: number;
  paid: number;
  balance: number;
  address: string;
  proposalUrl: string;
  proposalStatus: string;
  payments: CabinetPayment[];
};

export type CabinetBonusView = {
  accrued: number;
  paid: number;
  balance: number;
  referralCode: string;
  invited: number;
  entries: Array<{ at: string; kind: "accrued" | "paid"; amount: number; note: string }>;
};

export type ClientCabinetView = {
  clientId: string;
  name: string;
  accountLabel: string;
  relationshipLabel: string;
  contacts: CabinetContact[];
  objects: Array<{ label: string; address: string }>;
  timeline: CabinetWorkItem[];
  orders: CabinetOrderItem[];
  bonuses: CabinetBonusView;
};

export const CABINET_COOKIE = "rolanpro_cabinet";

export const STATUS_EN: Record<string, string> = {
  new: "New",
  consultation_scheduled: "Consultation scheduled",
  measurement_scheduled: "Measurement scheduled",
  measurement_done: "Measurement done",
  proposal_sent: "Proposal sent",
  proposal_accepted: "Proposal accepted",
  installation_scheduled: "Installation scheduled",
  installation_done: "Installation done",
  payment_received: "Payment received",
  act_signed: "Act signed",
  completed: "Completed",
  review_received: "Completed",
  cancelled: "Cancelled",
  lost: "Closed",
};
