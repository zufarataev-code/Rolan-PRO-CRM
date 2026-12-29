#!/usr/bin/env python3
"""Free, self-hosted speech-to-text for Zadarma call recordings (the owner's «Разбор»).

The CRM (Next.js) never transcribes anything itself. When the owner asks for a
call review, it downloads the recording into the spool folder:

    spool/inbox/<stem>.<ext>   the recording
    spool/inbox/<stem>.json    job description, written last (rename = ready)

This worker is started by cron every minute (deploy/transcriber/run.sh) at the
lowest CPU and disk priority. It takes one job at a time under a file lock,
transcribes it with open-source Whisper (faster-whisper, CPU, int8) and writes

    spool/done/<stem>.json     {"transcript": ..., "language": ..., "audio_seconds": ..., "elapsed_seconds": ...}
    spool/failed/<stem>.json   {"error": ...}

The CRM picks the result up on the owner's next request and asks Claude for the
Russian review. No paid speech API and no keys are involved here.

Guards for the 2-core / 4 GB production droplet, which has crashed under memory
pressure before:
  * one job at a time (lock), nice 19 + idle I/O class (set by run.sh);
  * skips the run while a release builds (npm ci / next build) or while free
    memory is below CALL_TRANSCRIBE_MIN_FREE_MB;
  * during the Los Angeles work day the worker stays idle unless
    CALL_TRANSCRIBE_DAYTIME=on, so Whisper cannot take the CRM's CPU and RAM;
  * recordings longer than CALL_TRANSCRIBE_DAY_MAX_SECONDS wait for the night
    window (CALL_TRANSCRIBE_NIGHT_HOURS, Los Angeles time);
  * recordings longer than CALL_TRANSCRIBE_MAX_SECONDS are refused;
  * the run stops taking new jobs after CALL_TRANSCRIBE_RUN_BUDGET_SECONDS and
    exits, so the model's memory is released between runs.
"""

from __future__ import annotations

import datetime as dt
import fcntl
import json
import os
import sys
import time
from pathlib import Path

try:
    from zoneinfo import ZoneInfo
except ImportError:  # pragma: no cover - Python < 3.9
    ZoneInfo = None  # type: ignore[assignment]


def env_str(name: str, default: str) -> str:
    value = os.environ.get(name, "").strip()
    return value or default


def env_int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, "").strip() or default)
    except ValueError:
        return default


SPOOL = Path(env_str("CALL_TRANSCRIBE_SPOOL_DIR", "/home/runcloud/rolanpro-transcriber/spool"))
MODEL_NAME = env_str("CALL_TRANSCRIBE_MODEL", "small")
MODEL_DIR = env_str("CALL_TRANSCRIBE_MODEL_DIR", "/home/runcloud/rolanpro-transcriber/models")
LANGUAGE = os.environ.get("CALL_TRANSCRIBE_LANGUAGE", "").strip() or None  # None = detect (ru / en calls)
THREADS = max(1, env_int("CALL_TRANSCRIBE_THREADS", 1))
BEAM = max(1, env_int("CALL_TRANSCRIBE_BEAM", 2))
DAY_MAX_SECONDS = env_int("CALL_TRANSCRIBE_DAY_MAX_SECONDS", 600)
MAX_SECONDS = env_int("CALL_TRANSCRIBE_MAX_SECONDS", 3600)
NIGHT_HOURS = env_str("CALL_TRANSCRIBE_NIGHT_HOURS", "22-7")
TIMEZONE = env_str("CALL_TRANSCRIBE_TIMEZONE", "America/Los_Angeles")
MIN_FREE_MB = env_int("CALL_TRANSCRIBE_MIN_FREE_MB", 2200)
DAYTIME = env_str("CALL_TRANSCRIBE_DAYTIME", "off").lower() in {"on", "1", "true", "yes"}
RUN_BUDGET_SECONDS = env_int("CALL_TRANSCRIBE_RUN_BUDGET_SECONDS", 3000)
MAX_ATTEMPTS = 2
KEEP_RESULTS_DAYS = 14
BUSY_MARKERS = ("next build", "npm ci", "npm install", "prisma migrate")


def log(message: str) -> None:
    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    print(f"[{stamp}] {message}", flush=True)


# ---------- pure helpers (covered by test_worker.py) ----------

def parse_night_hours(spec: str) -> tuple[int, int]:
    try:
        start, end = (int(part) for part in spec.split("-", 1))
        if 0 <= start <= 23 and 0 <= end <= 23:
            return start, end
    except ValueError:
        pass
    return 22, 7


