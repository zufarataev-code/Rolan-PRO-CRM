import { Prisma } from "@prisma/client";

import { protectedPaymentInstructions } from "@/features/payments/public-options";
import { prisma } from "@/lib/db";

import { applyClientActSignature, publicActFromPayload, type ActSignError, type ActSignInput, type PublicAct } from "./client-act-core";

export type { ActSignError, ActSignInput, PublicAct } from "./client-act-core";

type Row = Record<string, any>;

export type PublicActWithPayment = PublicAct & {
  /** How to pay the balance, shown once the act is signed and something is due. */
  payment: { zelle_recipient: string | null; bank_transfer_instructions: string | null } | null;
};

async function withPayment(act: PublicAct): Promise<PublicActWithPayment> {
  const payment = act.state === "signed" && (act.due ?? 0) > 0 ? await protectedPaymentInstructions() : null;
  return { ...act, payment };
}

/** undefined: no such project. */
export async function getActForOrder(orderId: string): Promise<PublicActWithPayment | undefined> {
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } });
  const act = workspace ? publicActFromPayload(workspace.payload as Row, orderId) : null;
  return act ? withPayment(act) : undefined;
}

/** The client's signature, written into the project in one locked step. */
export async function signActForOrder(orderId: string, input: ActSignInput): Promise<ActSignError | PublicActWithPayment> {
  const result = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ payload: Prisma.JsonValue }>>(
      Prisma.sql`SELECT payload FROM legacy_workspaces WHERE workspace_id = 'primary' FOR UPDATE`,
    );
    if (!rows[0]) return "not_found" as const;
    const payload = structuredClone(rows[0].payload) as Row;
    const signed = applyClientActSignature(payload, orderId, input);
    if (typeof signed === "string") return signed;
    await tx.legacyWorkspace.update({
      where: { workspace_id: "primary" },
      data: { payload: payload as Prisma.InputJsonValue, revision: { increment: 1 } },
    });
    return signed;
  }, { maxWait: 5_000, timeout: 20_000 });
  return typeof result === "string" ? result : withPayment(result);
}
