/** Lead nurture is for a lead that is not a project yet. Creating a project stops it. Nothing is sent from here. */

export type LeadCadenceLead = {
  id: string;
  status?: string | null;
  projectId?: string | null;
  receivedAt?: string | null;
};

export function leadCadenceStopped(lead: LeadCadenceLead): boolean {
  return Boolean(lead.projectId) || lead.status === "converted" || lead.status === "won";
}

export function leadNurtureDue(lead: LeadCadenceLead, now = Date.now()): string | null {
  if (leadCadenceStopped(lead)) return null;
  const at = Date.parse(lead.receivedAt || "");
  if (!Number.isFinite(at)) return null;
  const days = Math.floor((now - at) / 86_400_000);
  if (days >= 7) return "day 7";
  if (days >= 3) return "day 3";
  if (days >= 1) return "day 1";
  return null;
}
