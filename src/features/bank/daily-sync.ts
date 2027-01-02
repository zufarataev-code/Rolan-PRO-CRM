import { prisma } from "@/lib/db";
import { getPlaidSettingsSummary, syncBankConnection } from "./service";

const hour = 3600000;
const owner = globalThis as typeof globalThis & { bankReadTimer?: ReturnType<typeof setInterval>; bankReading?: boolean };

// Never initiate a payment. Use the feed's own cursor, and do not advance on failure.
export async function readStaleConnections(now = new Date()) {
  const settings = await getPlaidSettingsSummary();
  if (!settings.configured || settings.environment !== "production") return;
  const stale = { environment: settings.environment, status: { in: ["active","error"] },
    OR: [{ last_synced_at: null }, { last_synced_at: { lt: new Date(now.getTime() - 23 * hour) } }] };
  const rows = await prisma.bankConnection.findMany({ where: stale, select: { connection_id: true } });
  for (const row of rows) {
    try {
      await prisma.$transaction(async tx => {
        const [lock] = await tx.$queryRaw<{ held: boolean }[]>`SELECT pg_try_advisory_xact_lock(hashtext(${"bank-read:" + row.connection_id})) AS held`;
        if (!lock?.held || !await tx.bankConnection.count({where:{...stale, connection_id:row.connection_id}})) return;
        await syncBankConnection(row.connection_id);
      }, { timeout: 120000 });
    } catch {
      console.warn("[bank] sync failed, will retry on next hourly check");
    }
  }
}

export function startBankReadScheduler() {
  if (owner.bankReadTimer || process.env.NODE_ENV !== "production" || process.env.NEXT_PHASE === "phase-production-build") return;
  const run = () => {
    if (owner.bankReading) return;
    owner.bankReading = true;
    void readStaleConnections().catch(() => console.warn("[bank] daily feed unavailable")).finally(() => { owner.bankReading = false; });
  };
  owner.bankReadTimer = setInterval(run, hour);
  owner.bankReadTimer.unref?.();
  setTimeout(run, 90000).unref?.();
}
