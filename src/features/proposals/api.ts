import { ROLE_CODES, type RoleCode } from "@/lib/auth/constants";

export const PROPOSAL_MANAGER_ROLES: readonly RoleCode[] = [ROLE_CODES.OWNER, ROLE_CODES.MANAGER];

export const PROPOSAL_STATUSES = {
  DRAFT: "draft",
  SENT: "sent",
  CLIENT_UPDATED: "client_updated",
  AGREEMENT_SIGNED: "agreement_signed",
  APPROVED: "approved",
  // Owner, 2026-12-18: approved but the deposit was not paid within the validity period.
  EXPIRED: "expired",
  // Owner, 2026-12-18: one of several options of a project; the client approved another option.
  SUPERSEDED: "superseded",
} as const;

export const AGREEMENT_STATUSES = {
  PENDING: "pending",
  SIGNED: "signed",
} as const;

export const DEPOSIT_STATUSES = {
  PENDING: "pending",
  PAID: "paid",
} as const;
