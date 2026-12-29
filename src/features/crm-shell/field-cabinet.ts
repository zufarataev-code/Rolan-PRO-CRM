/**
 * Which cabinet a field employee opens. One person may hold both field cards (installer and measurer): the working
 * CRM remembers the card he chose in this cookie. It grants nothing: only a role of the sign-in is ever returned.
 * No imports: the page of the working CRM and the layout of /crm read it.
 */
export const FIELD_CARD_COOKIE = "rp_field_card";

export function fieldCabinet(roles: readonly string[], chosen?: string | null): "installer" | "measurer" | null {
  const installer = roles.includes("INSTALLER");
  const measurer = roles.includes("CONSULTANT");
  if (installer && measurer) return chosen === "measurer" ? "measurer" : "installer";
  return installer ? "installer" : measurer ? "measurer" : null;
}
