import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import convert from "heic-convert";
import sharp from "sharp";

import { localMediaPath } from "@/lib/storage/local";
import { buildStorageKey, getSpacesConfig, isValidStorageKey, presignUrl } from "@/lib/storage/spaces";

export const ACADEMY_PHOTO_MAX_BYTES = 20 * 1024 * 1024;
export const ACADEMY_VIDEO_MAX_BYTES = 100 * 1024 * 1024;
export const ACADEMY_MEDIA_SCOPE = "academy-installer";

export class AcademyMediaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AcademyMediaError";
  }
}

function brandAt(bytes: Buffer, offset: number) {
  return bytes.subarray(offset, offset + 4).toString("ascii");
}

/** Same HEIC detection as the employee-photo conversion. */
export function academyPhotoKind(bytes: Buffer): "jpeg" | "png" | "webp" | "heic" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  if (bytes.length >= 12 && brandAt(bytes, 0) === "RIFF" && brandAt(bytes, 8) === "WEBP") return "webp";
  if (bytes.length >= 12 && brandAt(bytes, 4) === "ftyp") {
    const brands = bytes.subarray(8, Math.min(bytes.length, 64)).toString("ascii");
    if (/heic|heix|heif|hevc|hevx|mif1|msf1/.test(brands)) return "heic";
  }
  return null;
}

async function jpegBytes(bytes: Buffer) {
  if (academyPhotoKind(bytes) !== "heic") return bytes;
  const converted = await convert({ buffer: bytes, format: "JPEG", quality: 0.9 });
  return Buffer.from(converted);
}

/** Step photo: HEIC and large phone JPEGs become a readable JPEG, not a tiny portrait. */
export async function prepareAcademyPhoto(bytes: Buffer): Promise<Buffer> {
  if (!bytes.length) throw new AcademyMediaError("Файл пустой.");
  if (bytes.length > ACADEMY_PHOTO_MAX_BYTES) throw new AcademyMediaError("Фото больше 20 МБ.");
  if (!academyPhotoKind(bytes)) throw new AcademyMediaError("Нужен снимок JPG, PNG, WebP или HEIC.");
  try {
    const decoded = await jpegBytes(bytes);
    return await sharp(decoded, { failOn: "none" })
      .rotate()
      .resize(1280, 1280, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82 })
      .toBuffer();
  } catch (error) {
    if (error instanceof AcademyMediaError) throw error;
    throw new AcademyMediaError("Не удалось прочитать фотографию.");
  }
}

function run(command: string, args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    child.stderr.on("data", (chunk) => { err += String(chunk); });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve() : reject(new Error(err.slice(-400) || `${command} failed`)));
  });
}

export async function ffmpegAvailable() {
  try {
    await run("ffmpeg", ["-version"]);
    return true;
  } catch {
    return false;
  }
}

/** H.264 MP4 plus a poster frame when ffmpeg is on the server. */
export async function prepareAcademyVideo(bytes: Buffer, fileName: string): Promise<{ video: Buffer; poster: Buffer | null; contentType: string; fileName: string }> {
  if (!bytes.length) throw new AcademyMediaError("Файл пустой.");
  if (bytes.length > ACADEMY_VIDEO_MAX_BYTES) throw new AcademyMediaError("Видео больше 100 МБ.");
  const lower = fileName.toLowerCase();
  if (!/\.(mp4|mov|m4v)$/.test(lower) && !bytes.subarray(4, 8).equals(Buffer.from("ftyp"))) {
    throw new AcademyMediaError("Нужно видео MP4 или MOV с телефона.");
  }
  if (!(await ffmpegAvailable())) {
    return { video: bytes, poster: null, contentType: lower.endsWith(".mov") ? "video/quicktime" : "video/mp4", fileName };
  }
  const dir = await mkdtemp(path.join(tmpdir(), "academy-video-"));
  const input = path.join(dir, lower.endsWith(".mov") ? "in.mov" : "in.mp4");
  const output = path.join(dir, "out.mp4");
  const poster = path.join(dir, "poster.jpg");
  try {
    await writeFile(input, bytes);
    await run("ffmpeg", ["-y", "-i", input, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-c:a", "aac", "-ac", "2", output]);
    await run("ffmpeg", ["-y", "-i", output, "-frames:v", "1", poster]);
    return { video: await readFile(output), poster: await readFile(poster), contentType: "video/mp4", fileName: "step.mp4" };
  } catch {
    return { video: bytes, poster: null, contentType: lower.endsWith(".mov") ? "video/quicktime" : "video/mp4", fileName };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export function academyMediaUrl(key: string) {
  return `/api/v1/legacy-crm/academy-media?key=${encodeURIComponent(key)}`;
}

export async function storeAcademyMedia(bytes: Buffer, fileName: string, contentType: string) {
  const key = buildStorageKey({ scope: ACADEMY_MEDIA_SCOPE, fileName });
  const config = getSpacesConfig();
  if (config) {
    const url = presignUrl({ config, method: "PUT", key, expiresSeconds: 120 });
    const response = await fetch(url, { method: "PUT", body: new Uint8Array(bytes), headers: { "content-type": contentType } });
    if (!response.ok) throw new AcademyMediaError("Не удалось сохранить файл.");
    return key;
  }
  const target = localMediaPath(key);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, bytes);
  await writeFile(`${target}.type`, contentType);
  return key;
}

export function isAcademyMediaKey(key: string) {
  return isValidStorageKey(key) && key.startsWith(`crm/${ACADEMY_MEDIA_SCOPE}/`);
}

export function parseByteRange(header: string | null, size: number) {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const start = match[1] ? Number(match[1]) : 0;
  const end = match[2] ? Number(match[2]) : size - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start || start >= size) return null;
  return { start, end: Math.min(end, size - 1) };
}
