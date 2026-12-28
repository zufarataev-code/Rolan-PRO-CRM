import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { normalizeJobDraft, type JobDraft } from "../src/features/contractor-jobs/model";
import { getPublicJob, listContractorJobs, markPublicJob, previewContractorJob, sendContractorJob, type JobDeps } from "../src/features/contractor-jobs/service";
import { jobToken } from "../src/features/contractor-jobs/token";
import { prisma } from "../src/lib/db";
import { assertSafeE2eTarget, assertServerUsesTestDatabase } from "./guard";

// «Задание подрядчику» against the real tables. The operator is made up here: no SMS leaves this machine.
const base = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";
assertSafeE2eTarget(base);
const ORDER = `job-e2e-${randomUUID()}`;
const sent: Array<{ to: string; body: string }> = [];
let broken = false, stopped = false, contractorId = "", userId = "", original: { payload: unknown; revision: number } | null = null;

const deps: JobDeps = {
  smsReady: () => true,
  blocked: async () => stopped,
  sms: (async (input: { to: string; body: string }) => {
    if (broken) throw new Error("The number is not valid");
    sent.push(input);
    const sid = `SM-job-${randomUUID()}`;
    await prisma.twilioMessage.create({ data: { message_sid: sid, direction: "outbound", status: "queued", from_number: "+18335550100", to_number: input.to, body: input.body } });
    return { sid, status: "queued" };
  }) as unknown as JobDeps["sms"],
};
const draft = (patch: object = {}): JobDraft => {
  const result = normalizeJobDraft({ orderId: ORDER, contractorId, address: "12 Test Street", startsAt: new Date(Date.now() + 86_400_000).toISOString(), works: ["Установить монтажный бокс"], scheme: { outlet: "", rooms: [{ name: "Спальня", box: "", windows: [{ name: "Окно 1", side: "bottom", cable: "" }] }] }, ...patch });
  assert.ok(result.ok);
  return result.value;
};
const send = async (job: JobDraft) => {
  const shown = await previewContractorJob(job, deps);
  assert.ok(shown.ok);
  return { shown: shown.data, result: await sendContractorJob({ jobId: shown.data.jobId, phone: shown.data.to.phone, text: shown.data.text, draft: job, userId }, deps) };
};
const list = async () => (await listContractorJobs(ORDER, deps)).jobs;

before(async () => {
  await assertServerUsesTestDatabase(base, prisma);
  userId = (await prisma.user.findFirstOrThrow({ where: { is_active: true } })).user_id;
  contractorId = (await prisma.contractor.create({ data: { name: "Илья Тестов", trades: ["electrician"], phone: "(310) 555-0142" } })).contractor_id;
  const workspace = await prisma.legacyWorkspace.findUniqueOrThrow({ where: { workspace_id: "primary" } });
  original = { payload: workspace.payload, revision: workspace.revision };
  const payload = structuredClone(workspace.payload) as { orders?: unknown[] };
  payload.orders = [...(payload.orders || []), { id: ORDER, number: "R-TEST-1", status: "created" }];
  await prisma.legacyWorkspace.update({ where: { workspace_id: "primary" }, data: { payload: payload as object } });
});

after(async () => {
  try {
    const jobs = await prisma.contractorJob.findMany({ where: { legacy_order_id: ORDER } });
    await prisma.twilioMessage.deleteMany({ where: { message_sid: { in: jobs.flatMap((job) => job.message_sid || []) } } });
    await prisma.contractorJob.deleteMany({ where: { legacy_order_id: ORDER } });
    await prisma.contractor.deleteMany({ where: { contractor_id: contractorId } });
    if (original) await prisma.legacyWorkspace.update({ where: { workspace_id: "primary" }, data: { payload: original.payload as object } });
  } finally {
    await prisma.$disconnect();
  }
});

