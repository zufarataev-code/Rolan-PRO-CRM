import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import { loadLegacyPage } from "./page-cache";

test("a full device cache allows the owner and manager to open and save the shared workspace", async () => {
  const { html } = await loadLegacyPage();
  const func = (name: string) => {
    const start = html.search(new RegExp(`^(async )?function ${name}\\(`, "m"));
    assert.ok(start >= 0, name);
    return html.slice(start, html.indexOf("\n}\n", start) + 3);
  };
  const code = `
    let cloudWorkspaceCacheWritten = false;
    ${["tryCacheCrmWorkspace", "cacheCrmWorkspace", "cloudRememberDeviceView", "cloudOpenFieldCabinet", "cloudFieldCard", "cloudBoot", "save"].map(func).join("\n")}
    this.api = { cloudBoot, save };
  `;
  assert.match(func("cloudPersist"), /cacheCrmWorkspace\(\)/);
  for (const role of ["owner", "manager"]) {
    const card = { id: `u_${role}`, role };
    const root = { dataset: { deviceCopy: "1" }, innerHTML: "" };
    const calls: string[] = [];
    const saved: unknown[] = [];
    const device = new Map<string, string>();
    let storageFull = true;
    const noop = () => {};
    const payload = { users: [card], orders: [] as unknown[], proposals: [] as unknown[], _clientStageNotificationsV1: true, _officialSupplierCatalogV1: true };
    const context = {
      ROLANPRO_CLOUD: true,
      CLOUD_DEVICE_VIEW_STORE: "rolanpro_crm_view",
      window: { __ROLANPRO_DEVICE_VIEW__: role },
      localStorage: {
        getItem: (key: string) => device.get(key) ?? null,
        setItem: (key: string, value: string) => {
          if (storageFull) throw new DOMException("Quota exceeded", "QuotaExceededError");
          device.set(key, value);
        },
        removeItem: (key: string) => { calls.push(`removed:${key}`); device.delete(key); },
      },
      cloudShowDeviceView: noop,
      cloudStatus: (message: string) => calls.push(message),
      document: { getElementById: () => root },
      state: { currentUserId: null, lang: "ru" },
      fetch: async (path: string) => ({
        ok: true,
        json: async () => ({ data: path.endsWith("/me")
          ? { user: { roles: [role], legacy_user_ids: [card.id] } }
          : path.endsWith("/state") ? { payload, revision: 1 } : { items: [] } }),
      }),
      db: null as typeof payload | null,
      cloudReady: false,
      cloudCurrentUser: null,
      cloudAllowedLegacyIds: [],
      cloudRevision: 0,
      cloudBaseSnapshot: null,
      canonicalConsultations: [], canonicalLeads: [], canonicalLeadStages: [], canonicalLeadsRefreshFailed: false, canonicalLeadsRefreshedAt: 0,
      cloneCloudWorkspaceValue: structuredClone,
      getUser: (id: string) => id === card.id && card,
      teamLegacyRoleFromServer: () => role,
      migrateSchema: noop, normalizeClientAccountData: noop,
      startCanonicalLeadsPolling: noop, startLeadAutoProjects: noop,
      projectClaimServiceFollowUps: noop, projectSettleChangedServices: noop,
      parseHash: noop,
      renderNow: () => calls.push("rendered"),
      cloudLeaveDeviceView: () => calls.push("unlocked"),
      syncTwilioMessages: noop, syncMessengerThreads: noop, refreshTwilioStatus: noop, refreshEmailChannelStatus: noop,
      refreshZadarmaStatus: noop, syncZadarmaCalls: noop,
      projectMonthRevenueCache: null, wizCleanupRunning: false,
      cloudScheduleSave: () => saved.push(structuredClone(context.db)),
      setTimeout: noop,
      console: { ...console, warn: noop },
      api: undefined as { cloudBoot(): Promise<void>; save(): void } | undefined,
    };
    vm.runInNewContext(code, context);
    await context.api!.cloudBoot();
    assert.equal(context.state.currentUserId, card.id);
    assert.deepEqual(calls, ["Загрузка…", "removed:rolanpro_crm_view", "rendered", "unlocked"]);

    const collection = role === "owner" ? "orders" : "proposals";
    payload[collection].push({ id: "draft" });
    context.api!.save();
    assert.deepEqual(saved, [payload]);

    storageFull = false;
    await context.api!.cloudBoot();
    assert.deepEqual(JSON.parse(device.get("rolanpro_crm")!), payload);
    assert.equal(JSON.parse(device.get("rolanpro_crm_view")!).currentUserId, card.id);
  }
});
