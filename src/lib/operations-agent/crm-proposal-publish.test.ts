import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import { composeEngineSource, runCrmEngine, type EngineViewer } from "@/features/crm-shell/engine";
import { legacyProjectSummary } from "@/lib/operations-agent/legacy-read";
import { ClientIdentityConflictError } from "@/features/sales/client-identity";

import { planEditWindow, planProposal, planSetFilm, type PlanResult } from "./crm-project-manager";
import { publishCrmProposal, publishViewer, type ProposalPublishModel, type PublishDeps } from "./crm-proposal-publish";

type Row = Record<string, any>;

// The CRM's own demo workspace and the CRM's own script: the numbers here are the ones its screen shows.
const source = composeEngineSource();
const script = new vm.Script(source);
const demo = runCrmEngine<Row>(null, { legacyUserIds: [], role: "owner" }, { model: "overview" },
  new vm.Script(`${source}\ncrmShellRun = function () { seedDemo(); migrateSchema(); return JSON.stringify(db); };`));

const input = { actorUserId: "user-1", scope: null as string[] | null, source: "claude", roles: ["owner"] };
const engine = (payload: Row, viewer: EngineViewer, projectId: string) =>
  runCrmEngine<ProposalPublishModel>(payload, viewer, { model: "proposalPublish", projectId }, script);

/** The demo project measured, with a КП draft; `approved` says whether its calculation is confirmed. */
function draft(approved: boolean, hideSizes?: boolean): Row {
  const payload: Row = structuredClone(demo);
  const order = payload.orders.find((item: Row) => item.id === "o1");
  order.status = "measurement_done";
  const filmed = planSetFilm(payload, { project: "o1", film: payload.settings.catalog[0].id }, input);
  assert.ok(filmed.ok && filmed.payload, JSON.stringify(filmed));
  const ready = filmed.payload as Row;
  // Setting a film reopens the calculation, as in the CRM; here the test says whether it was confirmed since.
  ready.orders.find((item: Row) => item.id === "o1").projectEstimateApprovedAt = approved ? "2026-12-29T00:00:00.000Z" : null;
  const planned = planProposal(ready, { project: "o1", ...(hideSizes === undefined ? {} : { hide_sizes: hideSizes }) }, input, "create");
  assert.ok(planned.ok && planned.payload);
  return planned.payload as Row;
}

function world(payload: Row, over: Partial<PublishDeps> = {}) {
  const state = { payload, writes: 0, published: [] as Row[], server: null as Row | null };
  const deps = {
    engine,
    readWorkspace: async () => ({ payload: state.payload, revision: state.writes }),
    commit: async (plan: (payload: Row) => PlanResult) => {
      const result = plan(state.payload);
      if (!result.ok) return result;
      if (result.changed && result.payload) {
        state.payload = JSON.parse(JSON.stringify(result.payload));
        state.writes += 1;
      }
      return { ok: true as const, changed: result.changed, summary: result.summary, detail: result.detail, project: legacyProjectSummary(result.order, result.client, false) };
    },
    publish: async (_session: unknown, snapshot: Row) => {
      state.published.push(snapshot);
      state.server = { proposal_code: "PRC-900", access_token: snapshot.token, status: "draft", hide_sizes: snapshot.hide_sizes !== false, sent_at: null, client_viewed_at: null, valid_until: null };
      return { proposal_id: "server-1", proposal_code: "PRC-900", public_url: `https://crm.example/proposal/${snapshot.token}`, hide_sizes: snapshot.hide_sizes !== false };
    },
    serverProposal: async () => state.server,
    candidates: async () => [],
    ...over,
  } as unknown as PublishDeps;
  return { state, call: (args: Row, by = input) => publishCrmProposal({ project: "o1", ...args }, by, deps) };
}
const order = (payload: Row) => payload.orders.find((item: Row) => item.id === "o1") as Row;
const last = (payload: Row) => payload.proposals.at(-1) as Row;

test("a dry run shows the CRM's total, films and sizes, and writes nothing", async () => {
  const { state, call } = world(draft(true, false));
  const result = await call({ dry_run: true });
  assert.ok(result.ok);
  assert.equal(result.changed, false);
  assert.equal(result.detail.can_publish, true);
  assert.ok(Number(result.detail.total) > 0);
  assert.equal(result.detail.total, engine(state.payload, publishViewer(state.payload, null), "o1").total);
  assert.equal(result.detail.sizes_shown, true);
  assert.ok((result.detail.film as string[]).length > 0);
  assert.ok((result.detail.windows as Row[]).every((win) => win.width_in > 0));
  assert.equal(state.writes, 0);
  assert.equal(state.published.length, 0);
});

