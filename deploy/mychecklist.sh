#!/usr/bin/env bash
# Blue/green deploy of MyChecklist (ARCHITECTURE.md › Deploy). Runs on the VPS from the wefaber self-hosted runner.
#   deploy/mychecklist.sh <sha>        build is already in the workspace; install into the idle slot, check it, switch nginx
#   deploy/mychecklist.sh --rollback   switch back to the previous slot (no rebuild)
# The previous slot keeps running, so a rollback is a flip, not a rebuild.
set -euo pipefail

BASE=/home/hermes/mychecklist                 # blue/ and green/ live here
STATE=/home/hermes/deploy/state/mychecklist   # `active` holds the live slot name
SNIPPET=/etc/nginx/snippets/mychecklist-active.conf
BUN=/opt/bun/bun
SYSTEMCTL="sudo -n /usr/bin/systemctl"
NGINX="sudo -n /usr/sbin/nginx"
DOMAIN="${MYCHECKLIST_DOMAIN:-checklist.wefaber.net}"
declare -A PORT=([blue]=4161 [green]=4162)     # public listener
declare -A TPORT=([blue]=4163 [green]=4164)    # tailnet listener (ADR 0001)

log() { printf '[mychecklist %s] %s\n' "$(date -u +%H:%M:%S)" "$*"; }
other() { [[ "$1" == blue ]] && echo green || echo blue; }

wait_for() { # url, tries
  local url=$1 tries=${2:-30}
  for ((i = 1; i <= tries; i++)); do
    if [[ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$url" || true)" == 200 ]]; then return 0; fi
    sleep 1
  done
  return 1
}

point_nginx_at() { # slot
  local slot=$1
  printf 'set $mychecklist_port %s;\nset $mychecklist_tailnet_port %s;\nset $mychecklist_root %s/%s/dist/web;\n' \
    "${PORT[$slot]}" "${TPORT[$slot]}" "$BASE" "$slot" |
    sudo -n /usr/bin/tee "$SNIPPET" >/dev/null
  $NGINX -t
  $SYSTEMCTL reload nginx
}

UNIT=/etc/systemd/system/mychecklist@.service
ENV_FILE=/home/hermes/deploy/env/mychecklist.env
DATA=/home/hermes/data/mychecklist

# Read-only check of the one-time VPS setup (deploy/README.md). Lists everything that is missing, then stops
# before the idle slot, the unit or nginx are touched.
preflight() { # slot
  local slot=$1 miss=() p vhost found=
  for p in "$BASE" "$DATA" "$STATE"; do [[ -d $p && -w $p ]] || miss+=("2. directory missing or not writable: $p"); done
  [[ -r $ENV_FILE ]] || miss+=("3. env file missing or unreadable: $ENV_FILE")
  [[ -f $UNIT ]] || miss+=("4. systemd unit not installed: $UNIT (then: sudo systemctl daemon-reload)")
  [[ -f $SNIPPET ]] || miss+=("5. nginx snippet missing: $SNIPPET (initial: set \$mychecklist_port 4161; set \$mychecklist_tailnet_port 4163; set \$mychecklist_root $BASE/blue/dist/web;)")
  # Every entry in sites-enabled is a symlink and `grep -r` does not follow symlinks found while walking a directory,
  # so it never matched and every deploy failed here. -f follows the link and skips the dangling ones.
  local found=
  for vhost in /etc/nginx/sites-enabled/*; do
    if [[ -f $vhost ]] && grep -qs mychecklist-active.conf "$vhost"; then found=1; break; fi
  done
  [[ -n $found ]] || miss+=("5. no enabled nginx vhost includes mychecklist-active.conf (deploy/nginx/mychecklist.conf)")
  # El runner solo usa `sudo` a través de deploy-sudo: no hay reglas por comando para consultar con `sudo -n -l`.
  # Se prueban las dos operaciones de solo lectura que el wrapper tiene que dejar pasar.
  sudo -n /usr/bin/systemctl daemon-reload >/dev/null 2>&1 ||
    miss+=("6. sudo no permite systemctl (falta deploy-sudo o su regla para el runner)")
  $NGINX -t >/dev/null 2>&1 ||
    miss+=("6. sudo no permite nginx -t (falta deploy-sudo o su regla para el runner)")
  for p in "${PORT[$slot]}" "${TPORT[$slot]}"; do
    if ! /usr/bin/systemctl is-active --quiet "mychecklist@$slot" 2>/dev/null && ss -ltnH "sport = :$p" 2>/dev/null | grep -q .; then
      miss+=("1. port $p is taken by another process: ss -ltnp 'sport = :$p'")
    fi
  done
  ((${#miss[@]} == 0)) && return 0
  log "preflight failed, the VPS setup is incomplete (step numbers are from deploy/README.md):"
  printf '  - %s\n' "${miss[@]}" >&2
  log "nothing was changed"
  return 1
}

ACTIVE=$(cat "$STATE/active" 2>/dev/null || echo green)   # first run: pretend green is live, so blue goes up first
IDLE=$(other "$ACTIVE")

if [[ "${1:-}" == --rollback ]]; then
  log "rollback: $ACTIVE -> $IDLE"
  wait_for "http://127.0.0.1:${PORT[$IDLE]}/ready" 5 && wait_for "http://127.0.0.1:${TPORT[$IDLE]}/ready" 5 ||
    { log "slot $IDLE is not answering on both listeners, rollback aborted"; exit 1; }
  point_nginx_at "$IDLE"
  echo "$IDLE" >"$STATE/active"
  wait_for "https://$DOMAIN/ready" 10 && log "rollback ok, $IDLE is live"
  exit 0
fi

SHA=${1:?usage: mychecklist.sh <sha> | --rollback}
[[ -d dist/web && -f server/index.ts ]] || { log "run from the repo root after 'bun run build'"; exit 1; }

preflight "$IDLE" || exit 1

log "deploying $SHA into $IDLE (live is $ACTIVE)"
$SYSTEMCTL stop "mychecklist@$IDLE" 2>/dev/null || true
rm -rf "${BASE:?}/$IDLE"
mkdir -p "$BASE/$IDLE"
# Solo lo que existe: `shared/` figura en tsconfig pero todavía no tiene archivos.
copy=()
for f in dist server shared package.json bun.lock tsconfig.json; do [[ -e $f ]] && copy+=("$f"); done
cp -r "${copy[@]}" "$BASE/$IDLE/"
( cd "$BASE/$IDLE" && $BUN install --frozen-lockfile --production )
echo "$SHA" >"$BASE/$IDLE/REVISION"

$SYSTEMCTL start "mychecklist@$IDLE"
if ! wait_for "http://127.0.0.1:${PORT[$IDLE]}/ready" 30 || ! wait_for "http://127.0.0.1:${TPORT[$IDLE]}/ready" 10; then
  log "slot $IDLE never became ready; $ACTIVE stays live"
  $SYSTEMCTL status "mychecklist@$IDLE" --no-pager || true
  $SYSTEMCTL stop "mychecklist@$IDLE" || true
  exit 1
fi

point_nginx_at "$IDLE"
echo "$IDLE" >"$STATE/active"

# The real thing: the public domain, not the slot.
if ! wait_for "https://$DOMAIN/ready" 15 || ! wait_for "https://$DOMAIN/" 5; then
  log "$DOMAIN failed after the switch, rolling back to $ACTIVE"
  point_nginx_at "$ACTIVE"
  echo "$ACTIVE" >"$STATE/active"
  exit 1
fi
log "ok: $SHA is live on $DOMAIN (slot $IDLE, previous $ACTIVE kept for rollback)"
