import { createHash } from "node:crypto";

/**
 * Owner, 2026-12-18: «СРМ тормозит … что то нужно делать с этим» (on site, iPad, a measurement).
 *
 * Every photo uploaded to a project is kept in storage (`url`, `key`) and, beside it, a 480px
 * preview written straight into the workspace as a data: picture (`dataUrl`, tens of KB each).
 * The working CRM downloads the whole workspace on every open and after every change anyone
 * makes, and sends the whole workspace back on every save — so every preview of every project
 * travelled to and from the phone on each tap, and the copy kept on the device for an instant
 * open no longer fit into the phone's storage.
 *
 * The browser now receives such a preview as a short address of this server instead
 * (`/api/v1/legacy-crm/thumb/<fingerprint>`), which it shows like any picture and loads only
 * when the picture is on screen. On save the address is put back to the very preview stored
 * on the server, so the saved workspace keeps exactly the data it had: nothing is moved or
 * migrated, and a rollback needs nothing.
 *
 * Only previews of stored files are replaced (an object whose `dataUrl` is a data: picture and
 * which has its own `url`). Pictures with no stored file (a photo taken while storage did not
 * answer, signatures, employee portraits) stay inside the workspace as before.
 */

export const THUMB_PATH = "/api/v1/legacy-crm/thumb/";
/** Smaller previews are not worth a separate request. */
export const THUMB_MIN_LENGTH = 2048;

type Index = { byHash: Map<string, string>; byValue: Map<string, string> };

function fingerprint(value: string) {
  return createHash("sha256").update(value).digest("base64url");
}

// Only raster pictures leave the workspace as addresses: an SVG (or any other image type) can
// carry a script, so it stays inline as before and is never served from our own address.
const RASTER_PREVIEW = /^data:image\/(?:jpeg|png|webp|gif);base64,/;

function isStoredPreview(record: Record<string, unknown>) {
  const dataUrl = record.dataUrl;
  return (
    typeof dataUrl === "string" &&
    dataUrl.length >= THUMB_MIN_LENGTH &&
    RASTER_PREVIEW.test(dataUrl) &&
    typeof record.url === "string" &&
    record.url.length > 0
  );
}

function collect(value: unknown, index: Index, previous: Index | null) {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) collect(item, index, previous);
    return;
  }
  const record = value as Record<string, unknown>;
  if (isStoredPreview(record)) {
    const dataUrl = record.dataUrl as string;
    if (!index.byValue.has(dataUrl)) {
      // A save changes one project: the previews of the others keep their fingerprints.
      const hash = previous?.byValue.get(dataUrl) ?? fingerprint(dataUrl);
      index.byValue.set(dataUrl, hash);
      index.byHash.set(hash, dataUrl);
    }
  }
  for (const item of Object.values(record)) collect(item, index, previous);
}

/** The previews of one stored workspace, built once per revision (the fingerprints are not free). */
let cached: { revision: number; index: Index } | null = null;

export function thumbIndex(payload: unknown, revision?: number): Index {
  if (revision !== undefined && cached?.revision === revision) return cached.index;
  const index: Index = { byHash: new Map(), byValue: new Map() };
  collect(payload, index, cached?.index ?? null);
  if (revision !== undefined) cached = { revision, index };
  return index;
}

/** The index of this revision if it is already built, so a preview does not read the whole workspace. */
export function cachedThumbIndex(revision: number): Index | null {
  return cached?.revision === revision ? cached.index : null;
}

/** Test hook: forget the cached index. */
export function resetThumbIndex() {
  cached = null;
}

function stub(value: unknown, index: Index): unknown {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    let copy: unknown[] | null = null;
    for (let i = 0; i < value.length; i += 1) {
      const next = stub(value[i], index);
      if (next !== value[i]) {
        copy ??= value.slice();
        copy[i] = next;
      }
    }
    return copy ?? value;
  }
  const record = value as Record<string, unknown>;
  let copy: Record<string, unknown> | null = null;
  if (isStoredPreview(record)) {
    const dataUrl = record.dataUrl as string;
    let hash = index.byValue.get(dataUrl);
    if (!hash) {
      hash = fingerprint(dataUrl);
      index.byValue.set(dataUrl, hash);
      index.byHash.set(hash, dataUrl);
    }
    copy = { ...record, dataUrl: THUMB_PATH + hash };
  }
  for (const [key, item] of Object.entries(record)) {
    if (key === "dataUrl" && copy) continue;
    const next = stub(item, index);
    if (next !== item) {
      copy ??= { ...record };
      copy[key] = next;
    }
  }
  return copy ?? value;
}

/** The workspace as the browser receives it: previews of stored photos as addresses. Never changes `payload`. */
export function stubWorkspaceThumbs(payload: unknown, index: Index): unknown {
  return stub(payload, index);
}

function restore(value: unknown, index: Index, missing: string[]): unknown {
  if (typeof value === "string") {
    if (!value.startsWith(THUMB_PATH)) return value;
    const original = index.byHash.get(value.slice(THUMB_PATH.length));
    if (original) return original;
    missing.push(value);
    return value;
  }
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    let copy: unknown[] | null = null;
    for (let i = 0; i < value.length; i += 1) {
      const next = restore(value[i], index, missing);
      if (next !== value[i]) {
        copy ??= value.slice();
        copy[i] = next;
      }
    }
    return copy ?? value;
  }
  let copy: Record<string, unknown> | null = null;
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    const next = restore(item, index, missing);
    if (next !== item) {
      copy ??= { ...(value as Record<string, unknown>) };
      copy[key] = next;
    }
  }
  return copy ?? value;
}

/**
 * A save from the browser: every preview address is put back to the preview stored on the
 * server. `missing` lists addresses with no stored preview (they are left as they are).
 */
export function restoreWorkspaceThumbs(incoming: unknown, index: Index): { payload: unknown; missing: string[] } {
  const missing: string[] = [];
  return { payload: restore(incoming, index, missing), missing };
}

/** The bytes and type of one stored preview. */
export function decodePreview(dataUrl: string): { type: string; body: Buffer } | null {
  const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.*)$/s.exec(dataUrl);
  if (!match) return null;
  return { type: match[1], body: Buffer.from(match[2], "base64") };
}
