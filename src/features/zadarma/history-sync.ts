import {
  ZADARMA_STATS_GAP_MS,
  ZADARMA_STATS_PAGE,
  ZADARMA_SYNC_INTERVAL_MS,
  backfillWindows,
  formatZadarmaDate,
  mergeZadarmaPbxStats,
  recentSyncWindow,
  syncedCallUpdate,
  zadarmaOffsetMinutes,
  type SyncedZadarmaCall,
  type ZadarmaPbxStatRow,
} from "@/features/zadarma/history-sync-core";
import { getZadarmaConfig, zadarmaRequest } from "@/features/zadarma/service";
import { prisma } from "@/lib/db";

export type ZadarmaSyncState = {
  lastSuccessAt: string | null;
  lastError: string;
  /** How far back the older calls are already read in this server's run, or null before the first month. */
  backfilledFrom: string | null;
  backfillDone: boolean;
  running: boolean;
};

type Holder = {
  __rolanproZadarmaSync?: ReturnType<typeof setInterval>;
  __rolanproZadarmaSyncState?: ZadarmaSyncState & { backfillIndex: number; lastStatsAt: number };
};

const holder = globalThis as unknown as Holder;

function state() {
  holder.__rolanproZadarmaSyncState ??= { lastSuccessAt: null, lastError: "", backfilledFrom: null, backfillDone: false, running: false, backfillIndex: 0, lastStatsAt: 0 };
  return holder.__rolanproZadarmaSyncState;
}

/** What the owner's page shows about the reading of Zadarma. */
export function zadarmaSyncState(): ZadarmaSyncState {
  const { lastSuccessAt, lastError, backfilledFrom, backfillDone, running } = state();
  return { lastSuccessAt, lastError, backfilledFrom, backfillDone, running };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Statistics requests keep Zadarma's limit of three a minute, across the whole server process. */
async function statsRequest(params: Record<string, string>) {
  const current = state();
  const wait = current.lastStatsAt + ZADARMA_STATS_GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  current.lastStatsAt = Date.now();
  return zadarmaRequest("/v1/statistics/pbx/", params);
}

// A window is read to its last short page. The cap only stops a runaway loop: 100 pages are 100,000 call legs,
// far past a month of this company's calls, and a window that reaches it is reported and not marked as read.
const ZADARMA_STATS_MAX_PAGES = 100;

async function readWindow(from: Date, to: Date, offset: number) {
  const rows: ZadarmaPbxStatRow[] = [];
  for (let pageIndex = 0; pageIndex < ZADARMA_STATS_MAX_PAGES; pageIndex += 1) {
    const result = await statsRequest({
      start: formatZadarmaDate(from, offset),
      end: formatZadarmaDate(to, offset),
      version: "2",
      skip: String(pageIndex * ZADARMA_STATS_PAGE),
      limit: String(ZADARMA_STATS_PAGE),
    });
    const page = Array.isArray(result.stats) ? (result.stats as ZadarmaPbxStatRow[]) : [];
    rows.push(...page);
    if (page.length < ZADARMA_STATS_PAGE) return { rows, complete: true };
  }
  console.warn(`[Zadarma] ${from.toISOString()}..${to.toISOString()} has more than ${ZADARMA_STATS_MAX_PAGES} pages of calls; the rest is not read.`);
  return { rows, complete: false };
}

/** Saves calls by their permanent id: new ones are added, saved ones only get what they were missing. */
export async function saveSyncedCalls(calls: SyncedZadarmaCall[]) {
  let added = 0;
  let updated = 0;
  for (const call of calls) {
    const existing = await prisma.zadarmaCall.findUnique({
      where: { pbx_call_id: call.pbx_call_id },
      select: { internal_number: true, disposition: true, duration_seconds: true, is_recorded: true, recording_id: true, ended_at: true },
    });
    if (!existing) {
      await prisma.zadarmaCall.create({
        data: {
          pbx_call_id: call.pbx_call_id,
          direction: call.direction,
          phone_number: call.phone_number,
          internal_number: call.internal_number,
          disposition: call.disposition,
          duration_seconds: call.duration_seconds,
          is_recorded: call.is_recorded,
          recording_id: call.recording_id,
          started_at: call.started_at,
          answered_at: call.duration_seconds > 0 ? call.started_at : null,
          ended_at: call.ended_at,
          raw_payload: { source: "zadarma_statistics", legs: call.legs },
        },
      }).then(() => { added += 1; }).catch((error: unknown) => {
        // A notification saved the same call a moment ago; the next cycle fills what it lacks.
        if ((error as { code?: string })?.code !== "P2002") throw error;
      });
      continue;
    }
    const update = syncedCallUpdate(existing, call);
    if (Object.keys(update).length) {
      await prisma.zadarmaCall.update({ where: { pbx_call_id: call.pbx_call_id }, data: update });
      updated += 1;
    }
  }
  return { added, updated };
}

/**
 * One cycle: the last day of calls, then one older month while the three months are not read yet.
 * `recentOnly` is the owner's «Обновить из Zadarma»: the newest calls now, the older ones on the schedule.
 */
export async function runZadarmaHistorySync(options: { now?: Date; recentOnly?: boolean } = {}) {
  const current = state();
  if (current.running || !getZadarmaConfig().ready) return { added: 0, updated: 0, skipped: true };
  current.running = true;
  const now = options.now ?? new Date();
  let added = 0;
  let updated = 0;
  try {
    const offset = zadarmaOffsetMinutes(await zadarmaRequest("/v1/info/timezone/"));
    const windows = [recentSyncWindow(now)];
    const older = backfillWindows(now);
    if (!options.recentOnly && current.backfillIndex < older.length) windows.push(older[current.backfillIndex]);
    for (const [index, window] of windows.entries()) {
      const read = await readWindow(window.from, window.to, offset);
      const saved = await saveSyncedCalls(mergeZadarmaPbxStats(read.rows, offset));
      added += saved.added;
      updated += saved.updated;
      if (index > 0 && read.complete) {
        current.backfillIndex += 1;
        current.backfilledFrom = window.from.toISOString();
        current.backfillDone = current.backfillIndex >= older.length;
      }
    }
    current.lastSuccessAt = new Date().toISOString();
    current.lastError = "";
    if (added || updated) console.info(`[Zadarma] calls from statistics: ${added} new, ${updated} completed`);
    return { added, updated, skipped: false };
  } catch (error) {
    current.lastError = error instanceof Error ? error.message : String(error);
    console.warn("[Zadarma] reading call statistics failed:", current.lastError);
    return { added, updated, skipped: false, error: current.lastError };
  } finally {
    current.running = false;
  }
}

/** Started once per server process from instrumentation.ts: two minutes after start, then every ten minutes. */
export function startZadarmaHistorySyncScheduler() {
  if (holder.__rolanproZadarmaSync || ["off", "0", "false", "no"].includes(String(process.env.ZADARMA_HISTORY_SYNC ?? "").trim().toLowerCase())) return;
  const run = () => {
    runZadarmaHistorySync().catch((error) => console.error("[Zadarma] call statistics cycle failed", error instanceof Error ? error.message : error));
  };
  setTimeout(run, 2 * 60 * 1000).unref?.();
  holder.__rolanproZadarmaSync = setInterval(run, ZADARMA_SYNC_INTERVAL_MS);
  holder.__rolanproZadarmaSync.unref?.();
}
