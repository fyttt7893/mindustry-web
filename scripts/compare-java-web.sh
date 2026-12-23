#!/bin/bash
# compare-java-web.sh — the W24-8 Java↔Web pixel comparison flow (docs + runner).
#
# Prerequisites (all normally already running):
#   - Xvfb :99 1280x720, local v160.8 server :6567, bridge :3030, dev :3000
#   - ffmpeg + numpy (python3), the Java client tooling at /tmp/xlibs/xdo.py
#
# Usage:
#   bash scripts/compare-java-web.sh <what>     # what = menu | settings | caldera
#
# Flow per <what>:
#   menu     — Java: (ensure client) shot baseline; Web: 900x700 viewport,
#              fresh page, wait boot, screenshot; compare with Java game-area
#              crop (x=190,y=10,w=900,h=700).
#   settings — Java: shot with settings dialog open (click 411,466 first);
#              Web: UI.settings.show(); screenshot; compare (dim overlay both).
#   caldera  — Java: Play(412,185)→Custom(638,326)→map tile(418,270)→Play(746,628)
#              →wait 12s→shot; Web: startGame(caldera.msav)→wait 10s→shot; compare.
#
# Output: agent-ctx/W24-8-<what>-compare.json + heatmap png + console summary.
# NOTE: the main-menu BACKGROUND is procedurally random per boot — menu
# comparisons are structural only (UI zones); caldera in-game is the
# deterministic pixel-level comparison (fixed map data).
set -u
CT=/home/z/mindustry-ref/xvfb
CMP="$CT/compare.py"
SHOT="$CT/java-shot.sh"
XDO="DISPLAY=:99 python3 /tmp/xlibs/xdo.py"
WHAT="${1:?menu|settings|caldera}"
OUT=/home/z/my-project/agent-ctx

jshot() { flock /home/z/my-project/agent-ctx/W24-xvfb.lock "$SHOT" "$1" "${2:-2}"; }

case "$WHAT" in
  menu)
    jshot "w248-java-menu" 2
    flock -w 900 /home/z/my-project/agent-ctx/W24-browser.lock agent-browser set viewport 900 700 >/dev/null
    flock -w 900 /home/z/my-project/agent-ctx/W24-browser.lock agent-browser screenshot "$OUT/W24-8-web-menu.png" >/dev/null
    python3 "$CMP" "$CT/w248-java-menu.png" "$OUT/W24-8-web-menu.png" \
      --cropA "190,10,900,700" --report "$OUT/W24-8-menu-compare.json" \
      --heatmap "$OUT/W24-8-menu-heatmap.png" | grep -E 'diff_rate|psnr'
    ;;
  settings)
    flock /home/z/my-project/agent-ctx/W24-xvfb.lock bash -c "$XDO click 411 466; sleep 2; DISPLAY=:99 ffmpeg -y -loglevel error -f x11grab -video_size 1280x720 -i :99 -frames:v 1 $CT/w248-java-settings.png"
    flock -w 900 /home/z/my-project/agent-ctx/W24-browser.lock agent-browser eval "window.__game.UI.settings.show()" >/dev/null
    sleep 1
    flock -w 900 /home/z/my-project/agent-ctx/W24-browser.lock agent-browser screenshot "$OUT/W24-8-web-settings.png" >/dev/null
    python3 "$CMP" "$CT/w248-java-settings.png" "$OUT/W24-8-web-settings.png" \
      --cropA "190,10,900,700" --report "$OUT/W24-8-settings-compare.json" | grep -E 'diff_rate|psnr'
    ;;
  caldera)
    flock /home/z/my-project/agent-ctx/W24-xvfb.lock bash -c "
      $XDO click 412 185; sleep 3; $XDO click 638 326; sleep 3
      $XDO click 418 270; sleep 2; $XDO click 746 628; sleep 12
      DISPLAY=:99 ffmpeg -y -loglevel error -f x11grab -video_size 1280x720 -i :99 -frames:v 1 $CT/w248-java-caldera.png"
    flock -w 900 /home/z/my-project/agent-ctx/W24-browser.lock agent-browser set viewport 900 700 >/dev/null
    flock -w 900 /home/z/my-project/agent-ctx/W24-browser.lock agent-browser eval "window.__game.startGame(window.__game.maps.all.find(m=>m.fi.name()==='caldera.msav'), {})" >/dev/null
    sleep 10
    flock -w 900 /home/z/my-project/agent-ctx/W24-browser.lock agent-browser screenshot "$OUT/W24-8-web-caldera.png" >/dev/null
    python3 "$CMP" "$CT/w248-java-caldera.png" "$OUT/W24-8-web-caldera.png" \
      --cropA "190,10,900,700" --report "$OUT/W24-8-caldera-compare.json" \
      --heatmap "$OUT/W24-8-caldera-heatmap.png" | grep -E 'diff_rate|psnr'
    ;;
  *) echo "unknown what: $WHAT" >&2; exit 1;;
esac
echo "done — reports under $OUT/W24-8-$WHAT-compare.json"
