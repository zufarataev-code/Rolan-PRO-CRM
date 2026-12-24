import { createHash } from "node:crypto";
import { NextResponse } from "next/server";

/**
 * Owner, 2026-11-28: «чтобы CRM мгновенно открывалась». The working CRM reads
 * the whole workspace as one JSON on every open and after every change made by
 * anyone. When nothing changed since this browser's last copy, the server now
 * answers «not modified» (304, no body) and the browser reuses the copy it has,
 * instead of downloading the whole workspace again over a phone connection.
 *
 * The fingerprint is taken from the very bytes this viewer would receive, so
 * different roles, a role preview and directory changes can never share a copy.
 * Sign-in and role checks run before this; `private` keeps shared caches out.
 */
export function jsonWithEtag(body: unknown, ifNoneMatch: string | null) {
  const text = JSON.stringify(body);
  const etag = `"${createHash("sha1").update(text).digest("base64url")}"`;
  const headers = { "Cache-Control": "private, no-cache", ETag: etag };
  if (ifNoneMatch && ifNoneMatch.split(",").some((tag) => tag.trim().replace(/^W\//, "") === etag)) {
    return new NextResponse(null, { status: 304, headers });
  }
  return new NextResponse(text, { headers: { ...headers, "Content-Type": "application/json" } });
}
