#!/usr/bin/env bash
# Cron entry point for the call transcriber (installed by setup.sh, runs every minute).
# Lowest CPU priority and idle disk class, so the CRM and PostgreSQL always come
# first on the 2-core droplet. The worker itself exits at once when the queue is
# empty, another run holds the lock, a release is building, memory is short, or
# it is still the Los Angeles work day.
set -uo pipefail

HOME_DIR="/home/runcloud/rolanpro-transcriber"
APP_DIR="/home/runcloud/webapps/rolanpro-crm"
LOG_FILE="$HOME_DIR/worker.log"

# Optional overrides (model, threads, night hours); never the CRM secrets file.
if [ -f "$HOME_DIR/transcriber.env" ]; then
  set -a
  . "$HOME_DIR/transcriber.env"
  set +a
fi

# Keep the log small.
if [ -f "$LOG_FILE" ] && [ "$(stat -c %s "$LOG_FILE" 2>/dev/null || echo 0)" -gt 5242880 ]; then
  tail -n 2000 "$LOG_FILE" > "$LOG_FILE.tmp" && mv "$LOG_FILE.tmp" "$LOG_FILE"
fi

# Quick exit without starting Python when nothing waits.
if ! ls "${CALL_TRANSCRIBE_SPOOL_DIR:-$HOME_DIR/spool}"/inbox/*.json >/dev/null 2>&1 \
  && ! ls "${CALL_TRANSCRIBE_SPOOL_DIR:-$HOME_DIR/spool}"/working/*.json >/dev/null 2>&1; then
  exit 0
fi

export PYTHONDONTWRITEBYTECODE=1
ionice_cmd=()
if command -v ionice >/dev/null 2>&1; then ionice_cmd=(ionice -c 3); fi

exec >> "$LOG_FILE" 2>&1
exec nice -n 19 "${ionice_cmd[@]}" timeout --kill-after=60 3500 \
  "$HOME_DIR/venv/bin/python" "$APP_DIR/deploy/transcriber/worker.py"
