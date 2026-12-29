/**
 * Calls inside the team (Owner's relay, 2026-12-29): the owner often phones Danil and Misha himself. Such a call is
 * not a client call, so it gets no paid review and never becomes a lesson for the Messenger bot.
 * A call is the team's when the other side is an internal number, or a phone from a staff card in the CRM
 * (the users list of the CRM workspace), or a number listed in ZADARMA_TEAM_PHONES on the server.
 */
import { phoneKey } from "@/features/zadarma/lead-calls-core";

type Row = Record<string, unknown>;

function staffPhones(payload: unknown): string[] {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return [];
  const users = (payload as Row).users;
  if (!Array.isArray(users)) return [];
  return users
    .filter((user): user is Row => Boolean(user) && typeof user === "object")
    .flatMap((user) => [user.phone, user.personalPhone, user.mobile])
    .map((value) => String(value ?? ""));
}

/** Ten-digit keys of every team phone: the staff cards first, then the server's extra list. */
export function teamPhoneKeys(payload: unknown, env: Record<string, string | undefined> = process.env) {
  const extra = String(env.ZADARMA_TEAM_PHONES ?? "").split(/[,;\n]+/);
  const keys = new Set<string>();
  for (const value of [...staffPhones(payload), ...extra]) {
    const key = phoneKey(value);
    if (key.length === 10) keys.add(key);
  }
  return keys;
}

/** Zadarma writes an internal extension (100, 101…) or nothing as the other side of a call between colleagues. */
export function isInternalNumber(value: unknown) {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length <= 5;
}

export function isTeamCall(call: { phone_number: string | null }, keys: ReadonlySet<string>) {
  return isInternalNumber(call.phone_number) || keys.has(phoneKey(call.phone_number));
}
