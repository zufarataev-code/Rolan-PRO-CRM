#!/usr/bin/env bash
# Installs the free call transcriber next to the CRM (idempotent, runs on every
# deploy from .github/workflows/deploy-production.yml). Never fails the deploy:
# a problem is printed as a warning and the CRM keeps working without «Разбор».
#
#   /home/runcloud/rolanpro-transcriber/venv     Python with faster-whisper
#   /home/runcloud/rolanpro-transcriber/models   Whisper model (downloaded on first job)
#   /home/runcloud/rolanpro-transcriber/spool    job queue shared with the CRM
#   crontab line "# rolanpro-call-transcriber"   runs run.sh every minute
set -uo pipefail

HOME_DIR="/home/runcloud/rolanpro-transcriber"
APP_DIR="/home/runcloud/webapps/rolanpro-crm"
REQUIREMENTS="$APP_DIR/deploy/transcriber/requirements.txt"
STAMP="$HOME_DIR/venv/.requirements.sha256"
CRON_TAG="# rolanpro-call-transcriber"

warn() { echo "::warning::Call transcriber: $*"; }

install -d -m 700 "$HOME_DIR" "$HOME_DIR/spool" "$HOME_DIR/models"
for dir in inbox working done failed; do install -d -m 700 "$HOME_DIR/spool/$dir"; done

if ! command -v python3 >/dev/null 2>&1; then
  warn "python3 is not installed on the server"; exit 0
fi

wanted="$(sha256sum "$REQUIREMENTS" | cut -d' ' -f1)"
if [ ! -x "$HOME_DIR/venv/bin/python" ] || [ "$(cat "$STAMP" 2>/dev/null)" != "$wanted" ]; then
  echo "Installing transcriber Python packages"
  if [ ! -x "$HOME_DIR/venv/bin/python" ] && ! python3 -m venv "$HOME_DIR/venv"; then
    rm -rf "$HOME_DIR/venv"
    warn "python3 -m venv failed (the server needs the python3-venv package)"; exit 0
  fi
  if ! nice -n 19 "$HOME_DIR/venv/bin/python" -m pip install --quiet --disable-pip-version-check -r "$REQUIREMENTS"; then
    warn "pip install failed; «Разбор» will wait in the queue until this is fixed"; exit 0
  fi
  printf '%s' "$wanted" > "$STAMP"
fi

if ! "$HOME_DIR/venv/bin/python" -c "import faster_whisper" 2>/dev/null; then
  warn "faster_whisper does not import"; exit 0
fi

if ! command -v crontab >/dev/null 2>&1; then
  warn "crontab is not available; add a cron job for $APP_DIR/deploy/transcriber/run.sh"; exit 0
fi
line="* * * * * /bin/bash $APP_DIR/deploy/transcriber/run.sh $CRON_TAG"
current="$(crontab -l 2>/dev/null || true)"
if ! printf '%s\n' "$current" | grep -qxF "$line"; then
  { printf '%s\n' "$current" | grep -vF "$CRON_TAG" | sed '/^$/d'; printf '%s\n' "$line"; } | crontab - \
    && echo "Transcriber cron job installed" || warn "could not install the cron job"
fi
echo "Call transcriber ready ($(du -sh "$HOME_DIR/models" 2>/dev/null | cut -f1) of models)"
exit 0
