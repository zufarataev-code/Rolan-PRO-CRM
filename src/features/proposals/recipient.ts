// Owner, 2026-12-18 (full test run, item 1): a repeat client is matched to the old client card by phone
// or email, and the КП showed that card's old name and old address instead of this project's. The
// proposal keeps who and where it is for (recipient_name, job_address, set on every publish); the client
// card is only the fallback for proposals published before those columns existed.
type RecipientSource = {
  recipient_name?: string | null;
  job_address?: string | null;
  client?: { name?: string | null; service_address?: string | null; billing_address?: string | null } | null;
};

export function proposalRecipientName(proposal: RecipientSource) {
  return proposal.recipient_name?.trim() || proposal.client?.name || "";
}

export function proposalJobAddress(proposal: RecipientSource) {
  return proposal.job_address?.trim() || proposal.client?.service_address || null;
}
