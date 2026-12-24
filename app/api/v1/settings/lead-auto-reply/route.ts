import { NextRequest } from "next/server";

import { primaryGmailConnection } from "@/features/gmail/service";
import {
  LEAD_AUTO_REPLY_DEFAULTS,
  leadContactWhen,
  leadWelcomeSmsBody,
  renderLeadAutoReply,
} from "@/features/sales/lead-first-touch-core";
import { pickTaskResponsible, readLeadAutoReplySettings } from "@/features/sales/lead-first-touch";
import { getTwilioPublicStatus } from "@/features/twilio/service";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

/**
 * «Ответ новому лиду» in CRM settings: the defaults, what is saved, how the texts read now, and which
 * number / mailbox they go from. The settings themselves are saved by the working CRM (`settings.leadAutoReply`).
 */
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Only the owner sets the new-lead auto-reply.");
  const { settings, payload } = await readLeadAutoReplySettings();
  const gmail = await primaryGmailConnection().catch(() => null);
  const twilio = getTwilioPublicStatus();
  const sample = (now: Date) => {
    const vars = { name: "Anna", now, companyPhone: settings.companyPhone };
    return {
      when: leadContactWhen(now),
      // What really goes out: the standard greeting asks for a call time outside office hours.
      sms: leadWelcomeSmsBody(settings, { name: vars.name, channel: "website", now }),
      email_subject: renderLeadAutoReply(settings.emailSubject, vars),
      email_body: renderLeadAutoReply(settings.emailBody, vars),
    };
  };
  const responsible = payload ? pickTaskResponsible(payload, settings.taskResponsibleId) : null;
  return apiSuccess({
    defaults: LEAD_AUTO_REPLY_DEFAULTS,
    settings,
    preview: {
      // Monday 10:00 and Monday 21:00 in Los Angeles.
      office_hours: sample(new Date("2026-12-07T18:00:00.000Z")),
      after_hours: sample(new Date("2026-12-08T05:00:00.000Z")),
    },
    channels: {
      sms_ready: twilio.connected,
      sms_sender: twilio.sender || "",
      email_ready: Boolean(gmail?.is_active),
      email_from: gmail?.is_active ? gmail.email_address : "",
    },
    task_responsible: responsible,
  });
}
