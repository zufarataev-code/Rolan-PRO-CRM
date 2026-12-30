/**
 * Server start hook (Next.js). Starts the Google Ads delivery cycle once per
 * Node.js server process; it does nothing until the owner enables uploads and
 * saves Google access in CRM settings. The conditional import keeps Node-only
 * modules out of the edge bundle.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startGoogleAdsSyncScheduler } = await import("./src/features/google-ads/sync-cycle");
    startGoogleAdsSyncScheduler();
    const { startMetaCapiSyncScheduler } = await import("./src/features/meta-capi/processor");
    startMetaCapiSyncScheduler();
    const { startPushScheduler } = await import("./src/features/push/dispatcher");
    startPushScheduler();
    // Owner, 2026-12-17: messages to clients written outside client hours wait in PostgreSQL and go at 8:00.
    const { startClientMessageQueueScheduler } = await import("./src/features/client-hours/queue");
    startClientMessageQueueScheduler();
    // Owner, 2026-12-18: an approved КП waits for its deposit — reminders to the client, annulled after 5 days.
    const { startDepositWaitScheduler } = await import("./src/features/proposals/deposit-wait");
    startDepositWaitScheduler();
    // Owner, 2026-12-19: «нужно, чтобы ты слушал и давал мне анализ» — every recorded call gets its text and review.
    const { startAutoCallReviewScheduler } = await import("./src/features/zadarma/auto-review");
    startAutoCallReviewScheduler();
    // Owner, 2026-12-28: «нужно все записи туда дублировать» — the CRM reads Zadarma's call statistics itself,
    // so calls and recordings reach «Звонки команды» even before the PBX notification address is entered.
    const { startZadarmaHistorySyncScheduler } = await import("./src/features/zadarma/history-sync");
    startZadarmaHistorySyncScheduler();
    // Owner, 2026-12-23: «15 касаний» — touches 5–15 until the client books, declines or writes STOP. Off by default.
    const { startLeadTouchChainScheduler } = await import("./src/features/sales/lead-touch-chain");
    startLeadTouchChainScheduler();
    // Owner, 2026-12-28: the day the film arrives, from the letters of UPS and by the tracking number.
    const { startFilmParcelScheduler } = await import("./src/features/film-parcels/service");
    startFilmParcelScheduler();
    // The working CRM page is stitched once per release (src/features/legacy-crm/page-cache.ts).
    // Do it shortly after start, so the first person who opens the CRM does not wait for it.
    const { loadLegacyPage } = await import("./src/features/legacy-crm/page-cache");
    setTimeout(() => {
      loadLegacyPage().catch((error) => console.error("[legacy-crm] page warm-up failed", error));
    }, 20_000).unref?.();
    // The new interface calculates every screen with the same CRM script on the server; preparing that script
    // takes a second or two, so do it once here too, a little after the page, instead of on the first screen.
    const { warmCrmEngine } = await import("./src/features/crm-shell/engine");
    setTimeout(() => {
      try {
        warmCrmEngine();
      } catch (error) {
        console.error("[crm-shell] engine warm-up failed", error);
      }
      // The projects board works out a film plan for every project. Doing that once
      // after start means the first person who opens «Проекты» is not the one who waits.
      void import("./src/features/legacy-crm/workspace-read").then(async ({ readWorkspaceShared }) => {
        const { runCrmEngine } = await import("./src/features/crm-shell/engine");
        const workspace = await readWorkspaceShared();
        const payload = workspace?.payload as { users?: { id?: string; role?: string }[] } | undefined;
        const owner = payload?.users?.find((user) => user.role === "owner");
        if (!payload || !owner?.id) return;
        runCrmEngine(payload, { legacyUserIds: [owner.id], role: "owner", timeZone: "America/Los_Angeles" }, { model: "projects" });
      }).catch((error) => console.error("[crm-shell] projects warm-up failed", error));
    }, 30_000).unref?.();
  }
}
