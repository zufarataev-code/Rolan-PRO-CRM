import { Prisma } from "@prisma/client";

import { ANTHROPIC_MODELS, type AnthropicModel, parseAnthropicRequest, requestAnthropicMessageWithUsage } from "@/lib/anthropic/client";
import { prisma } from "@/lib/db";

import {
  CALL_ANALYSIS_SYSTEM_PROMPT,
  buildCallAnalysisPrompt,
  type CallAnalysis,
  type CallAnalysisTagOption,
  parseCallAnalysis,
  reviewUsage,
} from "./call-analysis-core";
import {
  clearLocalTranscriptionResult,
  enqueueLocalTranscription,
  estimateWaitSeconds,
  localTranscriberInstalled,
  localTranscriberSpeed,
  readLocalTranscriptionJob,
  waitsForNight,
} from "./local-transcription";
import {
  downloadRecordingCapped,
  loadCallTranscriptionChoice,
  transcribeRecordingUrl,
} from "./cloud-transcription";
import { getZadarmaRecordingLink } from "./service";

const MAX_AUDIO_BYTES = 24 * 1024 * 1024;

export class CallAnalysisError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

function env(name: string) {
  return (process.env[name] ?? "").trim();
}

export type TranscribeProvider = "local" | "cloud";

export function callAnalysisConfig() {
  const anthropicKey = env("ANTHROPIC_API_KEY");
  const openaiKey = env("OPENAI_API_KEY");
  const requested = env("ANTHROPIC_CALL_REVIEW_MODEL");
  const model: AnthropicModel = ANTHROPIC_MODELS.includes(requested as AnthropicModel)
    ? (requested as AnthropicModel)
    : "claude-sonnet-4-6";
  return {
    anthropicKey,
    openaiKey,
    model,
    transcribeModel: env("OPENAI_TRANSCRIBE_MODEL") || "whisper-1",
  };
}

export async function callAnalysisRuntime() {
  const config = callAnalysisConfig();
  const choice = await loadCallTranscriptionChoice();
  const provider: TranscribeProvider = choice.provider;
  return {
    ...config,
    provider,
    language: choice.language,
    ready: config.anthropicKey.startsWith("sk-ant-") && (provider === "local" || Boolean(config.openaiKey)),
  };
}

export type StoredCallAnalysis = {
  status?: "done";
  pbxCallId: string;
  analysis: CallAnalysis | null;
  analyzedAt: string | null;
  transcript: string | null;
};

/** The recording waits for the self-hosted transcriber; the owner asks again (the CRM polls) to get the review. */
export type QueuedCallAnalysis = {
  status: "queued";
  pbxCallId: string;
  stage: "queued" | "working";
  waitsForNight: boolean;
  etaSeconds: number;
  secondsPerAudioMinute: number | null;
  workerInstalled: boolean;
};

function toStored(row: { pbx_call_id: string; analysis: Prisma.JsonValue | null; analyzed_at: Date | null; transcript: string | null }): StoredCallAnalysis {
  return {
    status: "done",
    pbxCallId: row.pbx_call_id,
    analysis: (row.analysis as CallAnalysis | null) ?? null,
    analyzedAt: row.analyzed_at ? row.analyzed_at.toISOString() : null,
    transcript: row.transcript,
  };
}

export async function getStoredCallAnalysis(pbxCallId: string) {
  const row = await prisma.zadarmaCall.findUnique({
    where: { pbx_call_id: pbxCallId },
    select: { pbx_call_id: true, analysis: true, analyzed_at: true, transcript: true },
  });
  return row ? toStored(row) : null;
}

async function fetchRecording(pbxCallId: string) {
  const link = await getZadarmaRecordingLink(pbxCallId, 600).catch((error: unknown) => {
    throw new CallAnalysisError("recording_unavailable", error instanceof Error ? error.message : "Запись недоступна.", 404);
  });
  return link.url;
}

async function cloudTranscript(pbxCallId: string, language: "auto" | "ru" | "en") {
  const stored = await prisma.zadarmaCall.findUnique({ where: { pbx_call_id: pbxCallId }, select: { transcript: true } });
  if (stored?.transcript) return stored.transcript;
  try {
    const transcript = await transcribeRecordingUrl(pbxCallId, await fetchRecording(pbxCallId), language);
    await prisma.zadarmaCall.updateMany({ where: { pbx_call_id: pbxCallId, transcript: null }, data: { transcript } });
    const saved = await prisma.zadarmaCall.findUnique({ where: { pbx_call_id: pbxCallId }, select: { transcript: true } });
    return saved?.transcript || transcript;
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (code === "recording_too_large") throw new CallAnalysisError("recording_too_large", "Запись слишком длинная для разбора.", 413);
    if (code === "recording_empty") throw new CallAnalysisError("recording_empty", "Запись пустая.", 422);
    if (code === "recording_download_failed") throw new CallAnalysisError("recording_download_failed", "Не удалось скачать запись звонка из Zadarma.", 502);
    if (code === "openai_key_rejected") throw new CallAnalysisError("transcription_failed", "OpenAI не принял ключ на сервере.", 502);
    if (code === "openai_rate_limited") throw new CallAnalysisError("transcription_failed", "У OpenAI закончился баланс или лимит.", 429);
    throw new CallAnalysisError("transcription_failed", "Расшифровка не удалась.", 502);
  }
}

