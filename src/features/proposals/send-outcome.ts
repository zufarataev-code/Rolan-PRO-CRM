import { clientSendAtLabel } from "@/features/client-hours/core";
import { PROPOSAL_STATUSES } from "@/features/proposals/api";

/**
 * UI stage 1 review r4: what POST /send may do with a proposal in a given status.
 * - "locked": approved by the manager — /send keeps answering 409 proposal_locked (unchanged contract).
 * - "resend_link": the client already signed — the link goes out again, the status and the
 *   signature stay (no «sent» over «agreement_signed», so /pay never gets 409 afterwards).
 * - "send": a first send or a resend of an unsigned KP — the status becomes «sent».
 */
export type ProposalSendMode = "locked" | "resend_link" | "send";

export function proposalSendMode(status: string): ProposalSendMode {
  // Owner, 2026-12-18: the manager accepted the КП for the client and could not send it again. An approved
  // КП gets its link again like a signed one: the status, the approval and the pipeline stay as they are.
  if (status === PROPOSAL_STATUSES.APPROVED) return "resend_link";
  // Owner, 2026-12-18: an annulled КП is not sent again — prices may have changed, the manager makes a new one.
  if (status === PROPOSAL_STATUSES.EXPIRED) return "locked";
  // Owner, 2026-12-18: the client picked another option of this project — this one is closed.
  if (status === PROPOSAL_STATUSES.SUPERSEDED) return "locked";
  if (status === PROPOSAL_STATUSES.AGREEMENT_SIGNED) return "resend_link";
  return "send";
}

/** Statuses /send never writes «sent» over (also guards a signature made while the message was going out). */
export const PROPOSAL_SEND_PROTECTED_STATUSES: string[] = [PROPOSAL_STATUSES.AGREEMENT_SIGNED, PROPOSAL_STATUSES.APPROVED, PROPOSAL_STATUSES.EXPIRED, PROPOSAL_STATUSES.SUPERSEDED];

export type ProposalSendChannel = {
  channel: "email" | "whatsapp" | "sms";
  to: string;
  ok: boolean;
  id?: string | null;
  error?: string;
  /** Owner, 2026-12-17: written outside client hours — waits in the queue and goes at this time. */
  scheduledAt?: string | null;
};

const CHANNEL_LABELS: Record<ProposalSendChannel["channel"], string> = {
  email: "email",
  whatsapp: "WhatsApp",
  sms: "SMS",
};

/**
 * Review r4: the confirmation names only the channels that really delivered (never «corporate
 * email» when the email failed and only WhatsApp/SMS went out), and those that failed.
 */
export function describeProposalSendChannels(channels: ProposalSendChannel[], now = new Date()) {
  const delivered = channels.filter((item) => item.ok);
  const deliveredKinds = new Set(delivered.map((item) => item.channel));
  const failed = [...new Set(channels.filter((item) => !item.ok && !deliveredKinds.has(item.channel)).map((item) => item.channel))];
  const deliveredLabel = delivered
    .map((item) => `${CHANNEL_LABELS[item.channel]} (${item.to})${item.scheduledAt ? ` — уйдёт ${clientSendAtLabel(new Date(item.scheduledAt), now)}` : ""}`)
    .join(" + ");
  const failedLabel = failed.map((channel) => CHANNEL_LABELS[channel]).join(", ");
  return {
    delivered: delivered.map((item) => ({ channel: item.channel, to: item.to, ...(item.scheduledAt ? { scheduled_at: item.scheduledAt } : {}) })),
    failed,
    summary: `${deliveredLabel || "никуда"}${failedLabel ? ` (не ушло: ${failedLabel})` : ""}`,
  };
}
