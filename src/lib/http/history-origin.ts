import type { NextRequest } from "next/server";

// The production TLS proxy can leave NextRequest.nextUrl on the internal HTTP listener.
// APP_URL is server configuration. Never build an allow-list from forwarded headers.
export function historySameOrigin(request: Pick<NextRequest, "headers" | "nextUrl">, appUrl = process.env.APP_URL) {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (!origin || origin === "null" || (site && site !== "same-origin")) return false;
  if (origin === request.nextUrl.origin) return true;
  if (!appUrl) return false;
  try {
    const publicUrl = new URL(appUrl);
    return publicUrl.protocol === "https:" && !publicUrl.username && !publicUrl.password &&
      publicUrl.origin === origin && request.headers.get("host")?.toLowerCase() === publicUrl.host;
  } catch {
    return false;
  }
}
