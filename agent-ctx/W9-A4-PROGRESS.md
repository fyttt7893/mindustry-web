# W9-A4 Progress — Campaign Planet Dialog (flow + rendering + rotation + hover)

## Mission
(a) flow bug: double dialog on Play->Campaign; (b) sector grid rendering; (c) rotation/zoom;
(d) sector hover text. Files owned: `src/game/mindustry/ui/dialogs-campaign.ts`,
`src/game/mindustry/content/planets.ts` (rendering data only).

## Findings so far (analysis)
- Java flow (PlanetDialog.java L179-234): first open DOES show the "@campaign.select"
  BaseDialog ON TOP of PlanetDialog, BUT sets `state.planet = Planets.sun` first — the
  underlying view renders the SUN solar system (no sector grid, no planet clutter).
  After OK: `state.planet = selected; lookAt(startSector); selectSector(startSector)`.
  => Port bug: underlying view keeps showing serpulo planet + full UI behind the modal
  (VLM: "serpulo appears twice"). Fix = Java-faithful: render sun/solar-system behind the
  select modal.
- Sun: radius 4, NO grid (generator==null -> hasGrid false), SunMesh (orange bloom).
  Children orbit: gier(erekir child), notva, tantros, serpulo(radius1, orbit), verilus,
  erekir. Orbit lines Pal.gray when uiAlpha>0.02 (PlanetRenderer.renderOrbit).
- Java renderSectors L451-500: locked/non-selectable sectors get shadowColor fill (0,0,0,.7);
  start sector (unlocked preset) gets derelict-white pulse drawSelection; hovered gets
  hoverColor fill + drawBorders pulse; selected gets drawSelection accent 0.04 stroke.
- Java hover label (act() L953-980): position = projected sector center, text
  `[accent][ [white]<name>[accent] ]` when canSelect, else gray lock text.
- Port bug candidates in dialogs-campaign.ts:
  1. hoverLabel added to dialog but positioned with PlanetView-local coords (stack offset)
     => mispositioned text.
  2. showCampaignSelect leaves underlying planet = serpulo (Java: sun).
  3. Grid rendering — need live repro to see why VLM saw no grid.
