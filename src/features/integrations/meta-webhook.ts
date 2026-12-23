import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { verifyMetaSignature } from "./meta-lead-ads-core";

const MAX_BODY = 128 * 1024;

export function metaChallenge(request: Request, token: string | undefined) {
  if (!token) return new NextResponse(null, { status: 503 });
  const params = new URL(request.url).searchParams;
  const supplied = Buffer.from(params.get("hub.verify_token") || "");
  const expected = Buffer.from(token);
  const challenge = params.get("hub.challenge") || "";
  if (params.get("hub.mode") !== "subscribe" || supplied.length !== expected.length || !timingSafeEqual(supplied, expected) || !/^\d{1,100}$/.test(challenge)) return new NextResponse(null, { status: 403 });
  return new NextResponse(challenge, { headers: { "content-type": "text/plain", "cache-control": "no-store" } });
}

export async function signedMetaBody(request: Request, secret: string) {
  if (Number(request.headers.get("content-length")) > MAX_BODY) return new NextResponse(null, { status: 413 });
  const chunks: Uint8Array[] = [], reader = request.body?.getReader();
  let bytes = 0;
  if (reader) while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > MAX_BODY) { await reader.cancel(); return new NextResponse(null, { status: 413 }); }
    chunks.push(value);
  }
  const raw = Buffer.concat(chunks);
  if (!verifyMetaSignature(raw, request.headers.get("x-hub-signature-256"), secret)) return NextResponse.json({ ok: false, error: "invalid_signature" }, { status: 401 });
  let input: unknown;
  try { input = JSON.parse(raw.toString("utf8")); } catch { return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 }); }
  return { input };
}
