/** Data IDs are encoded once in URLs and decoded once for lookup in the working CRM. */
export function decodeWorkingRecordId(piece: string): string | null {
  try {
    const id = decodeURIComponent(piece);
    return id && id !== "." && id !== ".." && id.length <= 160 && !/[\u0000-\u001f\u007f/#?]/.test(id) ? id : null;
  } catch {
    return null;
  }
}