test("a confirmed КП is published once, gets the CRM's marks and the client link; nothing is sent", async () => {
  const { state, call } = world(draft(true, false));
  const result = await call({ expected_total: engine(state.payload, publishViewer(state.payload, null), "o1").total });
  assert.ok(result.ok);
  assert.equal(result.changed, true);
  assert.match(String(result.detail.client_link), /^https:\/\/crm\.example\/proposal\/pp_/);
  assert.match(result.summary, /nothing was sent to the client/);
  assert.equal(state.published.length, 1);
  assert.equal(state.published[0].hide_sizes, false);
  const prop = last(state.payload);
  assert.equal(prop.canonicalProposalId, "server-1");
  assert.equal(prop.proposalCode, "PRC-900");
  assert.equal(prop.canonicalPublicUrl, result.detail.client_link);
  assert.equal(prop.status, "Draft");
  assert.ok(prop.publishedAt && prop.lastPublishedAt);
  assert.equal(prop.sentAt ?? null, null);
  assert.equal(order(state.payload).kpHideSizes, false);
  assert.equal(order(state.payload).timeline.filter((item: Row) => item.key === "premium_proposal_published").length, 1);

  // Asked again: the same link, no second publishing.
  const again = await call({});
  assert.ok(again.ok);
  assert.equal(again.changed, false);
  assert.equal(again.detail.already_published, true);
  assert.equal(again.detail.changed_since_publishing, false);
  assert.ok(String(again.detail.client_link).endsWith(`/proposal/${prop.token}`));
  assert.equal(state.published.length, 1);
});

test("an unconfirmed calculation is confirmed only by its own total", async () => {
  const { state, call } = world(draft(false));
  const model = engine(state.payload, publishViewer(state.payload, null), "o1");
  assert.equal(model.estimate?.approved, false);
  assert.deepEqual(model.estimate?.issues, []);

  const silent = await call({});
  assert.ok(!silent.ok && silent.code === "invalid_payload");
  assert.match(silent.message, /expected_total/);
  const wrong = await call({ expected_total: 100 });
  assert.ok(!wrong.ok && wrong.code === "invalid_payload");
  assert.equal(state.writes, 0);
  assert.equal(state.published.length, 0);

  const windows = JSON.stringify(order(state.payload).measurements);
  const done = await call({ expected_total: model.total });
  assert.ok(done.ok, JSON.stringify(done));
  assert.ok(order(state.payload).projectEstimateApprovedAt);
  assert.equal(JSON.stringify(order(state.payload).measurements), windows);
  assert.equal(state.published.length, 1);
  const after = engine(state.payload, publishViewer(state.payload, null), "o1");
  assert.equal(after.total, model.total);
});

test("a published КП edited later keeps its link; the client's copy is never rewritten", async () => {
  const { state, call } = world(draft(true));
  assert.ok((await call({})).ok);
  last(state.payload).updatedAt = new Date(Date.now() + 60_000).toISOString();
  const shown = await call({});
  assert.ok(shown.ok && shown.detail.changed_since_publishing === true);
  assert.equal(state.published.length, 1);
  assert.ok((await call({ republish: true })).ok);
  assert.equal(state.published.length, 2);
  assert.equal(order(state.payload).timeline.filter((item: Row) => item.key === "premium_proposal_published").length, 1);

  last(state.payload).updatedAt = new Date(Date.now() + 120_000).toISOString();
  state.server!.client_viewed_at = new Date();
  const refused = await call({ republish: true });
  assert.ok(!refused.ok && refused.code === "forbidden");
  assert.equal(state.published.length, 2);
});

test("a window edited after publishing is seen, and reaches the link only with its new total", async () => {
  const { state, call } = world(draft(true));
  assert.ok((await call({})).ok);
  const before = engine(state.payload, publishViewer(state.payload, null), "o1").total;
  const win = order(state.payload).measurements.rooms.flatMap((room: Row) => room.windows)[0];
  const edited = planEditWindow(state.payload, { project: "o1", op: "change", window: win.id, width_in: Number(win.width) / 25.4 + 6 }, input);
  assert.ok(edited.ok && edited.payload, JSON.stringify(edited));
  state.payload = JSON.parse(JSON.stringify(edited.payload));
  const total = engine(state.payload, publishViewer(state.payload, null), "o1").total;
  assert.notEqual(total, before);

  const shown = await call({});
  assert.ok(shown.ok && shown.detail.changed_since_publishing === true);
  const silent = await call({ republish: true });
  assert.ok(!silent.ok && silent.code === "invalid_payload");
  assert.equal(state.published.length, 1);
  assert.ok((await call({ republish: true, expected_total: total })).ok);
  assert.equal(state.published.length, 2);
  const again = await call({});
  assert.ok(again.ok && again.detail.changed_since_publishing === false);
});

test("no КП, another manager's project and a doubtful client card stop the publishing", async () => {
  const none = await world(structuredClone(demo)).call({});
  assert.ok(!none.ok && none.code === "not_found");

  const foreign = world(draft(true));
  const refused = await foreign.call({}, { ...input, scope: ["u_somebody_else"], roles: ["manager"] });
  assert.ok(!refused.ok && refused.code === "forbidden");
  assert.equal(foreign.state.published.length, 0);

  const doubtful = world(draft(true), {
    publish: async () => { throw new ClientIdentityConflictError(["c-1", "c-2"]); },
    candidates: async () => [{ client_id: "c-1", name: "Test One", phone: null, email: null }, { client_id: "c-2", name: "Test Two", phone: null, email: null }],
  } as unknown as Partial<PublishDeps>);
  const asked = await doubtful.call({});
  assert.ok(!asked.ok && asked.code === "client_identity_conflict");
  assert.match(asked.message, /c-1 \(Test One\); c-2 \(Test Two\)/);
  assert.equal(last(doubtful.state.payload).canonicalProposalId ?? null, null);
});

test("a manager's key publishes its own project with the same total as the owner's", () => {
  const payload = draft(true);
  const manager = order(payload).managerId as string;
  assert.equal(engine(payload, publishViewer(payload, [manager]), "o1").total, engine(payload, publishViewer(payload, null), "o1").total);
});
