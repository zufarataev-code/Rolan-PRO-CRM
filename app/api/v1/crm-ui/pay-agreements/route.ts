import type { NextRequest } from "next/server";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { verifyPassword } from "@/lib/auth/password";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { agreementDigest, normalizedName, parseAgreement, validId } from "@/features/manager-pay-agreements/model";

export const dynamic = "force-dynamic";
const roles = [ROLE_CODES.OWNER, ROLE_CODES.MANAGER] as const;

export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, roles);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Доступ закрыт.");
  const {session} = auth;
  if ("viaApiKey" in session && session.viaApiKey) return apiError(403, "human_session_required", "Откройте личный кабинет.");
  const owner = session.roles.includes(ROLE_CODES.OWNER) && !session.preview;
  if (request.nextUrl.searchParams.get("summary") === "1") {
    const result = await prisma.$queryRaw<Array<{count:number}>>`
      SELECT COUNT(*)::int AS count FROM manager_pay_agreements a
      WHERE employee_signed_at IS NULL AND NOT EXISTS (SELECT 1 FROM manager_pay_agreements b WHERE b.subject_id=a.subject_id AND b.effective_month=a.effective_month AND (b.created_at,b.id)>(a.created_at,a.id)) AND (${owner}::boolean OR subject_id = ${session.user.user_id}::uuid)`;
    const response = apiSuccess({pending:result[0]?.count ?? 0});
    response.headers.set("Cache-Control","no-store");
    return response;
  }
  // A manager can see only agreements addressed to his authenticated user id.
  const agreements = await prisma.$queryRaw<Array<Record<string,unknown>>>`
    SELECT id, subject_id, effective_month, legal_name, jurisdiction, relationship, document, digest,
      owner_signed_name, owner_signed_at, employee_signed_name, employee_signed_at,
      NOT EXISTS (SELECT 1 FROM manager_pay_agreements b WHERE b.subject_id=a.subject_id AND b.effective_month=a.effective_month AND (b.created_at,b.id)>(a.created_at,a.id)) AS current_version
    FROM manager_pay_agreements a
    WHERE (${owner}::boolean OR subject_id = ${session.user.user_id}::uuid)
    ORDER BY created_at DESC`;
  const employees = owner ? await prisma.user.findMany({where:{is_active:true,user_accesses:{some:{is_active:true,role:{code:ROLE_CODES.MANAGER}}}},select:{user_id:true,full_name:true},orderBy:{full_name:"asc"}}) : [];
  const response = apiSuccess({agreements, employees, owner, canSign: !session.preview});
  response.headers.set("Cache-Control","no-store");
  return response;
}

export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, roles);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Доступ закрыт.");
  const {session} = auth;
  if (session.preview || ("viaApiKey" in session && session.viaApiKey) || session.user.must_change_password || !session.user.password_hash) return apiError(403,"human_session_required","Подпись возможна только из своего кабинета.");
  const raw = await request.json().catch(() => null) as Record<string,unknown> | null;
  if (!raw || raw.consent !== true || typeof raw.password !== "string" || raw.password.length > 1024 ||
      typeof raw.name !== "string" || raw.name.trim().length < 3 || raw.name.length > 160) return apiError(400,"invalid_signature","Нужны полное имя, согласие и пароль.");
  if (!verifyPassword(raw.password,session.user.password_hash)) return apiError(403,"invalid_password","Пароль не подтверждён.");
  const name = raw.name.trim();
  if (raw.action === "publish") {
    if (!session.roles.includes(ROLE_CODES.OWNER)) return apiError(403,"forbidden","Только владелец.");
    const version = parseAgreement(raw);
    if (!version) return apiError(400,"invalid_agreement","Проверьте реквизиты, период и полный текст.");
    if (version.subjectId === session.user.user_id) return apiError(400,"invalid_recipient","Выберите сотрудника.");
    const employee = await prisma.user.findFirst({where:{user_id:version.subjectId,is_active:true,user_accesses:{some:{is_active:true,role:{code:ROLE_CODES.MANAGER}}}},select:{user_id:true}});
    if (!employee) return apiError(404,"invalid_recipient","Менеджер не найден.");
    const digest = agreementDigest(version);
    const rows = await prisma.$queryRaw<Array<{id:string}>>`
      INSERT INTO manager_pay_agreements (subject_id,owner_id,effective_month,legal_name,jurisdiction,relationship,document,digest,owner_signed_name)
      VALUES (${version.subjectId}::uuid,${session.user.user_id}::uuid,${version.effectiveMonth},${version.legalName},${version.jurisdiction},${version.relationship},${version.document},${digest},${name})
      ON CONFLICT (subject_id,effective_month,digest) DO NOTHING RETURNING id`;
    return rows.length ? apiSuccess({id:rows[0].id,digest}) : apiError(409,"duplicate_version","Эта редакция уже опубликована.");
  }
  if (raw.action !== "sign" || !session.roles.includes(ROLE_CODES.MANAGER) || session.roles.includes(ROLE_CODES.OWNER) ||
      typeof raw.id !== "string" || !validId(raw.id) || typeof raw.digest !== "string" || !/^[0-9a-f]{64}$/.test(raw.digest)) return apiError(400,"invalid_signature","Редакция не определена.");
  const entries = await prisma.$queryRaw<Array<{legal_name:string}>>`
    SELECT legal_name FROM manager_pay_agreements WHERE id=${raw.id}::uuid AND subject_id=${session.user.user_id}::uuid AND digest=${raw.digest}`;
  if (!entries.length) return apiError(404,"agreement_not_found","Соглашение не найдено.");
  if (normalizedName(name) !== normalizedName(entries[0].legal_name)) return apiError(400,"name_mismatch","Введите полное имя из соглашения.");
  // Atomic conditional update: no replay, no signing for someone else, no changes to immutable text.
  const changed = await prisma.$executeRaw`
    UPDATE manager_pay_agreements a SET employee_signed_name=${name}, employee_signed_at=CURRENT_TIMESTAMP
    WHERE id=${raw.id}::uuid AND subject_id=${session.user.user_id}::uuid AND digest=${raw.digest} AND employee_signed_at IS NULL AND NOT EXISTS (SELECT 1 FROM manager_pay_agreements b WHERE b.subject_id=a.subject_id AND b.effective_month=a.effective_month AND (b.created_at,b.id)>(a.created_at,a.id))`;
  return changed === 1 ? apiSuccess({signed:true}) : apiError(409,"version_unavailable","Редакция уже подписана или заменена новой.");
}
