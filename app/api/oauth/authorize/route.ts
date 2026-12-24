import { NextRequest, NextResponse } from "next/server";

import { aiAssistantEnabled, issueAiCode, normalizeScopes } from "@/features/ai-assistant/oauth";
import { ROLE_CODES } from "@/lib/auth/constants";
import { getRealRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

function page(body: string) {
  return new NextResponse(`<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>AI-ассистент</title></head><body style="font:16px/1.4 sans-serif;max-width:36rem;margin:3rem auto;padding:0 1rem">${body}</body></html>`, {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] || char);
}

export async function GET(request: NextRequest) {
  if (!(await aiAssistantEnabled())) return page("<p>AI-ассистент выключен. Владелец включает его в Настройки → AI-ассистент.</p>");
  const session = await getRealRequestSession(request);
  if (!session || !session.roles.includes(ROLE_CODES.OWNER)) {
    const next = encodeURIComponent(request.nextUrl.pathname + request.nextUrl.search);
    return NextResponse.redirect(new URL(`/login?next=${next}`, request.nextUrl.origin));
  }
  const query = request.nextUrl.searchParams;
  const client = await prisma.aiOauthClient.findFirst({ where: { client_id: query.get("client_id") || "", revoked_at: null } });
  const redirectUri = query.get("redirect_uri") || "";
  if (!client || !client.redirect_uris.includes(redirectUri) || query.get("code_challenge_method") !== "S256" || !query.get("code_challenge")) {
    return page("<p>Клиент или адрес возврата не подходит.</p>");
  }
  const hidden = ["client_id", "redirect_uri", "state", "code_challenge", "scope"].map((key) => `<input type="hidden" name="${key}" value="${escapeHtml(query.get(key) || "")}">`).join("");
  return page(`<h1>Разрешить доступ</h1><p><b>${escapeHtml(client.client_name)}</b> просит доступ к CRM от имени владельца.</p><form method="post">${hidden}<label><input type="checkbox" name="write" value="1"> Разрешить запись (без сообщений клиенту, без денег и без удаления)</label><p><button type="submit">Разрешить</button></p></form>`);
}

export async function POST(request: NextRequest) {
  if (!(await aiAssistantEnabled())) return page("<p>AI-ассистент выключен.</p>");
  const session = await getRealRequestSession(request);
  if (!session || !session.roles.includes(ROLE_CODES.OWNER)) return page("<p>Войдите как владелец.</p>");
  const form = await request.formData();
  const redirectUri = String(form.get("redirect_uri") || "");
  const scopes = normalizeScopes(String(form.get("scope") || "crm.read"), form.get("write") === "1");
  const code = await issueAiCode({
    clientId: String(form.get("client_id") || ""),
    redirectUri,
    challenge: String(form.get("code_challenge") || ""),
    ownerUserId: session.user.user_id,
    scopes,
  });
  if (!code) return page("<p>Не удалось выдать код.</p>");
  const target = new URL(redirectUri);
  target.searchParams.set("code", code);
  const state = String(form.get("state") || "");
  if (state) target.searchParams.set("state", state);
  return NextResponse.redirect(target);
}
