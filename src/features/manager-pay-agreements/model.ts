import { createHash } from "node:crypto";

export const validMonth = (v: string) => /^20\d\d-(0[1-9]|1[0-2])$/.test(v);
export const validId = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export const normalizedName = (v: string) => v.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
export type AgreementVersion = {
  subjectId: string; effectiveMonth: string; legalName: string; jurisdiction: string;
  relationship: string; document: string;
};
/** Hash the exact canonical, immutable version, including its intended recipient. */
export function agreementDigest(v: AgreementVersion) {
  return createHash("sha256").update(JSON.stringify([v.subjectId, v.effectiveMonth, v.legalName, v.jurisdiction, v.relationship, v.document])).digest("hex");
}
export function parseAgreement(raw: Record<string, unknown>): AgreementVersion | null {
  const read = (key: string) => typeof raw[key] === "string" ? raw[key].trim() : "";
  const v = {subjectId:read("subjectId"),effectiveMonth:read("effectiveMonth"),legalName:read("legalName"),
    jurisdiction:read("jurisdiction"),relationship:read("relationship"),document:read("document")};
  if (!validId(v.subjectId) || !validMonth(v.effectiveMonth) || v.legalName.length < 3 || v.legalName.length > 160 ||
      v.jurisdiction.length < 3 || v.jurisdiction.length > 160 || v.relationship.length < 3 || v.relationship.length > 160 ||
      v.document.length < 100 || v.document.length > 20000) return null;
  return v;
}
