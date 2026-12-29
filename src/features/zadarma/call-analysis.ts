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

export type TranscribeProvider = "local" | "openai";

export function callAnalysisConfig() {
  const anthropicKey = env("ANTHROPIC_API_KEY");
  const openaiKey = env("OPENAI_API_KEY");
  // Free self-hosted Whisper on the CRM server is the default (owner's choice, Dec 7 2026);
  // the paid OpenAI API is used only when CALL_TRANSCRIBE_PROVIDER=openai.
  const provider: TranscribeProvider = env("CALL_TRANSCRIBE_PROVIDER").toLowerCase() === "openai" ? "openai" : "local";
  const requested = env("ANTHROPIC_CALL_REVIEW_MODEL");
  const model: AnthropicModel = ANTHROPIC_MODELS.includes(requested as AnthropicModel)
    ? (requested as AnthropicModel)
    : "claude-sonnet-4-6";
  return {
    anthropicKey,
    openaiKey,
    model,
    provider,
    transcribeModel: env("OPENAI_TRANSCRIBE_MODEL") || "whisper-1",
    ready: anthropicKey.startsWith("sk-ant-") && (provider === "local" || Boolean(openaiKey)),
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

async function downloadRecording(url: string) {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new CallAnalysisError("recording_download_failed", "Не удалось скачать запись звонка из Zadarma.", 502);
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > MAX_AUDIO_BYTES) throw new CallAnalysisError("recording_too_large", "Запись слишком длинная для разбора.", 413);
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > MAX_AUDIO_BYTES) throw new CallAnalysisError("recording_too_large", "Запись слишком длинная для разбора.", 413);
  if (buffer.byteLength < 1000) throw new CallAnalysisError("recording_empty", "Запись пустая.", 422);
  return { buffer, type: response.headers.get("content-type") || "audio/mpeg" };
}

async function transcribe(audio: { buffer: ArrayBuffer; type: string }, config: ReturnType<typeof callAnalysisConfig>) {
  const form = new FormData();
  const extension = audio.type.includes("wav") ? "wav" : "mp3";
  form.append("file", new Blob([audio.buffer], { type: audio.type }), `call.${extension}`);
  form.append("model", config.transcribeModel);
  form.append("response_format", "text");
  const response = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${config.openaiKey}` },
    body: form,
    signal: AbortSignal.timeout(120_000),
    cache: "no-store",
  });
  if (!response.ok) {
    const message = response.status === 401
      ? "OpenAI не принял ключ на сервере."
      : response.status === 429
        ? "У OpenAI закончился баланс или лимит."
        : "Расшифровка не удалась.";
    throw new CallAnalysisError("transcription_failed", message, response.status >= 500 ? 502 : response.status);
  }
  return (await response.text()).trim();
}

async function fetchRecording(pbxCallId: string) {
  const link = await getZadarmaRecordingLink(pbxCallId, 600).catch((error: unknown) => {
    throw new CallAnalysisError("recording_unavailable", error instanceof Error ? error.message : "Запись недоступна.", 404);
  });
  return downloadRecording(link.url);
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
  await enqueueLocalTranscription(pbxCallId, await fetchRecording(pbxCallId), durationSeconds);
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

  const config = callAnalysisConfig();
  if (!config.ready) {
    throw new CallAnalysisError(
      "analysis_not_configured",
      config.provider === "openai"
        ? "Для разбора на сервере CRM нужны ключи ANTHROPIC_API_KEY и OPENAI_API_KEY."
        : "Для разбора на сервере CRM нужен ключ ANTHROPIC_API_KEY.",
      503,
    );
  }

  let transcript = options.force && config.provider === "openai" ? "" : (row.transcript ?? "");
  if (!transcript) {
    if (config.provider === "openai") {
      transcript = await transcribe(await fetchRecording(pbxCallId), config);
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
