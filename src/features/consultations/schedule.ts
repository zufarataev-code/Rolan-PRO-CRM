type ScheduleItem = {
  manager_notes: string | null;
  title: string;
  lead: { lead_id: string; lead_code: string | null; name: string } | null;
  deal: unknown;
  client: { client_id: string; client_code: string | null; name: string; phone: string | null } | null;
  survey: unknown;
};

/** «Smart film $25 за кв. фут» → «Smart film»: a colleague's price never travels with the schedule. */
function withoutPrice(text: string) {
  return text
    .replace(/\s*[(\[][^)\]]*\$\s?\d[^)\]]*[)\]]/g, "")
    .replace(/\s*[-–—·,:]?\s*\$\s?\d[^·;()]*/g, "")
    .trim();
}

/**
 * Another manager's consultation in the calendar: when, whom, where, which service and who is busy.
 * His notes, the client's phone, the deal and the survey stay with him; `leadOpens` keeps the lead's id
 * only when the leads page would open it for this viewer.
 */
export function colleagueConsultation<T extends ScheduleItem>(item: T, leadOpens: boolean): T {
  const service = item.manager_notes?.match(/^Service:\s*(.+)$/im)?.[1] ?? "";
  const cleaned = withoutPrice(service);
  return {
    ...item,
    title: withoutPrice(item.title),
    manager_notes: cleaned ? `Service: ${cleaned}` : null,
    lead: item.lead && { ...item.lead, lead_id: leadOpens ? item.lead.lead_id : "" },
    deal: null,
    client: item.client && { ...item.client, phone: null },
    survey: null,
  };
}
