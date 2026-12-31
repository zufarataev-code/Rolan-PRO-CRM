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

# pip, pinned, from PyPI. Used only when the server has no python3-venv package (no ensurepip,
# and installing it needs root): the venv is made without pip and pip is put in from this wheel.
PIP_WHEEL_URL="https://files.pythonhosted.org/packages/81/58/267b69da183283de67d6f1567dca30b7725f556a5a96451a096e426097e4/pip-26.3.1-py3-none-any.whl"
PIP_WHEEL_SHA256="5a08f47025d7d2502ca1434017098ba9ad26ab253cbfde8065aa4accc0d22afb"

make_venv() {
  local venv="$HOME_DIR/venv"
  if python3 -m venv "$venv" >/dev/null 2>&1; then return 0; fi
  rm -rf "$venv"
  echo "python3-venv is missing on the server; building the venv without it"
  python3 -m venv --without-pip "$venv" || return 1
  local wheel="$HOME_DIR/pip-26.3.1-py3-none-any.whl"
  # The wheel is checked against the pinned hash before it runs; a mismatch removes it.
  python3 - "$PIP_WHEEL_URL" "$PIP_WHEEL_SHA256" "$wheel" <<'PY' || return 1
import hashlib, sys, urllib.request
url, want, dest = sys.argv[1:4]
data = urllib.request.urlopen(url, timeout=120).read()
if hashlib.sha256(data).hexdigest() != want:
    sys.exit("pip wheel hash mismatch")
open(dest, "wb").write(data)
PY
  # A pip wheel runs from inside itself (python pip.whl/pip install pip.whl), so no internet installer is needed.
  "$venv/bin/python" "$wheel/pip" install --quiet --disable-pip-version-check --no-index "$wheel" || { rm -f "$wheel"; return 1; }
  rm -f "$wheel"
  "$venv/bin/python" -m pip --version >/dev/null 2>&1
}

install -d -m 700 "$HOME_DIR" "$HOME_DIR/spool" "$HOME_DIR/models"
for dir in inbox working done failed; do install -d -m 700 "$HOME_DIR/spool/$dir"; done

if ! command -v python3 >/dev/null 2>&1; then
  warn "python3 is not installed on the server"; exit 0
fi

wanted="$(sha256sum "$REQUIREMENTS" | cut -d' ' -f1)"
if [ ! -x "$HOME_DIR/venv/bin/python" ] || [ "$(cat "$STAMP" 2>/dev/null)" != "$wanted" ]; then
  echo "Installing transcriber Python packages"
  if [ ! -x "$HOME_DIR/venv/bin/python" ] && ! make_venv; then
    rm -rf "$HOME_DIR/venv"
    warn "could not build the Python venv (python3-venv missing and the pip bootstrap failed)"; exit 0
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
