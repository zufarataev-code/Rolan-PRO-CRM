import { promises as fs } from "node:fs";
import path from "node:path";

/**
 * Hand-off between the CRM and the free self-hosted transcriber (deploy/transcriber/worker.py).
 * The CRM only drops the recording into the spool folder and later reads the result;
 * Whisper runs in a separate low-priority process started by cron, never inside Next.js.
 */

export const DEFAULT_TRANSCRIBE_SPOOL_DIR = "/home/runcloud/rolanpro-transcriber/spool";
export const DEFAULT_DAY_MAX_SECONDS = 600;
export const DEFAULT_NIGHT_HOURS = "22-7";
export const DEFAULT_MIN_FREE_MB = 2200;
// Rough guess for a 2-core server until the worker has measured itself (seconds of work per second of audio).
export const FALLBACK_SPEED_RATIO = 0.6;

export type LocalTranscriptionJob =
  | { state: "none" }
  | { state: "queued"; durationSeconds: number; queuedAt: string | null; ahead: number }
  | { state: "working"; durationSeconds: number }
  | { state: "done"; transcript: string; language: string | null; audioSeconds: number; elapsedSeconds: number }
  | { state: "failed"; error: string };

function env(name: string) {
  return (process.env[name] ?? "").trim();
}

export function transcribeSpoolDir() {
  return env("CALL_TRANSCRIBE_SPOOL_DIR") || DEFAULT_TRANSCRIBE_SPOOL_DIR;
}

export function transcribeDayMaxSeconds() {
  const value = Number(env("CALL_TRANSCRIBE_DAY_MAX_SECONDS"));
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_DAY_MAX_SECONDS;
}

/** File name stem for a Zadarma pbx call id (same rule as the worker expects: any safe name). */
export function jobStem(pbxCallId: string) {
  return pbxCallId.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120);
}

export function audioExtension(contentType: string) {
  if (/wav/i.test(contentType)) return "wav";
  if (/ogg|opus/i.test(contentType)) return "ogg";
  return "mp3";
}

export function parseNightHours(spec: string): [number, number] {
  const match = /^(\d{1,2})-(\d{1,2})$/.exec(spec.trim());
  if (match) {
    const start = Number(match[1]);
    const end = Number(match[2]);
    if (start <= 23 && end <= 23) return [start, end];
  }
  return [22, 7];
}

