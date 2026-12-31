import {
  createFacebookMessengerSignature,
  getFacebookMessengerSharedSecret,
} from "@/features/integrations/facebook-messenger-core";

// The Worker of the bot Gene holds the page token, so the CRM asks it to send and to read.
const WORKER_URL = "https://rolanpro-bot.lingering-bread-9b47.workers.dev";

export class MessengerWorkerError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = "MessengerWorkerError";
  }
}

export function messengerWorkerUrl() {
  if (!getFacebookMessengerSharedSecret()) return null;
  const url = (process.env.FACEBOOK_MESSENGER_WORKER_URL ?? WORKER_URL).trim().replace(/\/$/, "");
  return url || null;
}

export async function askMessengerWorker<T>(payload: Record<string, unknown>, timeoutMs = 15_000): Promise<T> {
  const url = messengerWorkerUrl();
  const secret = getFacebookMessengerSharedSecret();
  if (!url || !secret) throw new MessengerWorkerError("not_connected", "Messenger is not connected.");
  const rawBody = JSON.stringify(payload);
  const timestamp = Math.floor(Date.now() / 1000).toString();
  let response: Response;
  try {
    response = await fetch(`${url}/crm/inbox`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-rolanpro-timestamp": timestamp,
        "x-rolanpro-signature": createFacebookMessengerSignature(rawBody, timestamp, secret),
      },
      body: rawBody,
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    // After a timeout nobody knows whether the client got the message.
    const late = error instanceof Error && error.name === "TimeoutError";
    throw new MessengerWorkerError(late ? "not_confirmed" : "no_answer", "The Messenger Worker did not answer.");
  }
  const result = await response.json().catch(() => null) as { data?: T; errors?: Array<{ code?: string; message?: string }> } | null;
  if (response.ok && result?.data) return result.data;
  // The Worker before this release answers with plain text: it cannot send for the CRM yet.
  if (!result) throw new MessengerWorkerError("not_connected", `The Worker answered ${response.status}.`);
  const code = result.errors?.[0]?.code ?? "";
  throw new MessengerWorkerError(
    ["window_closed", "graph_refused"].includes(code) ? code : "not_connected",
    result.errors?.[0]?.message ?? `The Worker answered ${response.status}.`,
  );
}
