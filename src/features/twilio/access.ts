import { ROLE_CODES } from "@/lib/auth/constants";

/**
 * Owner, 2026-12-11 (CRM review, step 1): the history of SMS and WhatsApp with clients, and the
 * files clients sent there, are read by the people who talk to clients — owner, managers and the
 * measurer. An installer does not read them. Sending stays open to every employee: a status change
 * made by an installer sends the team's own SMS notifications from that installer's browser.
 */
export const CLIENT_MESSAGE_READER_ROLES = [ROLE_CODES.OWNER, ROLE_CODES.MANAGER, ROLE_CODES.CONSULTANT] as const;