export function isNightHour(hour: number, spec = DEFAULT_NIGHT_HOURS) {
  const [start, end] = parseNightHours(spec);
  if (start === end) return true;
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

export function transcribeDaytimeEnabled() {
  return ["on", "1", "true", "yes"].includes(env("CALL_TRANSCRIBE_DAYTIME").toLowerCase());
}

export function transcribeMinFreeMb() {
  const value = Number(env("CALL_TRANSCRIBE_MIN_FREE_MB"));
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_MIN_FREE_MB;
}

/** The worker stays off the CRM's CPU and RAM during the Los Angeles work day unless daytime work is switched on. */
export function waitsForNight(durationSeconds: number, now = new Date(), dayMax = transcribeDayMaxSeconds(), spec = env("CALL_TRANSCRIBE_NIGHT_HOURS") || DEFAULT_NIGHT_HOURS) {
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/Los_Angeles" }).format(now));
  if (!transcribeDaytimeEnabled()) return !isNightHour(hour, spec);
  if (!durationSeconds || durationSeconds <= dayMax) return false;
  return !isNightHour(hour, spec);
}

export async function transcriberHasHeadroom(minFreeMb = transcribeMinFreeMb()) {
  try {
    const meminfo = await fs.readFile("/proc/meminfo", "utf8");
    const line = meminfo.split("\n").find((item) => item.startsWith("MemAvailable:"));
    const available = line ? Math.floor(Number(line.split(/\s+/)[1]) / 1024) : 0;
    return available >= minFreeMb;
  } catch {
    return true;
  }
}

export function averageSpeedRatio(samples: unknown): number | null {
  if (!Array.isArray(samples)) return null;
  const values = samples.filter((value): value is number => typeof value === "number" && value > 0 && value < 20);
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Seconds until the result is likely ready: the jobs ahead plus this one, plus model loading and the cron tick. */
export function estimateWaitSeconds(durationSeconds: number, aheadSeconds: number, speedRatio: number | null) {
  const ratio = speedRatio ?? FALLBACK_SPEED_RATIO;
  const audio = Math.max(durationSeconds, 30) + Math.max(aheadSeconds, 0);
  return Math.round(audio * ratio + 90);
}

async function readJson(file: string): Promise<Record<string, unknown> | null> {
  try {
    const value = JSON.parse(await fs.readFile(file, "utf8")) as unknown;
    return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function exists(file: string) {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

export async function readLocalTranscriptionJob(pbxCallId: string, dir = transcribeSpoolDir()): Promise<LocalTranscriptionJob> {
  const stem = jobStem(pbxCallId);
  // The worker moves a job inbox -> working -> done/failed, always writing the next file before removing
  // the previous one. Reading the folders in that same order means a job that moves while we look is
  // still seen in a later folder, so it is never reported as missing (and never queued a second time).
  const metaFile = path.join(dir, "inbox", `${stem}.json`);
  const queued = await readJson(metaFile);
  const queuedStat = queued ? await fs.stat(metaFile).catch(() => null) : null;
  const working = await readJson(path.join(dir, "working", `${stem}.json`));
  const done = await readJson(path.join(dir, "done", `${stem}.json`));
  const failed = await readJson(path.join(dir, "failed", `${stem}.json`));

  if (done && typeof done.transcript === "string") {
    return {
      state: "done",
      transcript: done.transcript,
      language: typeof done.language === "string" ? done.language : null,
      audioSeconds: Number(done.audio_seconds) || 0,
      elapsedSeconds: Number(done.elapsed_seconds) || 0,
    };
  }
  if (failed) return { state: "failed", error: typeof failed.error === "string" ? failed.error : "Расшифровка не удалась." };
  if (working) return { state: "working", durationSeconds: Number(working.duration_seconds) || 0 };

  if (queued) {
    let ahead = 0;
    const own = queuedStat?.mtimeMs ?? Date.now();
    for (const name of await fs.readdir(path.join(dir, "inbox")).catch(() => [] as string[])) {
      if (!name.endsWith(".json") || name === `${stem}.json`) continue;
      const other = path.join(dir, "inbox", name);
      const [stat, meta] = await Promise.all([fs.stat(other).catch(() => null), readJson(other)]);
      if (stat && stat.mtimeMs < own) ahead += Number(meta?.duration_seconds) || 60;
    }
    for (const name of await fs.readdir(path.join(dir, "working")).catch(() => [] as string[])) {
      if (!name.endsWith(".json")) continue;
      ahead += Number((await readJson(path.join(dir, "working", name)))?.duration_seconds) || 60;
    }
    return {
      state: "queued",
      durationSeconds: Number(queued.duration_seconds) || 0,
      queuedAt: typeof queued.queued_at === "string" ? queued.queued_at : null,
      ahead,
    };
  }
  return { state: "none" };
}

/** Puts a recording in the queue. The job file is written last and renamed into place, so the worker never sees half a job. */
export async function enqueueLocalTranscription(
  pbxCallId: string,
  audio: { buffer: ArrayBuffer; type: string },
  durationSeconds: number,
  dir = transcribeSpoolDir(),
) {
  const stem = jobStem(pbxCallId);
  const inbox = path.join(dir, "inbox");
  await fs.mkdir(inbox, { recursive: true, mode: 0o700 });
  const audioFile = `${stem}.${audioExtension(audio.type)}`;
  await fs.writeFile(path.join(inbox, audioFile), Buffer.from(audio.buffer), { mode: 0o600 });
  const meta = {
    pbx_call_id: pbxCallId,
    audio_file: audioFile,
    duration_seconds: Math.max(0, Math.round(durationSeconds || 0)),
    queued_at: new Date().toISOString(),
    attempts: 0,
  };
  const tmp = path.join(inbox, `.${stem}.json.tmp`);
  await fs.writeFile(tmp, JSON.stringify(meta), { mode: 0o600 });
  await fs.rename(tmp, path.join(inbox, `${stem}.json`));
}

/** Removes a finished or failed result once the CRM has stored it (or reported the error). */
export async function clearLocalTranscriptionResult(pbxCallId: string, dir = transcribeSpoolDir()) {
  const stem = jobStem(pbxCallId);
  await Promise.all(["done", "failed"].map((folder) => fs.rm(path.join(dir, folder, `${stem}.json`), { force: true })));
}

export async function localTranscriberSpeed(dir = transcribeSpoolDir()) {
  const stats = await readJson(path.join(dir, "stats.json"));
  return averageSpeedRatio(stats?.samples);
}

/** setup.sh puts the worker's Python next to the spool folder; without it queued calls would wait forever. */
export async function localTranscriberInstalled(dir = transcribeSpoolDir()) {
  return exists(path.join(dir, "..", "venv", "bin", "python"));
}
