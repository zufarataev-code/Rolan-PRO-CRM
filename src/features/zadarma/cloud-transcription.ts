import { prisma } from "@/lib/db";

/**
 * Cloud speech-to-text for call recordings. The CRM server only streams the
 * recording to OpenAI and stores the text on the same call row the local
 * Whisper worker uses. Keys and call text are never logged.
 */

export const CLOUD_TRANSCRIBE_CONCURRENCY = 2;
export const OPENAI_AUDIO_LIMIT_BYTES = 24 * 1024 * 1024;
export const RECORDING_HARD_LIMIT_BYTES = 72 * 1024 * 1024;
const RETRY_DELAYS_MS = [1_000, 3_000, 9_000];

export type CallTranscriptionProvider = "cloud" | "local";
export type CallTranscriptionLanguage = "auto" | "ru" | "en";

type SettingsRow = { settings?: { callTranscription?: { provider?: unknown; language?: unknown } } };

function env(name: string) {
  return (process.env[name] ?? "").trim();
}

export function openaiTranscriptionKey() {
  return env("OPENAI_API_KEY");
}

export function openaiTranscriptionModel() {
  const requested = env("OPENAI_TRANSCRIBE_MODEL");
  return requested === "gpt-4o-mini-transcribe" || requested === "whisper-1" ? requested : "whisper-1";
}

export function ownerTranscriptionChoice(payload: unknown): { provider: CallTranscriptionProvider | null; language: CallTranscriptionLanguage } {
  const settings = payload && typeof payload === "object" ? (payload as SettingsRow).settings : undefined;
  const raw = settings?.callTranscription;
  const provider = raw?.provider === "cloud" || raw?.provider === "local" ? raw.provider : null;
  const language = raw?.language === "ru" || raw?.language === "en" ? raw.language : "auto";
  return { provider, language };
}

/** Owner setting wins. With no choice yet, cloud is used when the OpenAI key is on the server. */
export function resolveCallTranscriptionProvider(payload: unknown, openaiKey = openaiTranscriptionKey()): CallTranscriptionProvider {
  const choice = ownerTranscriptionChoice(payload).provider;
  if (choice === "local") return "local";
  if (choice === "cloud") return openaiKey ? "cloud" : "local";
  return openaiKey ? "cloud" : "local";
}

export async function loadCallTranscriptionChoice() {
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } });
  const payload = workspace?.payload ?? null;
  return {
    provider: resolveCallTranscriptionProvider(payload),
    language: ownerTranscriptionChoice(payload).language,
  };
}

export function splitAudioForOpenAI(bytes: Buffer, limit = OPENAI_AUDIO_LIMIT_BYTES) {
  if (bytes.byteLength <= limit) return [bytes];
  const chunks: Buffer[] = [];
  for (let offset = 0; offset < bytes.byteLength; offset += limit) {
    chunks.push(bytes.subarray(offset, Math.min(bytes.byteLength, offset + limit)));
  }
  return chunks;
}

async function readCapped(response: Response, limit: number) {
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > limit) throw new Error("recording_too_large");
  if (!response.body) {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > limit) throw new Error("recording_too_large");
    return buffer;
  }
  const reader = response.body.getReader();
  const parts: Buffer[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      throw new Error("recording_too_large");
    }
    parts.push(Buffer.from(value));
  }
  return Buffer.concat(parts, total);
}

export async function downloadRecordingCapped(url: string, limit = RECORDING_HARD_LIMIT_BYTES) {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error("recording_download_failed");
  const bytes = await readCapped(response, limit);
  if (bytes.byteLength < 1000) throw new Error("recording_empty");
  return { bytes, type: response.headers.get("content-type") || "audio/mpeg" };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function transcribeChunk(
  audio: Buffer,
  type: string,
  language: CallTranscriptionLanguage,
  fetcher: typeof fetch,
) {
  const key = openaiTranscriptionKey();
  if (!key) throw new Error("openai_not_configured");
  const extension = type.includes("wav") ? "wav" : "mp3";
  let lastStatus = 0;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(audio)], { type }), `call.${extension}`);
    form.append("model", openaiTranscriptionModel());
    form.append("response_format", "text");
    if (language !== "auto") form.append("language", language);
    try {
      const response = await fetcher("https://api.openai.com/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}` },
        body: form,
        signal: AbortSignal.timeout(120_000),
        cache: "no-store",
      });
      lastStatus = response.status;
      if (response.ok) return (await response.text()).trim();
      if (response.status !== 429 && response.status < 500) break;
    } catch {
      lastStatus = 0;
    }
    if (attempt < RETRY_DELAYS_MS.length) await sleep(RETRY_DELAYS_MS[attempt]);
  }
  const error = new Error(lastStatus === 401 ? "openai_key_rejected" : lastStatus === 429 ? "openai_rate_limited" : "transcription_failed");
  throw error;
}

type CloudHolder = {
  active: number;
  waiters: Array<() => void>;
  inflight: Map<string, Promise<string>>;
};

function holder(): CloudHolder {
  const root = globalThis as unknown as { __rolanproCloudTranscription?: CloudHolder };
  root.__rolanproCloudTranscription ??= { active: 0, waiters: [], inflight: new Map() };
  return root.__rolanproCloudTranscription;
}

async function withCloudSlot<T>(work: () => Promise<T>) {
  const state = holder();
  if (state.active >= CLOUD_TRANSCRIBE_CONCURRENCY) {
    await new Promise<void>((resolve) => state.waiters.push(resolve));
  }
  state.active += 1;
  try {
    return await work();
  } finally {
    state.active -= 1;
    state.waiters.shift()?.();
  }
}

export function resetCloudTranscriptionForTests() {
  const state = holder();
  state.active = 0;
  state.waiters = [];
  state.inflight.clear();
}

/** One transcript per call id. A second caller waits for the first instead of paying twice. */
export async function transcribeRecordingUrl(
  callId: string,
  recordingUrl: string,
  language: CallTranscriptionLanguage = "auto",
  fetcher: typeof fetch = fetch,
) {
  const state = holder();
  const pending = state.inflight.get(callId);
  if (pending) return pending;
  const work = withCloudSlot(async () => {
    const audio = await downloadRecordingCapped(recordingUrl);
    const pieces: string[] = [];
    for (const chunk of splitAudioForOpenAI(audio.bytes)) {
      const text = await transcribeChunk(chunk, audio.type, language, fetcher);
      if (text) pieces.push(text);
    }
    const transcript = pieces.join("\n").trim();
    if (!transcript) throw new Error("transcription_empty");
    return transcript;
  }).finally(() => {
    state.inflight.delete(callId);
  });
  state.inflight.set(callId, work);
  return work;
}