def is_night(hour: int, spec: str = NIGHT_HOURS) -> bool:
    start, end = parse_night_hours(spec)
    if start == end:
        return True
    if start < end:
        return start <= hour < end
    return hour >= start or hour < end


def local_hour(now: dt.datetime | None = None) -> int:
    now = now or dt.datetime.now(dt.timezone.utc)
    if ZoneInfo is not None:
        try:
            return now.astimezone(ZoneInfo(TIMEZONE)).hour
        except Exception:  # unknown zone: fall back to server time
            pass
    return now.astimezone().hour


def job_is_eligible(duration_seconds: int, hour: int, day_max: int = DAY_MAX_SECONDS, spec: str = NIGHT_HOURS, daytime: bool = DAYTIME) -> bool:
    """On the 4 GB CRM droplet every recording waits for night unless daytime work is switched on."""
    if not daytime and not is_night(hour, spec):
        return False
    if duration_seconds <= 0 or duration_seconds <= day_max:
        return True
    return is_night(hour, spec)


def format_transcript(segments: list[tuple[float, str]]) -> str:
    lines = []
    for start, text in segments:
        text = text.strip()
        if not text:
            continue
        minutes, seconds = divmod(int(start), 60)
        lines.append(f"[{minutes:02d}:{seconds:02d}] {text}")
    return "\n".join(lines)


def mem_available_mb(meminfo: str | None = None) -> int:
    if meminfo is None:
        try:
            meminfo = Path("/proc/meminfo").read_text()
        except OSError:
            return 1 << 30
    for line in meminfo.splitlines():
        if line.startswith("MemAvailable:"):
            return int(line.split()[1]) // 1024
    return 1 << 30


# ---------- spool ----------

