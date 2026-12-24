/**
 * In-process limit per connector: a runaway assistant loop cannot flood the CRM.
 * One server process, so an in-memory window is enough.
 */
const WINDOW_MS = 60_000;
const MAX_CALLS = 120;
const calls = new Map<string, number[]>();

export function allowMcpCall(bucket: string, now = Date.now()) {
  const recent = (calls.get(bucket) ?? []).filter((at) => now - at < WINDOW_MS);
  if (recent.length >= MAX_CALLS) {
    calls.set(bucket, recent);
    return false;
  }
  recent.push(now);
  calls.set(bucket, recent);
  return true;
}
