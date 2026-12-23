# W9-A4a — Campaign FLOW (PlanetDialog flow fix + E2E verification)

Task IDs: W9-A4a (implementation, died at turn limit) → W9-A4ac (partial verify, died
mid-run) → **W9-A4av2 (this report: E2E verification + leftovers)**. This report covers
the **FLOW part** of the A4 mission (finding #2 double-dialog). Sector grid fidelity /
rotation / zoom polish is W9-A4b (in progress, separate).

## 1. What A4a implemented (audit of current `dialogs-campaign.ts` flow code)

All flow logic lives in `src/game/mindustry/ui/dialogs-campaign.ts` (1786 lines; the
PlanetGrid/V3/ArcRand geometry below line ~160 is rendering data consumed by the view):

- **First-show flow** (ctor `shown()` listener, L1369-1374): when
  `!settings.getBool("campaignselect")`, sets `this.planet = sun` (gridless) and
  `app.post(showCampaignSelect)` — 1:1 with Java PlanetDialog.java L183-213
  (`state.planet = Planets.sun; app.post(diag::show)`). The select dialog is a plain
  `BaseDialog` with **no closeOnBack and closeable=false** → it can only be closed via
  OK, like Java (verified live: ESC and backdrop clicks do nothing).
- **showCampaignSelect()** (L1675-1718): Serpulo/Erekir cards (planet png textures,
  `Styles.togglet`, ButtonGroup minCheckCount 0), localized description label
  (`campaign.none` → `campaign.<planet>`), OK button disabled until a card is picked;
  OK sets `planet = selected`, `lookAt(getStartSector())`, `selectSector(getStartSector())`,
  persists `campaignselect` — matches Java L207-214 exactly (Java also does NOT persist
  `lastplanet` here).
- **PlanetDialogImpl.show()** (L1724-1737): mode=look, selected/hover null, zoom/zoomLerp
  reset to 1, **uiAlpha reset** (see fix below), `rebuildButtons()` + `updateSelected()`,
  `lookAt(getLastSector())` only when the planet has sectors — Java show() L238-291.
  `getLastSector()` reads `<planet>-last-sector` (Java Planet.java L316).
- **Launch flow** `playSelected()`/`launchSector()` (L1591-1672): fresh-save free launch —
  loads `maps/<planet>/<preset>.msav` (the same file Java's FileMapGenerator reads),
  overlays map rules on survival defaults + serpulo `ruleSetter` (waveTeam crux,
  placeRangeCheck false, derelictRepair, coreDestroyClear) + waves/waveTimer + campaign
  difficulty (`applyCampaignRules`) + `rules.sector = "<planet>-<id>"` + `winWave` from
  the registered preset's captureWave (groundZero=10), persists
  `<planet>-last-sector`, hides, `startGame(map, …)`.
- **ESC handling** (L1343-1351): deselect first, hide second — Java keyDown listener.
- **Singleton + entry**: `campaignDialog()` factory, invoked from
  `mainmenu.ts` L231 `UI.campaign.show()` (Play → Campaign).
- `viewPlanet()` persists `lastplanet` (Java L902 does the same, in viewPlanet only).

## 2. Fix applied by W9-A4av2 (this run)

- `src/game/mindustry/ui/dialogs-campaign.ts` `show()` L1731-1733: `this.uiAlpha = 1` →
  `this.uiAlpha = 0`. Java PlanetDialog.show() L247 sets `state.uiAlpha = 0f`; act()
  lerps it to 1 → the sector grid / orbit rings / hover label fade IN when the dialog
  opens, instead of popping at full opacity. Verified: uiAlpha 0.400 immediately after
  open, 0.972 after 1s. (Comment cites the Java line.)

No other flow breakage found — nothing else needed fixing.

## 3. E2E verification results (agent-browser session W9-A4av2, clean profile)

Every step probed via `__game.scene.root.children` + widget text/coords, screenshot +
z-ai vision, and console scans:

| Step | Result | Evidence |
|---|---|---|
| Boot → menu | PASS (boots in ~25s; `__game` appears only after content init) | 01-menu.png |
| Play(243,225) → Campaign(473,225) | PASS — root: `PlanetDialogImpl(V)` + `BaseDialog(V)` modal on top; underlying planet = **sun**, hasGrid=false; modal shows title/cards/desc, OK disabled until selection | 03-campaign-select.png, 03-vlm.json |
| Select modal blocking | PASS — ESC does nothing (no closeOnBack), backdrop click not dismissed (closeable=false), planet stays sun | 18-modal-esc-backdrop.png |
| Serpulo card + OK | PASS — modal hides; planet=serpulo, selected=Ground Zero, campaignselect=true; VLM: sphere + hex grid + gold selected hex + Back/Launch/Tech Tree + top-left planet list + Difficulty, no garbled text | 04, 05-planetdialog.png, 05-vlm.json |
| Sector hover/select | PASS — hoverSector=Ground Zero at (655,397); hover label "[ Ground Zero ]" over the hex (VLM); click → sectorTop (name, Threat, description, Launch) | 12-hover-groundzero.png, 12-vlm.json |
| Launch → in-game (serpulo) | PASS — isGame=true, map "Ground Zero", rules.sector "serpulo-170", wave 1; HUD + core visible; no leftover dialog | 06-ingame-groundzero.png, 06-vlm.json |
| Erekir path | PASS — modal → Erekir card → OK → planet=erekir selected=The Onset → Launch → map "The Onset", sector "erekir-10" | 14, 15-erekir-planet.png, 15/16-vlm.json, 16-ingame-onset.png |
| 2nd+ entry | PASS — campaignselect=true → PlanetDialog directly, no modal, last sector remembered (serpulo-last-sector=170), selected=null (Java behavior) | 10-second-campaign.png |
| Back/ESC navigation | PASS — Back (planet) → menu; ESC (planet, selected) → deselect; ESC (planet, none) → hide; ESC (in-game) → PausedDialog; Quit → exit-confirm → OK → menu (isGame=false) | 07, 08, 09, 11, 13 |
| Tech Tree button | PASS — placeholder toast "Tech Tree — not ported yet" (W9-T2 wires the real tree), dialog intact | 17-techtree-placeholder.png |
| Console | **ZERO errors** the whole session (both planets, quit/re-entry, tech tree, after the fix). "PlayEvent is not defined" NOT reproducible: events.ts L73 `export class PlayEvent {}`, imported in game/logic.ts + game/research.ts — intact (W9-R1's sighting was a transient in-flight fast-refresh artifact) | console scans after every phase |
| Post-fix smoke | PASS — modal → OK → planet view (fade-in working) → hover/click/launch → in-game serpulo-170, console clean | 20-23 pngs |

## 4. Java sources consulted

- `mindustry/ui/dialogs/PlanetDialog.java` L179-295 (first-show select dialog, show(),
  rebuildButtons), L895-905 (viewPlanet/lastplanet), L1368-1452 (playSelected).
- `mindustry/content/Planets.java` L57/L114/L153 (startSector: tantros 10 / erekir 10 /
  serpulo 170 — port matches), serpulo ruleSetter.
- `mindustry/content/SectorPresets.java` L22-30 (groundZero: captureWave 10,
  startWaveTimeMultiplier 3), L166-169 (onset: **no captureWave**).
- `mindustry/type/SectorPreset.java` L77-95 (initialize + planet-data remap: preset
  default sector ids get remapped — port's 170:groundZero binding matches the effective
  shipped state).
- `mindustry/type/Planet.java` L287-316 (getStartSector/getLastSector).

## 5. Remaining gaps + CROSS-TASK REQUESTS

1. **→ W9-T1**: The Onset (erekir-10) launches with `waves=true, waveTimer=true` forced
   by launchSector and `winWave` unset (Java onset preset has no captureWave; Erekir's
   start sector is attack-style). VLM saw "Wave in 29:58". Verify whether onset.msav's
   own tag rules should win (attack mode / no wave timer) instead of the forced overlay.
2. **→ W9-A4b**: sun glow behind the first-run select modal is faint (the bright disc is
   behind the modal panel; only halo edges + orbit lines peek out). Brightness/size of
   the solar-system backdrop is rendering polish in their scope (drawSolarSystem is in
   my file but rendering-fidelity ownership is A4b — coordinate before editing).
3. **→ W9-A2c (HUD)**: bundle `nearpoint` warning "LEAVE DROP POINT IMMEDIATELY" shows
   immediately at game start on Ground Zero — check the near-spawn warning trigger range.
4. Sector saves/bases/invasions remain unported (every launch = fresh sector — documented
   in the file header); tech-tree gating of preset sectors waits on W9-T2.
5. Tech Tree button is an intentional placeholder (showInfoFade toast) until W9-T2.

## 6. Verified-by

```bash
agent-browser --session W9-A4av2 open http://localhost:3000/   # + mouse move/down/up click sequences
agent-browser --session W9-A4av2 eval "<scene probes: root children, PlanetDialogImpl.planet/selected/uiAlpha, OK disabled, hover pick>"
agent-browser --session W9-A4av2 screenshot agent-ctx/W9-A4av2-*.png   # 23 shots
z-ai vision -p "…" -i W9-A4av2-XX.png -o W9-A4av2-XX-vlm.json         # 7 reviews
agent-browser --session W9-A4av2 console   # rg -i "error|exception|PlayEvent|uncaught" → 0 hits
bun run lint   # clean; bunx eslint src/game/mindustry/ui/dialogs-campaign.ts → exit 0
```

Note: one transient agent-browser connection loss mid-session (browser relaunched, state
redone from scratch — flow re-verified cleanly afterwards). W9-A4ac's "blank screen"
bootcheck did not reproduce; boot is normal.