- Sector preset maps exist: public/assets/maps/{serpulo,erekir}/*.msav (groundZero, onset...).
  Launch flow (launchSector) loads maps/<planet>/<preset>.msav — verified files exist.

## Status
- [x] Read brief, W8 summary, dialogs-campaign.ts (full), planets.ts, Java PlanetDialog
      (full), PlanetRenderer.java, Planet.java, Sector.java name(), bundle keys
- [ ] Reproduce double-dialog + no-grid in browser
- [ ] Fix flow (sun view behind select modal)
- [ ] Fix/verify sector grid
- [ ] Rotation + zoom verify
- [ ] Hover label fix
- [ ] Screenshots + VLM evidence
- [ ] lint + report

## Next step
Reproduce with agent-browser session W9-A4.

---
## W9-A4a-c continuation (2026-11-30, session W9-A4ac)
W9-A4a died at turn limit after implementing the flow fix (edits in working tree,
evidence W9-A4a-01..07 — reached "ingame-groundzero" + "ingame-uipath"). Mission now:
verify E2E, fix leftovers (R1 reported transient "PlayEvent is not defined" — imports
verified OK in events.ts L73, logic.ts L37, research.ts L39), report.

- [x] PlayEvent import audit: defined + imported correctly (transient in-flight issue)
- [ ] E2E: Play(243,225) → Campaign(473,225) → select dialog alone (probe root children)
- [ ] planet card + OK → PlanetDialog sector view (Back/OK/Tech row)
- [ ] sector select + Launch → in-game
- [ ] Back / ESC behavior
- [ ] console error check, lint, report W9-A4a.md

---
## W9-A4av2 continuation (2026-12-01, session W9-A4av2) — FLOW E2E VERIFIED

Full E2E re-run from a clean profile (localStorage cleared). ALL flow checks PASS:

- [x] Menu boots (25s incl. content init; `__game` global appears only after boot completes).
- [x] Play(243,225) → Campaign(473,225): root children = `PlanetDialogImpl(V)` +
      `BaseDialog(V)` on top; underlying planet = **sun** (hasGrid false, mode look) —
      Java-faithful (PlanetDialog.java L189). Modal text correct ("Select Starting
      Campaign", Serpulo/Erekir cards, campaign.none desc, OK disabled until card click).
      VLM W9-A4av2-03: modal + cards + dimmed OK + faint sun glow/orbits behind — OK.
- [x] ESC while select modal up → nothing (modal swallows keys, no closeOnBack — matches
      Java); backdrop click → not dismissed (closeable=false). planet stays sun.
- [x] Serpulo card + OK → modal hides, planet=serpulo, selected=Ground Zero,
      campaignselect=true persisted. VLM W9-A4av2-05: planet sphere + hex grid + gold
      selected hex + Back/Launch(sectorTop)/Tech Tree row + top-left list + Difficulty —
      all present, no garbled text.
- [x] Hover sector: hoverSector=Ground Zero at (655,397); hover label "[ Ground Zero ]"
      renders over the sector (VLM W9-A4av2-12). Click selects; sectorTop shows name,
      Threat, description, Launch.
- [x] Launch → in-game: isGame=true, map "Ground Zero", rules.sector "serpulo-170",
      wave 1; HUD + core visible (VLM W9-A4av2-06); dialog closed.
- [x] Erekir path (campaignselect reset): modal → Erekir card → OK → planet=erekir,
      selected=The Onset → Launch → in-game map "The Onset", sector "erekir-10"
      (VLM W9-A4av2-15/16).
- [x] 2nd+ entry (campaignselect=true): PlanetDialog directly, NO modal, planet/last
      sector remembered (serpulo-last-sector=170) — matches Java show() L238-291
      (selected=null on re-entry is Java behavior).
- [x] Back button (planet dialog) → main menu. ESC in-game → PausedDialog; Quit →
      exit-confirm BaseDialog → OK → menu (isGame=false). ESC at planet dialog:
      with selection → deselect only; without → hide. All levels work.
- [x] Tech Tree button → placeholder toast "Tech Tree — not ported yet" (Table on top),
      dialog intact, no errors (W9-T2 wires the real tree later).
- [x] Console: ZERO errors across the entire session (both planets, quit, re-entry,
      tech tree). "PlayEvent is not defined" did NOT reproduce; events.ts L73
      `export class PlayEvent {}` + imports in game/logic.ts + game/research.ts intact
      (earlier "class n" readout was my own rg -r misuse, files are fine).
- [x] FIX applied (1 line, dialogs-campaign.ts show()): `uiAlpha = 1` → `uiAlpha = 0`
      per Java PlanetDialog.show() L247 (`state.uiAlpha = 0f`) — sector grid/orbits/hover
      label now fade IN on dialog open (verified: uiAlpha 0.400 immediately after open,
      0.972 after 1s).
- [x] lint clean (project-wide `bun run lint` + file-specific eslint exit 0).
- [x] Report written: agent-ctx/W9-A4a.md (FLOW part of A4).

Observations for other owners (not flow bugs):
- The Onset launched with waves+waveTimer forced on and winWave unset (Java onset preset
  has NO captureWave; Erekir start sector is attack-style — verify map rules, → W9-T1).
- Sun glow behind the first-run modal is faint (halo mostly behind the modal panel;
  brightening/size is rendering polish → W9-A4b).
- "LEAVE DROP POINT IMMEDIATELY" warning (bundle `nearpoint`) shows at game start on
  Ground Zero — possibly over-eager near-spawn warning (→ HUD owner W9-A2c).
- startSector mapping verified vs Java: serpulo 170 / erekir 10 (Planets.java L153/L57);
  groundZero preset default sector id 15 is remapped by planet data in Java — port's
  170:groundZero binding matches the effective shipped state (no bug).

---
## W9-A4b continuation (2026-12-01, session W9-A4b) — RENDERING + ROTATION part

Java analysis complete (PlanetDialog.java, PlanetRenderer.java, Planet.java,
PlanetParams.java, Sector.java, TechTree.java, SectorPresets.java, arc Mat/Vec3):
- Drag: Java L114-138 rotates camPos; arc Vec3.rotate = R_std(-deg) (verified via
  Mat.setToRotation column-major math). Our port V3.rotate = R_std(+deg) => the
  HORIZONTAL drag component is sign-inverted vs Java (surface moves opposite the
  cursor). Vertical drag is accidentally correct (two sign flips cancel).
- Auto-rotation = planet axial spin (Planet.getRotation L355: offset +
  seconds/(rotateTime/360), rotateTime=1440s; erekir tidalLock => -orbitAngle+90).
  Grid+mesh+arcs all render in the rotated frame (getTransform); lookAt/project
  compensate with R_std(+spin). Port has NO spin at all -> to add.
- Scroll zoom: Dialog.show() sets scroll focus to the dialog => dialog scrolled
  listener works; resized() moves focus to first ScrollPane but events still
  bubble. Likely functional; will verify live. Java mainView.act() L673-676 also
  re-asserts scroll focus each frame — porting that too.
- Grid wireframe (MeshBuilder.buildPlanetGrid + Shaders.planetGrid mouse
  highlight) — NOT ported (only fills). To add: all front tiles outlined in
  outlineColor + mouse-proximity highlight.
- Sector colors (renderSectors L451-500): full chain hasBase->sharded/crux lerp,
  preset requireUnlock unlocked->derelict pulse, else gray, hasEnemyBase->crux;
  non-selectable -> shadow fill. canSelect includes tech-parent rule: fresh save
  => frozenForest (parent groundZero) + aegis (parent onset) SELECTABLE -> gray
  rings. Port currently: only start sector pulse, no gray rings, no enemy data.
- Launch arcs (renderOverProjections L503-513): arc from launcher to hovered/
  selected; launcher = last-played sector; dormant on fresh saves (Java parity).
- Atmosphere (Planet.drawAtmosphere, additive, atmosphereColor 3c1b8f/f07218,
  radIn 0.02 radOut 0.3), starfield skybox (cubemaps/stars — no asset, procedural
  fallback), sun glow brighter (A4a cross-request) — all to add in 2D approx.

BLOCKER (temporary): agent-browser daemon unresponsive ("Resource temporarily
unavailable", only ~340MB RAM free — 16 parallel agents). Implementation first,
single short verify session at the end (rule 8).

Next: implement all above in dialogs-campaign.ts only (no planets.ts change
needed — content Planet already carries rotateTime/tidalLock/atmosphereColor;
campaign module hardcodes the few needed constants with Java citations).

## W9-A4b implementation DONE (dialogs-campaign.ts only, lint+tsc clean)
- Rotation: horizontal drag sign fixed to match arc Vec3.rotate convention
  (PlanetDialog.java L114-138); vertical expressed Java-faithfully.
- Spin (idle auto-rotation): CampaignPlanet.getRotation() (Planet.java
  L355-363; serpulo contentId 5 rotateTime 1440s; erekir contentId 1
  tidalLock => -orbitAngle+90); grid+fills+arcs render spin-rotated;
  lookAt compensates (Planet.lookAt L692-694).
- Scroll: PlanetView.act ports mainView.act L673-676 scroll-focus assert
  (wheel zoom works via dialog scroll focus otherwise).
- Grid wireframe: unique edges in outlineColor, alpha 0.13 + mouse-proximity
  boost 0.55 within 40deg (planetGrid shader approximation) —
  MeshBuilder.buildPlanetGrid L39-67 + Planet.renderSectors L626-637.
- Ownership colors: full renderSectors L451-500 chain (hasBase→sharded/crux
  lerp; preset unlocked→derelict pulse; locked→gray band; hasEnemyBase→crux;
  else shadow fill). hasEnemyBase = captureWave==0 presets (Sector.java
  L144-146); canSelect tech-parent rule => frozenForest/aegis selectable
  (gray rings) via PRESET_TECH_PARENTS + selectablePresets.
- sectorTop: locked branch (Complete:/Capture <parent>, L1284-1300), enemy
  base line (L1307-1309), launch button locked→"@locked"+Icon.lock+disabled
  (L1328-1348); playSelected locked guard (L1379-1381).
- Launch arcs: drawLaunchArc (Planet.drawArcLine L663-690 bezier + animated
  color lerp) from findLauncher (last-played sector) to hovered/selected
  (renderOverProjections L503-513).
- Atmosphere: additive ring bands radIn..radOut in atmosphereColor
  (Planet.drawAtmosphere L537-553; serpulo 3c1b8f, erekir f07218).
- Starfield: 150 seeded star dirs projected like a skybox at infinity
  (PlanetRenderer skybox L38; cubemap asset not shipped — procedural).
- Sun glow: brighter/larger additive halo (A4a cross-request).
- NOT ported (documented): serpulo attackSectors enemy-base data (asset
  absent), planet mesh biome lighting (texture has baked lighting).

Next: browser E2E (drag 2 angles, scroll zoom, hover label, colors), then
report W9-A4b.md.
