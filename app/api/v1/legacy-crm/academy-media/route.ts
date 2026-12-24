import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { Readable } from "node:stream";

import { NextRequest, NextResponse } from "next/server";

import {
  AcademyMediaError,
  academyMediaUrl,
  isAcademyMediaKey,
  parseByteRange,
  prepareAcademyPhoto,
  prepareAcademyVideo,
  storeAcademyMedia,
} from "@/features/legacy-crm/academy-media";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { localMediaPath } from "@/lib/storage/local";
import { getSpacesConfig, presignUrl } from "@/lib/storage/spaces";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UPLOAD_ROLES = [ROLE_CODES.OWNER, ROLE_CODES.INSTALLER] as const;

export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, UPLOAD_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Войдите, чтобы загрузить файл.");

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const kind = String(form?.get("kind") || "");
  if (!(file instanceof File)) return apiError(400, "invalid_input", "Выберите файл.");

  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    if (kind === "photo") {
      const photo = await prepareAcademyPhoto(bytes);
      const key = await storeAcademyMedia(photo, "step.jpg", "image/jpeg");
      return apiSuccess({ kind: "photo", url: academyMediaUrl(key), key });
    }
    if (kind === "video") {
      const prepared = await prepareAcademyVideo(bytes, file.name || "step.mp4");
      const key = await storeAcademyMedia(prepared.video, prepared.fileName, prepared.contentType);
      let poster = "";
      if (prepared.poster) {
        const posterKey = await storeAcademyMedia(prepared.poster, "poster.jpg", "image/jpeg");
        poster = academyMediaUrl(posterKey);
      }
      return apiSuccess({ kind: "video", url: academyMediaUrl(key), poster, key });
    }
    return apiError(400, "invalid_input", "Нужно фото или видео.");
  } catch (error) {
    const message = error instanceof AcademyMediaError ? error.message : "Не удалось загрузить файл.";
    return apiError(400, "invalid_media", message);
  }
}

export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request);
  if (!auth.ok) return apiError(401, auth.reason, "Sign in required.");
  const key = request.nextUrl.searchParams.get("key") || "";
  if (!isAcademyMediaKey(key)) return apiError(400, "invalid_key", "Invalid file key.");

  const config = getSpacesConfig();
  if (config) {
    const url = presignUrl({ config, method: "GET", key, expiresSeconds: 3600 });
    return NextResponse.redirect(url, { status: 302, headers: { "cache-control": "private, max-age=300" } });
  }

  const file = localMediaPath(key);
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return apiError(404, "not_found", "File not found.");
  const contentType = (await readFile(`${file}.type`, "utf8").catch(() => "")).trim() || "application/octet-stream";
  const range = parseByteRange(request.headers.get("range"), info.size);
  const headers: Record<string, string> = {
    "content-type": contentType,
    "accept-ranges": "bytes",
    "cache-control": "private, max-age=300",
    "x-content-type-options": "nosniff",
  };
  if (!range) {
    headers["content-length"] = String(info.size);
    return new NextResponse(Readable.toWeb(createReadStream(file)) as unknown as ReadableStream, { status: 200, headers });
  }
  headers["content-length"] = String(range.end - range.start + 1);
  headers["content-range"] = `bytes ${range.start}-${range.end}/${info.size}`;
  return new NextResponse(Readable.toWeb(createReadStream(file, { start: range.start, end: range.end })) as unknown as ReadableStream, { status: 206, headers });
}