def write_json_atomic(path: Path, payload: dict) -> None:
    tmp = path.with_name(f".{path.name}.tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False))
    os.replace(tmp, path)


def read_json(path: Path) -> dict:
    try:
        data = json.loads(path.read_text())
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def ensure_spool() -> None:
    for name in ("inbox", "working", "done", "failed"):
        (SPOOL / name).mkdir(parents=True, exist_ok=True)


def fail(stem: str, meta: dict, error: str) -> None:
    write_json_atomic(SPOOL / "failed" / f"{stem}.json", {
        "pbx_call_id": meta.get("pbx_call_id"),
        "error": error,
        "failed_at": dt.datetime.now(dt.timezone.utc).isoformat(),
    })
    log(f"job {stem} failed: {error}")


def remove_job_files(folder: Path, stem: str, meta: dict) -> None:
    for name in (meta.get("audio_file"), f"{stem}.json"):
        if name:
            try:
                (folder / Path(name).name).unlink()
            except FileNotFoundError:
                pass


def recover_interrupted_jobs() -> None:
    """A job left in working/ means the previous run was killed (timeout, reboot)."""
    for meta_path in sorted((SPOOL / "working").glob("*.json")):
        stem = meta_path.stem
        meta = read_json(meta_path)
        attempts = int(meta.get("attempts", 0)) + 1
        if attempts >= MAX_ATTEMPTS:
            fail(stem, meta, "Расшифровка прервалась дважды (не хватило памяти или времени).")
            remove_job_files(SPOOL / "working", stem, meta)
            continue
        meta["attempts"] = attempts
        audio = meta.get("audio_file")
        if audio and (SPOOL / "working" / audio).exists():
            os.replace(SPOOL / "working" / audio, SPOOL / "inbox" / audio)
        write_json_atomic(SPOOL / "inbox" / meta_path.name, meta)
        meta_path.unlink()
        log(f"job {stem} returned to the queue after an interrupted run (attempt {attempts})")


def cleanup_old_results(now: float | None = None) -> None:
    cutoff = (now or time.time()) - KEEP_RESULTS_DAYS * 86400
    for folder in ("done", "failed"):
        for path in (SPOOL / folder).glob("*.json"):
            try:
                if path.stat().st_mtime < cutoff:
                    path.unlink()
            except FileNotFoundError:
                pass


def next_job(hour: int) -> tuple[Path, dict] | None:
    metas = sorted((SPOOL / "inbox").glob("*.json"), key=lambda p: p.stat().st_mtime)
    for meta_path in metas:
        meta = read_json(meta_path)
        duration = int(meta.get("duration_seconds") or 0)
        if MAX_SECONDS and duration > MAX_SECONDS:
            stem = meta_path.stem
            fail(stem, meta, f"Запись длиннее {MAX_SECONDS // 60} минут, такие не расшифровываю.")
            remove_job_files(SPOOL / "inbox", stem, meta)
            continue
        if job_is_eligible(duration, hour):
            return meta_path, meta
    return None


def system_busy() -> str | None:
    available = mem_available_mb()
    if available < MIN_FREE_MB:
        return f"only {available} MB of memory is free (need {MIN_FREE_MB})"
    for proc in Path("/proc").iterdir():
        if not proc.name.isdigit():
            continue
        try:
            cmdline = (proc / "cmdline").read_bytes().replace(b"\0", b" ").decode("utf-8", "replace")
        except OSError:
            continue
        if any(marker in cmdline for marker in BUSY_MARKERS):
            return "a CRM release is building"
    return None


def record_speed(audio_seconds: float, elapsed: float) -> None:
    if audio_seconds <= 0:
        return
    stats_path = SPOOL / "stats.json"
    stats = read_json(stats_path)
    samples = [s for s in stats.get("samples", []) if isinstance(s, (int, float))][-19:]
    samples.append(round(elapsed / audio_seconds, 3))
    write_json_atomic(stats_path, {
        "samples": samples,
        "model": MODEL_NAME,
        "threads": THREADS,
        "updated_at": dt.datetime.now(dt.timezone.utc).isoformat(),
    })


# ---------- transcription ----------

_model = None


def load_model():
    global _model
    if _model is None:
        from faster_whisper import WhisperModel  # imported late: only when a job exists

        started = time.time()
        _model = WhisperModel(MODEL_NAME, device="cpu", compute_type="int8", cpu_threads=THREADS, download_root=MODEL_DIR)
        log(f"model {MODEL_NAME} loaded in {time.time() - started:.1f}s")
    return _model


def transcribe(audio_path: Path) -> dict:
    model = load_model()
    started = time.time()
    segments, info = model.transcribe(
        str(audio_path),
        language=LANGUAGE,
        beam_size=BEAM,
        vad_filter=True,
        condition_on_previous_text=False,
    )
    pieces = [(segment.start, segment.text) for segment in segments]
    elapsed = time.time() - started
    audio_seconds = float(getattr(info, "duration", 0) or 0)
    return {
        "transcript": format_transcript(pieces),
        "language": getattr(info, "language", None),
        "audio_seconds": round(audio_seconds, 1),
        "elapsed_seconds": round(elapsed, 1),
        "model": MODEL_NAME,
    }


def process(meta_path: Path, meta: dict) -> None:
    stem = meta_path.stem
    audio_name = Path(str(meta.get("audio_file") or "")).name
    inbox, working = SPOOL / "inbox", SPOOL / "working"
    if not audio_name or not (inbox / audio_name).exists():
        fail(stem, meta, "Файл записи пропал из очереди.")
        remove_job_files(inbox, stem, meta)
        return
    os.replace(inbox / audio_name, working / audio_name)
    os.replace(meta_path, working / meta_path.name)
    log(f"job {stem}: transcribing {meta.get('duration_seconds') or '?'}s of audio")
    try:
        result = transcribe(working / audio_name)
    except Exception as error:  # noqa: BLE001 - any failure is reported to the CRM
        fail(stem, meta, f"Ошибка расшифровки: {error}")
        remove_job_files(working, stem, meta)
        return
    if not result["transcript"]:
        fail(stem, meta, "В записи не нашлось речи.")
        remove_job_files(working, stem, meta)
        return
    result["pbx_call_id"] = meta.get("pbx_call_id")
    result["finished_at"] = dt.datetime.now(dt.timezone.utc).isoformat()
    write_json_atomic(SPOOL / "done" / f"{stem}.json", result)
    remove_job_files(working, stem, meta)
    record_speed(result["audio_seconds"], result["elapsed_seconds"])
    log(f"job {stem} done: {result['audio_seconds']}s audio in {result['elapsed_seconds']}s ({result['language']})")


def main() -> int:
    ensure_spool()
    lock_file = open(SPOOL / "worker.lock", "w")
    try:
        fcntl.flock(lock_file, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        return 0  # the previous run is still working

    recover_interrupted_jobs()
    cleanup_old_results()
    run_started = time.time()
    while time.time() - run_started < RUN_BUDGET_SECONDS:
        job = next_job(local_hour())
        if job is None:
            return 0
        busy = system_busy()
        if busy:
            log(f"waiting: {busy}")
            return 0
        process(*job)
    return 0


if __name__ == "__main__":
    sys.exit(main())
