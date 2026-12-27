import { Prisma } from "@prisma/client";
import type { NextRequest } from "next/server";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { historySameOrigin } from "@/lib/http/history-origin";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { buildHistoricalAnalytics } from "@/features/client-history/analytics";
import { historicalProject, historicalSourceProject } from "@/features/client-history/project-match";
import { isHistory, maxBytes, clientSummary } from "@/features/client-history/validate";

export const dynamic = "force-dynamic";
const workspace_id = "owner-client-history-v1";
async function owner(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok)
    return {
      error: apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Требуется доступ владельца."),
    };
  if (auth.session.preview || ("viaApiKey" in auth.session && auth.session.viaApiKey))
    return { error: apiError(403, "forbidden", "Откройте раздел из рабочего окна владельца.") };
  return { userId: auth.session.user.user_id };
}
function result(value: unknown) {
  const response = apiSuccess(value);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
export async function GET(request: NextRequest) {
  const access = await owner(request);
  if (access.error) return access.error;
  const record = await prisma.legacyWorkspace.findUnique({
    where: { workspace_id },
    select: { payload: true, revision: true },
  });
  if (!record && request.nextUrl.searchParams.get("view") === "analytics") return result({ history: null });
  if (!record && ["project","source_project"].includes(request.nextUrl.searchParams.get("view")??"")) return result({ project: null });
  if (!record)
    return result(
      request.nextUrl.searchParams.get("view") === "summary"
        ? { clients: {} }
        : { snapshot: null, revision: 0 },
    );
  if (!isHistory(record.payload))
    return apiError(409, "invalid_history", "Не удалось проверить сохранённую историю.");
  if (request.nextUrl.searchParams.get("view") === "analytics") return result({ history: buildHistoricalAnalytics(record.payload) });
  if (["project","source_project"].includes(request.nextUrl.searchParams.get("view")??"")) {
    const primary = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } });
    return result({ project: request.nextUrl.searchParams.get("view")==="source_project"
      ? historicalSourceProject(record.payload,primary?.payload,request.nextUrl.searchParams.get("source_id")||"")
      : historicalProject(record.payload, primary?.payload, request.nextUrl.searchParams.get("project_id") || "") });
  }
  if (request.nextUrl.searchParams.get("view") === "summary")
    return result({ clients: clientSummary(record.payload) });
  return result({ snapshot: record.payload, revision: record.revision });
}
export async function POST(request: NextRequest) {
  const access = await owner(request);
  if (access.error) return access.error;
  if (
    !historySameOrigin(request) ||
    request.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    return apiError(403, "forbidden", "Откройте импорт в CRM.");
  const tooLarge = () => apiError(413, "history_size", "Файл превышает допустимый размер.");
  if (Number(request.headers.get("content-length")) > maxBytes + 256) return tooLarge();
  const reader = request.body?.getReader();
  if (!reader) return apiError(400, "empty", "Нет файла.");
  const decoder = new TextDecoder();
  let body = "",
    size = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.byteLength;
    if (size > maxBytes + 256) {
      await reader.cancel();
      return tooLarge();
    }
    body += decoder.decode(part.value, { stream: true });
  }
  let input;
  try {
    input = JSON.parse(body + decoder.decode());
  } catch {
    return apiError(400, "invalid_json", "Файл повреждён.");
  }
  if (
    !Number.isSafeInteger(input?.revision) ||
    input.revision < 0 ||
    input?.action !== "save" ||
    !isHistory(input.snapshot)
  )
    return apiError(400, "invalid_history", "Проверьте формат, номера счетов и площади.");
  const data = { updated_by: access.userId, payload: input.snapshot as unknown as Prisma.InputJsonValue };
  const conflict = () =>
    apiError(409, "revision", "История изменилась в другом окне. Обновите страницу и сверьте данные.");
  if (input.revision === 0) {
    const saved = await prisma.legacyWorkspace.createMany({
      data: [{ workspace_id, ...data }],
      skipDuplicates: true,
    });
    if (!saved.count) return conflict();
  } else {
    const saved = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id, revision: input.revision },
      data: { ...data, revision: { increment: 1 } },
    });
    if (!saved.count) return conflict();
  }
  return result({ revision: input.revision + 1 });
}
