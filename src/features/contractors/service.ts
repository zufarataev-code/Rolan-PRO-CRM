import type { Contractor } from "@prisma/client";

import { prisma } from "@/lib/db";
import { ROLE_CODES } from "@/lib/auth/constants";
import { contractorLastRate } from "@/features/contractors/analytics";
import type { ContractorInput, ContractorRow } from "@/features/contractors/model";

/** Owner and managers read and keep the directory; it holds no money and no client data. */
export const CONTRACTOR_ROLES = [ROLE_CODES.OWNER, ROLE_CODES.MANAGER] as const;

/** A pasted list is capped so one paste cannot flood the table. */
export const CONTRACTOR_BULK_LIMIT = 200;

export function contractorRow(record: Contractor): ContractorRow {
  return {
    id: record.contractor_id,
    name: record.name,
    company: record.company,
    trades: record.trades ?? [],
    phone: record.phone,
    email: record.email,
    area: record.area,
    source: record.source,
    notes: record.notes,
    verified: record.verified,
    active: record.active,
    lastRate: null,
    createdAt: record.created_at.toISOString(),
    updatedAt: record.updated_at.toISOString(),
  };
}

/** Only the directory's own fields reach the database, whatever else the object carries. */
function fields(item: ContractorInput) {
  const { name, company, trades, phone, email, area, source, notes, verified, active } = item;
  return { name, company, trades, phone, email, area, source, notes, verified, active };
}

export async function getContractor(id: string) {
  const record = await prisma.contractor.findUnique({ where: { contractor_id: id } });
  return record ? contractorRow(record) : null;
}

export async function listContractors() {
  const records = await prisma.contractor.findMany({ orderBy: [{ verified: "desc" }, { created_at: "desc" }], take: 2000 });
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } });
  const payload = workspace?.payload && typeof workspace.payload === "object" && !Array.isArray(workspace.payload) ? (workspace.payload as { orders?: unknown }) : null;
  return records.map((record) => {
    const row = contractorRow(record);
    return { ...row, lastRate: contractorLastRate(payload?.orders, row) };
  });
}

export async function createContractors(userId: string, items: ContractorInput[]) {
  const created: ContractorRow[] = [];
  await prisma.$transaction(async (tx) => {
    for (const item of items) {
      created.push(contractorRow(await tx.contractor.create({ data: { ...fields(item), created_by: userId } })));
    }
  });
  return created;
}

export async function updateContractor(id: string, item: ContractorInput) {
  const found = await prisma.contractor.findUnique({ where: { contractor_id: id }, select: { contractor_id: true } });
  if (!found) return null;
  return contractorRow(await prisma.contractor.update({ where: { contractor_id: id }, data: fields(item) }));
}

export async function deleteContractor(id: string) {
  const result = await prisma.contractor.deleteMany({ where: { contractor_id: id } });
  return result.count > 0;
}
