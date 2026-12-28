import { randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";

import { getContractor } from "@/features/contractors/service";
import {
  JOB_ID, jobDelivery, jobLinkOpen, jobOpenQuestions, jobSheetHtml, jobSmsText, jobWhen, type JobDraft,
} from "@/features/contractor-jobs/model";
import { jobUrl } from "@/features/contractor-jobs/token";
import { COMPANY_PHONE_DISPLAY } from "@/features/sales/lead-first-touch-core";
import { getTwilioConfig, sendSms, twilioErrorDetail, websiteServiceSmsBlocked } from "@/features/twilio/service";
import { prisma } from "@/lib/db";

type Failure = { ok: false; status: number; code: string; message: string };
const fail = (status: number, code: string, message: string): Failure => ({ ok: false, status, code, message });

type SmsSender = typeof sendSms;
/** The tests put their own operator here, so no real SMS can leave from a check. */
export type JobDeps = { sms: SmsSender; smsReady: () => boolean; blocked: (phone: string) => Promise<boolean> };
const live: JobDeps = { sms: sendSms, smsReady: () => getTwilioConfig().ready, blocked: websiteServiceSmsBlocked };

const digits = (phone: string) => phone.replace(/\D/g, "");

async function orderExists(orderId: string) {
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } });
  const payload = workspace?.payload as { orders?: unknown } | null | undefined;
  return Array.isArray(payload?.orders) && payload.orders.some((order: { id?: unknown } | null) => order?.id === orderId);
}

async function recipient(contractorId: string) {
  const contractor = await getContractor(contractorId);
  if (!contractor) return fail(404, "contractor_not_found", "Подрядчик не найден в справочнике.");
  if (digits(contractor.phone).length < 10) return fail(400, "no_phone", "У подрядчика нет телефона. Добавьте его в «Подрядчики».");
  return { ok: true as const, name: contractor.name || contractor.company, phone: contractor.phone };
}

/** Shows exactly what will go and to whom. Nothing is saved and nothing is sent. */
export async function previewContractorJob(draft: JobDraft, deps: JobDeps = live) {
  const to = await recipient(draft.contractorId);
  if (!to.ok) return to;
  if (!(await orderExists(draft.orderId))) return fail(404, "order_not_found", "Проект не найден. Сохраните его и попробуйте снова.");
  const jobId = randomUUID();
  return {
    ok: true as const,
    data: {
      jobId,
      to: { name: to.name, phone: to.phone },
      when: jobWhen(draft.startsAt),
      text: jobSmsText(draft, jobUrl(jobId), COMPANY_PHONE_DISPLAY),
      sheet: jobSheetHtml(draft),
      questions: jobOpenQuestions(draft.scheme),
      smsReady: deps.smsReady(),
    },
  };
}

/**
 * Sends what the person has just seen. The job id from the preview is the key of the row, so a second press
 * of the same button finds the first one and does not send again. A failed SMS stays in the history as failed.
 */
export async function sendContractorJob(input: { jobId: unknown; phone: unknown; text: unknown; draft: JobDraft; userId: string }, deps: JobDeps = live) {
  const jobId = typeof input.jobId === "string" ? input.jobId.toLowerCase() : "";
  if (!JOB_ID.test(jobId)) return fail(400, "preview_required", "Сначала посмотрите задание перед отправкой.");
  const { draft } = input;
  const to = await recipient(draft.contractorId);
  if (!to.ok) return to;
  if (!(await orderExists(draft.orderId))) return fail(404, "order_not_found", "Проект не найден. Сохраните его и попробуйте снова.");
  const text = jobSmsText(draft, jobUrl(jobId), COMPANY_PHONE_DISPLAY);
  if (input.phone !== to.phone || input.text !== text) return fail(409, "preview_changed", "Телефон или задание изменились. Посмотрите ещё раз и отправьте.");
  if (!deps.smsReady()) return fail(503, "sms_not_ready", "SMS в CRM сейчас не подключены.");
  if (await deps.blocked(to.phone)) return fail(409, "stopped", "Подрядчик ответил STOP на наши SMS. Напишите ему сами.");

  try {
    await prisma.contractorJob.create({
      data: {
        job_id: jobId,
        contractor_id: draft.contractorId,
        contractor_name: to.name,
        phone: to.phone,
        legacy_order_id: draft.orderId,
        starts_at: new Date(draft.startsAt),
        details: { address: draft.address, works: draft.works, note: draft.note, scheme: draft.scheme } as unknown as Prisma.InputJsonValue,
        text,
        created_by: input.userId,
      },
    });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
    return { ok: true as const, data: await listContractorJobs(draft.orderId, deps) };
  }

  let failure: Failure | null = null;
  try {
    // No order id on the message itself: the contractor's SMS must not show up in the client's conversation.
    const sent = await deps.sms({ to: to.phone, body: text, actorUserId: input.userId, rawPayload: { kind: "contractor_job", jobId, orderId: draft.orderId } });
    await prisma.contractorJob.update({ where: { job_id: jobId }, data: { message_sid: sent.sid, sent_at: new Date() } });
  } catch (error) {
    const reason = (error instanceof Error ? error.message : "SMS не ушло.").slice(0, 300);
    await prisma.contractorJob.update({ where: { job_id: jobId }, data: { send_error: reason } });
    failure = fail(502, "sms_failed", `SMS не ушло: ${reason}`);
  }
  return failure ?? { ok: true as const, data: await listContractorJobs(draft.orderId, deps) };
}

