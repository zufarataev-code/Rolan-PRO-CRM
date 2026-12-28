import convert from "heic-convert";
import sharp from "sharp";

/** iPhone photos are often HEIC and larger than 5 MB. The saved portrait stays a small JPEG. */
export const STAFF_PHOTO_MAX_BYTES = 20 * 1024 * 1024;
export const STAFF_PHOTO_SIZE = 200;

export class StaffPhotoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StaffPhotoError";
  }
}

function brandAt(bytes: Buffer, offset: number) {
  return bytes.subarray(offset, offset + 4).toString("ascii");
}

export function staffPhotoKind(bytes: Buffer): "jpeg" | "png" | "webp" | "heic" | null {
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
  if (staffPhotoKind(bytes) !== "heic") return bytes;
  // sharp can name a HEIC file, but this server build cannot decode iPhone HEVC pixels.
  const converted = await convert({ buffer: bytes, format: "JPEG", quality: 0.9 });
  return Buffer.from(converted);
}

/** Square portrait for the employee card, the phone bar, and the installer greeting. */
export async function prepareStaffPhoto(bytes: Buffer): Promise<string> {
  if (!bytes.length) throw new StaffPhotoError("Файл пустой.");
  if (bytes.length > STAFF_PHOTO_MAX_BYTES) throw new StaffPhotoError("Фото больше 20 МБ. Выберите снимок поменьше.");
  if (!staffPhotoKind(bytes)) throw new StaffPhotoError("Нужен снимок JPG, PNG, WebP или HEIC с телефона.");
  try {
    const decoded = await jpegBytes(bytes);
    const portrait = await sharp(decoded, { failOn: "none" })
      .rotate()
      .resize(STAFF_PHOTO_SIZE, STAFF_PHOTO_SIZE, { fit: "cover", position: "centre" })
      .jpeg({ quality: 70 })
      .toBuffer();
    return `data:image/jpeg;base64,${portrait.toString("base64")}`;
  } catch (error) {
    if (error instanceof StaffPhotoError) throw error;
    throw new StaffPhotoError("Не удалось прочитать фотографию. Выберите другой снимок.");
  }
}
