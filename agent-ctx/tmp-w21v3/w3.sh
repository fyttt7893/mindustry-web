#!/bin/bash
# W21-V3 w3.sh — per-run browser-lock wrapper: lock(≤19min) + watchdog SIGSTOP + run + verify chrome exit.
# usage: bash w3.sh <inner-script> [args...]
set -u
R=/home/z/my-project/agent-ctx
LOCK=$R/W21-browser.lock
WHO=W21-V3
T0=$(date +%s)
log() { echo "[$(date +%H:%M:%S) +$(( $(date +%s) - T0 ))s] w3: $*"; }
mem() { free -m | awk '/Mem:/{print $7}'; }

CLEANED=0
HOLDSTART=0
cleanup() {
  [ $CLEANED -eq 1 ] && return; CLEANED=1; local RC=$?
  for S in W21-V1 W21-V2 W21-V3 W21-V4; do agent-browser --session $S close >/dev/null 2>&1; done
  sleep 1
  local CH; CH=$(pgrep -c chrome 2>/dev/null || true)
  if [ "${CH:-0}" -gt 0 ]; then pkill -9 -f chrome 2>/dev/null; sleep 1; log "cleanup: chrome zombie killed ($CH procs)"; fi
  local WD; WD=$(pgrep -f "scripts/watchdog.sh" | head -1)
  [ -n "$WD" ] && { kill -CONT "$WD" 2>/dev/null; log "watchdog $WD SIGCONT (rc=$RC)"; }
  if [ -d "$LOCK" ] && rg -q "$WHO" "$LOCK/owner" 2>/dev/null; then
    rm -rf "$LOCK"; log "lock released (held $(( $(date +%s) - HOLDSTART ))s)"
  fi
}
trap cleanup EXIT
trap 'cleanup; exit 15' TERM INT

# ---- acquire (wait cap 12min; takeover >20min) ----
WAITED=0
while ! mkdir "$LOCK" 2>/dev/null; do
  OWNER=$(cat "$LOCK/owner" 2>/dev/null || echo '?'); OE=$(echo "$OWNER" | rg -o '[0-9]+' | tail -1); OE=${OE:-0}
  AGE=$(( $(date +%s) - OE ))
  if [ $AGE -ge 1180 ]; then log "TAKEOVER from '$OWNER' (age ${AGE}s)"; rm -rf "$LOCK" 2>/dev/null; sleep 1; continue; fi
  [ $WAITED -eq 0 ] && log "lock held by '$OWNER' age ${AGE}s — waiting (cap 720s)"
  sleep 15; WAITED=$((WAITED+15))
  [ $WAITED -ge 720 ] && { log "LOCK-TIMEOUT after ${WAITED}s"; exit 9; }
done
echo "$WHO $(date +%s)" > "$LOCK/owner"
HOLDSTART=$(date +%s)
log "lock acquired (free mem $(mem)MB)"
( sleep 1135; if [ -d "$LOCK" ] && rg -q "$WHO" "$LOCK/owner" 2>/dev/null; then log "SELF-TIMEOUT ~19min"; kill -TERM $$ 2>/dev/null; fi ) >/dev/null 2>&1 & disown
WD=$(pgrep -f "scripts/watchdog.sh" | head -1)
if [ -n "$WD" ]; then kill -STOP "$WD" 2>/dev/null; log "watchdog $WD SIGSTOP for $1"; fi

# ---- run inner ----
log "=== RUN $* (mem $(mem)MB) ==="
bash "$@"
RC=$?
log "=== inner rc=$RC ==="

# ---- verify chrome really exited (anti 1GB leak) ----
sleep 2
CH=$(pgrep -c chrome 2>/dev/null || true)
if [ "${CH:-0}" -gt 0 ]; then
  log "chrome still running ($CH) — pkill"
  pkill -9 -f chrome 2>/dev/null; sleep 2
  CH2=$(pgrep -c chrome 2>/dev/null || true); log "chrome after pkill: ${CH2:-0}"
else
  log "chrome exited cleanly (0 procs)"
fi
log "avail mem now: $(mem)MB"
exit $RC
