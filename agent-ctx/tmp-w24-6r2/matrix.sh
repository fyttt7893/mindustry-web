#!/usr/bin/env bash
# W24-6 (retry2) matrix driver v2 — RESILIENT to shared-browser page resets.
# Per map: combos (BASE/AWOFF/BRL0/BRL1/NBS/UH/DB/UHB/ZMIN/ZMAX) each with
# idempotent setup (all prefs default + one flip), shot, probe log.
# Retries (max 4 attempts): if page dead or shot junk (<8KB) → reboot page,
# restart game, redo remaining combos. Log: tmp-w24-6r2/<tag>.log
set -uo pipefail
LOCK=/home/z/my-project/agent-ctx/W24-browser.lock
OUT=/home/z/my-project/agent-ctx
LOGD=/home/z/my-project/agent-ctx/tmp-w24-6r2

E() { flock -w 900 "$LOCK" agent-browser eval "$1" 2>/dev/null | head -1; }
S() { flock -w 900 "$LOCK" agent-browser screenshot "$OUT/$1" >/dev/null 2>&1; }
W() { flock -w 900 "$LOCK" agent-browser mouse wheel "$1" >/dev/null 2>&1; }

PROBE='JSON.stringify({g:__game.state.isGame,fog:__game.state.rules.fog,sf:__game.state.rules.staticFog,bd:__game.state.rules.borderDarkness,z:Math.round(__game.renderer.camera.zoom*10)/10,cw:Math.round(__game.renderer.camera.width),cx:Math.round(__game.renderer.camera.position.x),cy:Math.round(__game.renderer.camera.position.y),mw:__game.world.width(),mh:__game.world.height(),aw:__game.Core.settings.getBool("animatedwater",true),brl:__game.Core.settings.getInt("mdtx.blockRenderLevel",2)})'

# reset every mdtx pref touched + animatedwater to defaults
DEFAULTS="__game.Core.settings.putBool('animatedwater',true);__game.Core.settings.putInt('mdtx.blockRenderLevel',2);__game.Core.settings.putBool('mdtx.noBulletShow',false);__game.Core.settings.putBool('mdtx.unitHide',false);__game.Core.settings.putBool('mdtx.drawBars',false);__game.Core.settings.putBool('mdtx.unitHealthBar',false);"

bootpage() {
  flock -w 900 "$LOCK" agent-browser open "http://localhost:3000/?mdtx=true" >/dev/null 2>&1
  for i in $(seq 1 20); do
    sleep 2
    [ "$(E 'String(!!window.__game)' | tr -d '"')" = "true" ] && return 0
  done
  return 1
}

alive() { [ "$(E 'String(!!window.__game)' | tr -d '"')" = "true" ]; }

startmap() { # start game on MAP, wait steady
  local MAP="$1"
  E "window.__game.startGame(window.__game.maps.all.find(m=>m.fi.name()==='${MAP}.msav'),{}); 'go'" >/dev/null
  for i in $(seq 1 12); do
    sleep 2
    [ "$(E 'String(!!__game.state.isGame)' | tr -d '"')" = "true" ] && break
  done
  sleep 8
}

# combo runner: shot + probe; returns 0 if shot file valid (>=8KB)
combo() { # $1=shotfile-basename $2=setup-js $3=extra-delay
  rm -f "$OUT/$1.png"
  [ -n "${2:-}" ] && E "$2" >/dev/null
  sleep "${3:-2.5}"
  if ! alive; then echo "$1 PAGEDEAD" >> "$4"; return 1; fi
  S "$1.png"
  local sz=$(stat -c%s "$OUT/$1.png" 2>/dev/null || echo 0)
  if [ "$sz" -lt 8000 ]; then echo "$1 JUNK($sz)" >> "$4"; rm -f "$OUT/$1.png"; return 1; fi
  echo "$1 $(E "$PROBE")" >> "$4"
  return 0
}

run_map() {
  local MAP="${1%.msav}" TAG="$2" LOG="$LOGD/${2}.log"
  local COMBOS=(BASE AWOFF BRL0 BRL1 NBS UH DB UHB ZMIN ZMAX)
  for attempt in 1 2 3 4; do
    local todo=()
    for c in "${COMBOS[@]}"; do
      sz=$(stat -c%s "$OUT/W24-6-M-${TAG}-${c}.png" 2>/dev/null || echo 0)
      [ "$sz" -lt 8000 ] && todo+=("$c")
    done
    [ ${#todo[@]} -eq 0 ] && { echo "$TAG complete after attempt $((attempt-1))"; return 0; }
    echo "=== attempt $attempt (${todo[*]}) ===" >> "$LOG"
    alive || { bootpage || { echo "$TAG BOOT-FAIL att$attempt" >> "$LOG"; continue; }; }
    startmap "$MAP" || continue
    for c in "${todo[@]}"; do
      local setup=""
      case "$c" in
        BASE)  setup="$DEFAULTS";;
        AWOFF) setup="${DEFAULTS}__game.Core.settings.putBool('animatedwater',false);";;
        BRL0)  setup="${DEFAULTS}__game.Core.settings.putInt('mdtx.blockRenderLevel',0);";;
        BRL1)  setup="${DEFAULTS}__game.Core.settings.putInt('mdtx.blockRenderLevel',1);";;
        NBS)   setup="${DEFAULTS}__game.Core.settings.putBool('mdtx.noBulletShow',true);";;
        UH)    setup="${DEFAULTS}__game.Core.settings.putBool('mdtx.unitHide',true);";;
        DB)    setup="${DEFAULTS}__game.Core.settings.putBool('mdtx.drawBars',true);";;
        UHB)   setup="${DEFAULTS}__game.Core.settings.putBool('mdtx.unitHealthBar',true);";;
        ZMIN)  setup="$DEFAULTS";;
        ZMAX)  setup="$DEFAULTS";;
      esac
      if [ "$c" = ZMIN ] || [ "$c" = ZMAX ]; then
        flock -w 900 "$LOCK" agent-browser mouse move 450 350 >/dev/null 2>&1; sleep 0.4
        if [ "$c" = ZMIN ]; then for i in 1 2 3 4 5 6 7 8 10 12 14; do W 120; done
        else for i in 1 2 3 4 5 6 7 8 10 12 14 16 18 20 22 24; do W -120; done; fi
        sleep 2
        combo "W24-6-M-${TAG}-$c" "" 0.5 "$LOG" || true
      else
        combo "W24-6-M-${TAG}-$c" "$setup" 2.5 "$LOG" || true
        E "$DEFAULTS" >/dev/null; sleep 0.7
      fi
    done
  done
  # final summary of what's still missing
  local miss=()
  for c in "${COMBOS[@]}"; do
    sz=$(stat -c%s "$OUT/W24-6-M-${TAG}-${c}.png" 2>/dev/null || echo 0)
    [ "$sz" -lt 8000 ] && miss+=("$c")
  done
  echo "$TAG INCOMPLETE: ${miss[*]:-none}"
}

run_map "$@"