/** The project's notices, newest first, with the operator's own answer about each SMS. */
export async function listContractorJobs(orderId: string, deps: Pick<JobDeps, "smsReady"> = live) {
  const jobs = await prisma.contractorJob.findMany({ where: { legacy_order_id: orderId }, orderBy: { created_at: "desc" }, take: 50 });
  const sids = jobs.flatMap((job) => (job.message_sid ? [job.message_sid] : []));
  const messages = sids.length ? await prisma.twilioMessage.findMany({ where: { message_sid: { in: sids } }, select: { message_sid: true, status: true, error_code: true } }) : [];
  const bySid = new Map(messages.map((message) => [message.message_sid, message]));
  return {
    smsReady: deps.smsReady(),
    jobs: jobs.map((job) => {
      const message = job.message_sid ? bySid.get(job.message_sid) : null;
      const status = job.message_sid ? message?.status ?? "queued" : null;
      const delivery = jobDelivery(status, Boolean(job.send_error));
      const reason = job.send_error || (delivery.tone === "bad" && status ? twilioErrorDetail(status, message?.error_code ?? null) : "");
      return {
        id: job.job_id,
        contractorId: job.contractor_id,
        name: job.contractor_name,
        phone: job.phone,
        startsAt: job.starts_at.toISOString(),
        when: jobWhen(job.starts_at.toISOString()),
        details: job.details,
        delivery: { ...delivery, reason },
        sentAt: (job.sent_at ?? job.created_at).toISOString(),
        openedAt: job.opened_at?.toISOString() ?? null,
        confirmedAt: job.confirmed_at?.toISOString() ?? null,
      };
    }),
  };
}

/**
 * The job behind a contractor's link. When a newer notice went to the same person for the same project
 * (another time, another list), the old link opens the newer one, so nobody comes at yesterday's hour.
 */
async function currentJob(jobId: string) {
  const job = await prisma.contractorJob.findUnique({ where: { job_id: jobId } });
  if (!job) return null;
  const newer = await prisma.contractorJob.findFirst({
    where: { legacy_order_id: job.legacy_order_id, contractor_id: job.contractor_id, message_sid: { not: null }, created_at: { gt: job.created_at } },
    orderBy: { created_at: "desc" },
  });
  return newer ?? job;
}

export async function getPublicJob(jobId: string, now = new Date()) {
  const job = await currentJob(jobId);
  if (!job) return null;
  if (!jobLinkOpen(job.starts_at, now)) return { open: false as const };
  const details = job.details as unknown as Pick<JobDraft, "address" | "works" | "note" | "scheme">;
  return {
    open: true as const,
    id: job.job_id,
    name: job.contractor_name,
    when: jobWhen(job.starts_at.toISOString()),
    address: details.address,
    sheet: jobSheetHtml(details),
    confirmed: Boolean(job.confirmed_at),
  };
}

/**
 * The first opening and the first «Подтверждаю» keep their time; pressing again changes nothing. A page left open
 * from before a newer notice confirms nothing: the contractor has not seen the new hour yet.
 */
export async function markPublicJob(jobId: string, action: "open" | "confirm", shownId: unknown, now = new Date()) {
  const job = await currentJob(jobId);
  if (!job || !jobLinkOpen(job.starts_at, now)) return null;
  if (shownId !== job.job_id) return { changed: true, confirmed: false };
  await prisma.contractorJob.updateMany({ where: { job_id: job.job_id, opened_at: null }, data: { opened_at: now } });
  if (action === "confirm") await prisma.contractorJob.updateMany({ where: { job_id: job.job_id, confirmed_at: null }, data: { confirmed_at: now } });
  return { changed: false, confirmed: action === "confirm" || Boolean(job.confirmed_at) };
}
