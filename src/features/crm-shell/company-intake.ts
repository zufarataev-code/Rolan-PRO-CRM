/** A link a permanent company uses to type its own details. Stored on the client card. No new table. */

export type CompanyIntakeRecord = { token: string; createdAt: string; submittedAt: string | null };

export type CompanyIntakeInput = {
  companyName?: string;
  companyType?: string;
  legalAddress?: string;
  mailingAddress?: string;
  contactName?: string;
  contactRole?: string;
  siteAddress?: string;
};

const text = (value: unknown) => String(value ?? "").trim();

export function companyIntakeOf(client: Record<string, unknown> | null | undefined): CompanyIntakeRecord | null {
  const intake = client?.companyIntake as Partial<CompanyIntakeRecord> | undefined;
  if (!intake || typeof intake.token !== "string" || !/^[a-f0-9]{48}$/.test(intake.token)) return null;
  return { token: intake.token, createdAt: String(intake.createdAt ?? ""), submittedAt: intake.submittedAt ? String(intake.submittedAt) : null };
}

/** Adds a link only for a permanent company that does not have one yet. */
export function ensureCompanyIntake(record: Record<string, unknown> | null, token: string, now: string) {
  if (!record || record.accountType !== "b2b" || record.relationshipType !== "regular") return record;
  if (!/^[a-f0-9]{48}$/.test(token)) return record;
  if (companyIntakeOf(record)) return record;
  return { ...record, companyIntake: { token, createdAt: now, submittedAt: null } satisfies CompanyIntakeRecord };
}

export function findClientByIntakeToken(clients: Array<Record<string, unknown>> | undefined, token: string) {
  if (!/^[a-f0-9]{48}$/.test(token)) return null;
  return (clients ?? []).find((client) => companyIntakeOf(client)?.token === token) ?? null;
}

/** What the client is allowed to write. Anything else on the card stays as it was. */
export function applyCompanyIntake(client: Record<string, unknown>, input: CompanyIntakeInput, now: string) {
  const companyName = text(input.companyName);
  if (companyName.length < 2) return { client, error: "Укажите название компании" };
  const next: Record<string, unknown> = { ...client, companyName, accountType: "b2b", relationshipType: "regular" };
  const companyType = text(input.companyType);
  if (companyType) next.companyType = companyType;
  const legalAddress = text(input.legalAddress);
  if (legalAddress) next.legalAddress = legalAddress;
  const mailingAddress = text(input.mailingAddress);
  if (mailingAddress) next.mailingAddress = mailingAddress;
  const contactName = text(input.contactName);
  if (contactName) {
    const contacts = Array.isArray(next.contacts) ? [...next.contacts as Array<Record<string, unknown>>] : [];
    contacts.push({ name: contactName, role: text(input.contactRole), decisionMaker: true });
    next.contacts = contacts;
    if (!text(next.contactTitle)) next.contactTitle = text(input.contactRole);
  }
  const siteAddress = text(input.siteAddress);
  if (siteAddress.length > 2) {
    const book = Array.isArray(next.addresses) ? [...next.addresses as Array<Record<string, unknown>>] : [];
    book.push({ id: `addr_${now}`, label: "Объект от клиента", address: siteAddress, street: siteAddress, isPrimary: book.length === 0, createdAt: now });
    next.addresses = book;
  }
  const intake = companyIntakeOf(client);
  next.companyIntake = intake ? { ...intake, submittedAt: now } : client.companyIntake;
  return { client: next, error: null };
}
