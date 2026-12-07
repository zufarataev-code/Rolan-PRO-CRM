import { Prisma } from "@prisma/client";

import { ANTHROPIC_MODELS, type AnthropicModel, parseAnthropicRequest, requestAnthropicMessage } from "@/lib/anthropic/client";
import { prisma } from "@/lib/db";

import {
  CALL_ANALYSIS_SYSTEM_PROMPT,
  buildCallAnalysisPrompt,
  type CallAnalysis,
  type CallAnalysisTagOption,
  parseCallAnalysis,
} from "./call-analysis-core";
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
    ready: anthropicKey.startsWith("sk-ant-") && Boolean(openaiKey),
  };
}

export type StoredCallAnalysis = {
  pbxCallId: string;
  analysis: CallAnalysis | null;
  analyzedAt: string | null;
  transcript: string | null;
};

function toStored(row: { pbx_call_id: string; analysis: Prisma.JsonValue | null; analyzed_at: Date | null; transcript: string | null }): StoredCallAnalysis {
  return {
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
  if (!response.ok) throw new CallAnalysisError("recording_download_failed", "Could not download the call recording.", 502);
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > MAX_AUDIO_BYTES) throw new CallAnalysisError("recording_too_large", "The recording is too long to review.", 413);
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > MAX_AUDIO_BYTES) throw new CallAnalysisError("recording_too_large", "The recording is too long to review.", 413);
  if (buffer.byteLength < 1000) throw new CallAnalysisError("recording_empty", "The recording is empty.", 422);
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
      ? "OpenAI rejected the server API key."
      : response.status === 429
        ? "OpenAI rate limit or balance limit was reached."
        : "Speech recognition failed.";
    throw new CallAnalysisError("transcription_failed", message, response.status >= 500 ? 502 : response.status);
  }
  return (await response.text()).trim();
}

/**
 * Downloads the Zadarma recording, turns it into text and asks Claude for a Russian review.
 * The result is stored on the call row, so a repeat request costs nothing unless `force` is set.
 */
export async function analyzeZadarmaCall(pbxCallId: string, options: { tags: CallAnalysisTagOption[]; force?: boolean }) {
  const row = await prisma.zadarmaCall.findUnique({ where: { pbx_call_id: pbxCallId } });
  if (!row) throw new CallAnalysisError("call_not_found", "This call is not in the CRM yet.", 404);
  if (row.analysis && !options.force) return toStored(row);

  const config = callAnalysisConfig();
  if (!config.ready) throw new CallAnalysisError("analysis_not_configured", "Call review needs ANTHROPIC_API_KEY and OPENAI_API_KEY on the CRM server.", 503);

  let transcript = options.force ? "" : (row.transcript ?? "");
  if (!transcript) {
    const link = await getZadarmaRecordingLink(pbxCallId, 600).catch((error: unknown) => {
      throw new CallAnalysisError("recording_unavailable", error instanceof Error ? error.message : "Recording is not available.", 404);
    });
    transcript = await transcribe(await downloadRecording(link.url), config);
  }

  const request = parseAnthropicRequest({
    model: config.model,
    max_tokens: 1_200,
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
  const text = await requestAnthropicMessage(config.anthropicKey, request);
  const analysis = parseCallAnalysis(text, options.tags);

  const saved = await prisma.zadarmaCall.update({
    where: { pbx_call_id: pbxCallId },
    data: { transcript, analysis: analysis as unknown as Prisma.InputJsonValue, analyzed_at: new Date() },
    select: { pbx_call_id: true, analysis: true, analyzed_at: true, transcript: true },
  });
  return toStored(saved);
}
