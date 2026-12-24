import convert from "heic-convert";
import sharp from "sharp";

import { staffPhotoKind } from "@/features/team/staff-photo";

/** Claim photos stay large enough to see a bubble, a chip, or a Smart panel. */
export const CLAIM_PHOTO_MAX_BYTES = 20 * 1024 * 1024;
export const CLAIM_PHOTO_MAX_SIDE = 2048;

export class ClaimPhotoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClaimPhotoError";
  }
}

/** iPhone HEIC becomes a JPEG the CRM can show. Other photos are resized, not cropped. */
export async function prepareClaimPhoto(bytes: Buffer): Promise<string> {
  if (!bytes.length) throw new ClaimPhotoError("Файл пустой.");
  if (bytes.length > CLAIM_PHOTO_MAX_BYTES) throw new ClaimPhotoError("Фото больше 20 МБ. Выберите снимок поменьше.");
  const kind = staffPhotoKind(bytes);
  if (!kind) throw new ClaimPhotoError("Нужен снимок JPG, PNG, WebP или HEIC с телефона.");
  try {
    const decoded = kind === "heic"
      ? Buffer.from(await convert({ buffer: bytes, format: "JPEG", quality: 0.9 }))
      : bytes;
    const photo = await sharp(decoded, { failOn: "none" })
      .rotate()
      .resize(CLAIM_PHOTO_MAX_SIDE, CLAIM_PHOTO_MAX_SIDE, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82 })
      .toBuffer();
    return `data:image/jpeg;base64,${photo.toString("base64")}`;
  } catch (error) {
    if (error instanceof ClaimPhotoError) throw error;
    throw new ClaimPhotoError("Не удалось прочитать фотографию. Выберите другой снимок.");
  }
}
