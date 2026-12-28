import { createHmac, timingSafeEqual } from "node:crypto";

import { JOB_ID } from "@/features/contractor-jobs/model";
import { getEnv } from "@/lib/env";

/** The contractor's link: the job id signed with the server secret, like the client's visit link. */
const sign = (jobId: string) => createHmac("sha256", getEnv().authSecret).update(`contractor-job\n${jobId}`).digest("base64url").slice(0, 22);

export function jobToken(jobId: string) {
  return `${jobId}.${sign(jobId)}`;
}

export function jobIdFromToken(token: string) {
  const dot = token.lastIndexOf(".");
  const jobId = token.slice(0, Math.max(dot, 0));
  if (!JOB_ID.test(jobId)) return null;
  const expected = Buffer.from(sign(jobId));
  const given = Buffer.from(token.slice(dot + 1));
  return expected.length === given.length && timingSafeEqual(expected, given) ? jobId : null;
}

export function jobUrl(jobId: string) {
  return `${getEnv().appUrl.replace(/\/$/, "")}/job/${jobToken(jobId)}`;
}