async function queuedResult(pbxCallId: string, stage: "queued" | "working", durationSeconds: number, aheadSeconds: number): Promise<QueuedCallAnalysis> {
  const speed = await localTranscriberSpeed();
  const night = stage === "queued" && waitsForNight(durationSeconds);
  return {
    status: "queued",
    pbxCallId,
    stage,
    waitsForNight: night,
    etaSeconds: estimateWaitSeconds(durationSeconds, aheadSeconds, speed),
    secondsPerAudioMinute: speed === null ? null : Math.round(speed * 60),
    workerInstalled: await localTranscriberInstalled(),
  };
}

/**
 * Gets the transcript from the free self-hosted Whisper worker. The first request puts the recording in
 * the queue and returns "queued"; a later request picks the finished text up.
 */
async function localTranscript(pbxCallId: string, durationSeconds: number): Promise<string | QueuedCallAnalysis> {
  const job = await readLocalTranscriptionJob(pbxCallId);
  if (job.state === "done") return job.transcript;
  if (job.state === "failed") {
    await clearLocalTranscriptionResult(pbxCallId);
    throw new CallAnalysisError("transcription_failed", job.error, 502);
  }
  if (job.state === "queued") return queuedResult(pbxCallId, "queued", job.durationSeconds, job.ahead);
  if (job.state === "working") return queuedResult(pbxCallId, "working", job.durationSeconds, 0);
  const recording = await downloadRecordingCapped(await fetchRecording(pbxCallId), MAX_AUDIO_BYTES).catch((error: unknown) => {
    const code = error instanceof Error ? error.message : "";
    if (code === "recording_too_large") throw new CallAnalysisError("recording_too_large", "Запись слишком длинная для разбора.", 413);
    if (code === "recording_empty") throw new CallAnalysisError("recording_empty", "Запись пустая.", 422);
    throw new CallAnalysisError("recording_download_failed", "Не удалось скачать запись звонка из Zadarma.", 502);
  });
  await enqueueLocalTranscription(pbxCallId, { buffer: recording.bytes.buffer.slice(recording.bytes.byteOffset, recording.bytes.byteOffset + recording.bytes.byteLength), type: recording.type }, durationSeconds);
  const queued = await readLocalTranscriptionJob(pbxCallId);
  return queuedResult(pbxCallId, "queued", durationSeconds, queued.state === "queued" ? queued.ahead : 0);
}

/**
 * Turns the Zadarma recording into text and asks Claude for a Russian review.
 * The result is stored on the call row, so a repeat request costs nothing unless `force` is set.
 * With the self-hosted transcriber `force` repeats only the review: the stored transcript is reused.
 */
export async function analyzeZadarmaCall(
  pbxCallId: string,
  options: { tags: CallAnalysisTagOption[]; force?: boolean },
): Promise<StoredCallAnalysis | QueuedCallAnalysis> {
  const row = await prisma.zadarmaCall.findUnique({ where: { pbx_call_id: pbxCallId } });
  if (!row) throw new CallAnalysisError("call_not_found", "Этого звонка ещё нет в CRM.", 404);
  if (row.analysis && !options.force) return toStored(row);

  const config = await callAnalysisRuntime();
  if (!config.ready) {
    throw new CallAnalysisError(
      "analysis_not_configured",
      config.provider === "cloud"
        ? "Для разбора на сервере CRM нужны ключи ANTHROPIC_API_KEY и OPENAI_API_KEY."
        : "Для разбора на сервере CRM нужен ключ ANTHROPIC_API_KEY.",
      503,
    );
  }

  let transcript = options.force && config.provider === "cloud" ? "" : (row.transcript ?? "");
  if (!transcript) {
    if (config.provider === "cloud") {
      transcript = await cloudTranscript(pbxCallId, config.language);
    } else {
      const local = await localTranscript(pbxCallId, row.duration_seconds ?? 0);
      if (typeof local !== "string") return local;
      transcript = local;
      // Keep the text even if the review below fails, so the recording is never transcribed twice.
      await prisma.zadarmaCall.update({ where: { pbx_call_id: pbxCallId }, data: { transcript } });
      await clearLocalTranscriptionResult(pbxCallId);
    }
  }

  const request = parseAnthropicRequest({
    model: config.model,
    max_tokens: 1_800,
    system: CALL_ANALYSIS_SYSTEM_PROMPT,
    messages: [{
      role: "user",
      content: buildCallAnalysisPrompt({
        transcript,
        direction: row.direction,
        durationSeconds: row.duration_seconds,
        tags: options.tags,
      }),
    }],
  });
  const { text, usage } = await requestAnthropicMessageWithUsage(config.anthropicKey, request);
  const analysis: CallAnalysis = { ...parseCallAnalysis(text, options.tags), usage: reviewUsage(request.model, usage) };

  const saved = await prisma.zadarmaCall.update({
    where: { pbx_call_id: pbxCallId },
    data: { transcript, analysis: analysis as unknown as Prisma.InputJsonValue, analyzed_at: new Date() },
    select: { pbx_call_id: true, analysis: true, analyzed_at: true, transcript: true },
  });
  return toStored(saved);
}