test("a preview saves and sends nothing; a double press sends one SMS", async () => {
  const job = draft();
  const shown = await previewContractorJob(job, deps);
  assert.ok(shown.ok);
  assert.equal((await list()).length, 0);
  assert.equal(sent.length, 0);
  const input = { jobId: shown.data.jobId, phone: shown.data.to.phone, text: shown.data.text, draft: job, userId };
  await Promise.all([sendContractorJob(input, deps), sendContractorJob(input, deps)]);
  await sendContractorJob(input, deps);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body, shown.data.text);
  assert.equal((await list()).length, 1);
});

test("the status is the operator's, and the contractor's answer comes from the page", async () => {
  const [job] = await list();
  assert.equal(job.delivery.label, "Отправлено, доставка ещё не подтверждена");
  const row = await prisma.contractorJob.findUniqueOrThrow({ where: { job_id: job.id } });
  await prisma.twilioMessage.update({ where: { message_sid: row.message_sid! }, data: { status: "undelivered", error_code: "30003" } });
  assert.equal((await list())[0].delivery.label, "Не доставлено");
  assert.ok((await list())[0].delivery.reason);
  await prisma.twilioMessage.update({ where: { message_sid: row.message_sid! }, data: { status: "delivered", error_code: null } });
  assert.equal((await list())[0].delivery.label, "Доставлено");

  const page = await fetch(`${base}/job/${jobToken(job.id)}`);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /12 Test Street/);
  assert.match(html, /уточнить/);
  assert.equal((await fetch(`${base}/job/${job.id}.aaaaaaaaaaaaaaaaaaaaaa`)).status, 404);
  assert.equal((await list())[0].openedAt, null, "loading the page for a link preview is not an opening");
  const press = (action: string) => fetch(`${base}/api/public/jobs/${jobToken(job.id)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, shown: job.id }) });
  assert.equal((await press("open")).status, 200);
  assert.ok((await list())[0].openedAt);
  assert.equal((await press("cancel")).status, 400);
  assert.equal((await press("confirm")).status, 200);
  const at = (await list())[0].confirmedAt;
  assert.ok(at);
  await press("confirm");
  assert.equal((await list())[0].confirmedAt, at);
});

test("a newer notice replaces the old link, and an old open page cannot confirm the new hour", async () => {
  const [old] = await list();
  const { shown, result } = await send(draft({ address: "77 Changed Road" }));
  assert.ok(result.ok);
  const seen = await getPublicJob(old.id);
  assert.ok(seen?.open);
  assert.equal(seen.address, "77 Changed Road");
  assert.equal(seen.confirmed, false);
  assert.deepEqual(await markPublicJob(old.id, "confirm", old.id), { changed: true, confirmed: false });
  assert.equal((await list())[0].confirmedAt, null);
  assert.deepEqual(await markPublicJob(old.id, "confirm", shown.jobId), { changed: false, confirmed: true });
});

test("a changed text or phone, STOP and a failed SMS never look sent", async () => {
  const job = draft();
  const shown = await previewContractorJob(job, deps);
  assert.ok(shown.ok);
  const input = { jobId: shown.data.jobId, phone: shown.data.to.phone, text: shown.data.text, draft: job, userId };
  const before = sent.length;
  const status = async (patch: object) => { const result = await sendContractorJob({ ...input, ...patch }, deps); return result.ok ? 200 : result.status; };
  assert.equal(await status({ text: "другое" }), 409);
  assert.equal(await status({ phone: "(310) 555-0199" }), 409);
  assert.equal(await status({ jobId: "" }), 400);
  stopped = true;
  assert.equal(await status({}), 409);
  stopped = false;
  broken = true;
  assert.equal(await status({}), 502);
  broken = false;
  assert.equal(sent.length, before);
  const [failed] = await list();
  assert.equal(failed.delivery.label, "Не отправлено");
  assert.match(failed.delivery.reason, /not valid/);
});

test("the office API is closed to a stranger", async () => {
  assert.equal((await fetch(`${base}/api/v1/contractor-jobs?order=${ORDER}`)).status, 401);
  assert.equal((await fetch(`${base}/api/v1/contractor-jobs`, { method: "POST", body: "{}" })).status, 401);
});
