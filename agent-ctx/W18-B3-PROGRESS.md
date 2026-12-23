# W18-B3 PROGRESS — W17 Regression Audit (AUDITOR)

Task: item 28 — regression audit of W17 wave (lost session, unreviewed diffs).
Tags: `w17-mid` (ef0bf9a), `w17-final` (6a2292d).
Constraint: review-only; may fix ONLY files nobody owns (per ownership map).

## Plan
1. [ ] Enumerate W17 diff scope (both tags), get file lists + stats.
2. [ ] Audit focus files (largest/riskiest first):
   - entities/legs.ts (NEW 968 LOC)
   - input/commandmode.ts (NEW)
   - net/packet-io.ts + net/network-io.ts (NEW)
   - io/legacy-saves.ts (NEW)
   - world/blocks/units.ts (126 lines changed)
   - buildblock.ts, powerblocks.ts (z-queue flush isolation)
   - distribution.ts (292 lines)
   - font.ts (physical-px rasterization rewrite)
   - mobileui.ts (122 lines), hud.ts (Scl.scl(3)), widgets.ts (TextField)
   - app/page.tsx + boot/launcher.ts (splash)
3. [ ] Check W17 commit message claims vs actual code ("58 tests" etc.)
4. [ ] Live spot-checks of 5 riskiest findings (desktop + mobile)
5. [ ] Report → agent-ctx/W18-B3.md + cross-task requests

## Findings log (append as discovered)
(starting)

### legs.ts (968 LOC) audit — DONE reading vs LegsComp/MechComp/UnitType
Findings (to verify live later):
- B3-L1 (LOW): units.ts init L1707 `stepShake = Math.floor((hitSize-11)/9)` vs Java
  Mathf.round (L1010) — hitSize 15.5..20 units lose step shake (e.g. fortress 16?).
  Also hitSize<11 → -1 vs Java 0 (harmless — only >0 checks).
- B3-L2 (LOW-MED visual): legs.ts applyColor L751-760 missing Java drown mixcol
  (UnitType.applyColor L1991-1992 `Draw.mixcol(mapColor*0.83, drownTime*0.9)`) —
  drowning spider legs not dark-tinted.
- B3-L3 (LOW): legsDestroyEffects L562 region name `${name}-leg-base` lacks Java
  UnitType.load fallback to `${name}-leg` (legBaseRegion). Visual only on death fx.
- B3-L4 (MED visual): deltaX/deltaY = vel*dt (unit.ts L596) vs Java x-lastX —
  legs of a wall-grinding spider keep stepping in port (Java plants them).
  Pre-existing helper, W17 legs made it visible.
- B3-L5 (INFO): LegsComp.unloaded → resetLegs(1f) not ported (save reload keeps
  stale leg state; legs array reset only on count mismatch).
- B3-L6 (INFO): pre-pass draw deviation (all legs under all bodies) documented
  in header; OK for vanilla. mechSway now wired in unitrenderer L262 (verify).
- IK, resetLegs, update loop, mech walk/extend/sway, drawLegs/drawMech order
  all verified line-by-line vs Java — faithful. moveToward/sin/slope/slerp OK.

### commandmode.ts + inputhandler command regions + logic.ts capture listener — DONE
- commandmode.ts is a faithful PlacementFragment L443-673 port (verified vs Java);
  keybinds genuinely KeyCode.unset in vanilla (Binding.java L48-66) → port's
  keyTap(KeyCode.unset) no-op is faithful. Lazy-CommandAI deviation documented.
- inputhandler commandUnits: matches Java L309-405 (canTarget gate, formation
  groups per collision layer, Fx.attack/moveCommand, paused gate). OK.
- logic.ts destroyToDerelict: approximates Teams.java L328-362 (immediate
  changeTeam vs Java's buffered Call.setTeams — equivalent outcome). OK.
- powerblocks.ts z-queue: flushStaticZ isolation + renderer safety-net drain +
  per-frame laserOpacity read (Renderer.java L165-167 verbatim) — GOOD fixes.
- B3-P1 (LOW, pre-existing): power-source powerProduction = 1000000/60 ≈ 16666.7/tick
  vs Java PowerSource.powerProduction = 10000f → sandbox source 1.67× too strong.
  content/blocks.ts L5064 (not W17, not owned by me).
- unitrenderer mech sway: unit.x/y mutated w/o try/finally — exception mid-draw
  leaks the sway offset permanently (B3-U1, LOW; Java has same trns pattern but
  its draw never throws here).
- font.ts physical-px rewrite: internally consistent (raster=size×Scl.scl×dpr,
  layout=CSS px, snap 0.5-grid; EXACT table extended 27/36/45 + mono 24/32/40 +
  icon 45/60/75). Verify live on mobile page.

### Scope + claims (DONE)
- Full W17 wave landed as ONE squash commit 8157402 (37 files, +6599/-817);
  w17-mid ef0bf9a + w17-final 6a2292d NOT ancestors of HEAD (tags point into
  origin/main lineage). All new files (packet-io, network-io, legacy-saves,
  legs, arcnet proxy) EXIST in HEAD. next.config.ts + tsconfig.check.json also
  in the wave.
- B3-C1 (MED, claims-vs-reality): w17-final message claims "MP join chain
  complete (verified vs real server, 58 tests)". NO test files exist anywhere
  (no *.test.ts / *.spec.ts outside node_modules), NO "test" script in
  package.json. Claim has zero repo artifacts → treat MP join as UNPROVEN,
  must be verified live (A5's job; I spot-check join below if time).

### net/packet-io.ts audit — DONE (A5 owns; audit-only)
- PacketSerializer framing verified byte-for-byte vs ArcNetProvider.java
  L490-577: [u8 id][u16 uncompressedLen][u8 comp][payload]; comp=0 raw / 1 LZ4;
  LZ4_MIN_LENGTH=36 + StreamChunk exemption exact (L565-566).
- Net.java static block L46-56: 0 StreamBegin, 1 StreamChunk, 2 WorldStream,
  3 ConnectPacket, 4 AssetRequirementStream, 5 AssetStream — TS constants match.
- Framework ids Ping=0/Discover=1/KeepAlive=2/RegisterUDP=3/RegisterTCP=4 +
  writeFramework layout (i32 cid for 3/4) verified vs ArcNetProvider L601-626.
  NOTE: Ping payload (i32 id + isReply) NOT parsed by decodeFrameBody (fwid
  returns id:-1); OK only if net-client never needs roundTripTime — A5 to note.
- KickReason ordinals + quiet(gameover-only) verified vs Packets.java L17-22.
- StreamBegin [i32][i32][b] / StreamChunk [i32][u16][bytes] verified vs
  Packets.java L95-128. TypeIO.readString UTF-8 decode handles ≤3-byte seqs
  (BMP) — TypeIO.writeUTF in arc writes modified UTF-8; 4-byte surrogates would
  be written as 2×3-byte sequences, decode handles them independently → OK.
- LZ4 block decompress: literal/match/offset semantics + overlapping-match
  byte-copy correct per LZ4 block spec; literals-only writer emits valid blocks.
- Call packet ids 6..164 (28 ClientSnapshot, 33 ConnectConfirm, 60/61 Kick,
  117 SetPosition, 133 StateSnapshot): UNVERIFIABLE statically — Call.java is
  generated by the annotation processor at build time, absent from ref tree.
  Header claims "extracted from release jar (W16-A5 F4)". Only live join or a
  real 159.7 server dump can confirm. Flagged for A5.

### net/network-io.ts audit — DONE (A5 owns; audit-only)
- loadWorldFromBytes order verified 1:1 vs NetworkIO.java loadWorld L71-106:
  Time.clear → readDataPatches → rules(plain JSON) → mapLocales → map tags →
  wave/wavetime/tick/rand0/rand1 → Groups.clear → player id/read/id →
  content header → map → team blocks → markers → custom chunks. ✓
- Custom chunks: Java ALWAYS writes i32 count (SaveVersion.writeCustomChunks
  L89-99), even 0 → real 159.7 server sends ≥4 bytes → port's
  `if (stream.remaining > 0)` guard parses it identically; older-159.0 servers
  (0 bytes) tolerated where Java would EOF→error.mismatch. DOCUMENTED, benign.
- B3-N1 (LOW, doc'd): Java calls player.reset() before read + player.add()
  after; port mutates Vars.player in place, stashes unit/x/y in netViewPos /
  netPlayerUnit (consumed by join flow). Player never registered in
  Groups.player — check port Groups has player group consumers (A5).
- PlayerComp rev-2 wire field order verified vs header + TypeIO conventions:
  s rev, b admin, b boosting, i color, ub lastCommand, f mouseX/Y, name
  (b1+UTF|b0), s16 selectedBlock, i32 selectedRotation, b shooting, b team,
  b typing, unit (b 0/1 tile /2 id+i32), f x, f y — consistent with
  PlayerComp.read ordering. Cannot read generated code — trust + live test.

### io/legacy-saves.ts + saveio.ts v1-3 audit — DONE (un-owned → could fix)
- readLegacyMap verified line-by-line vs LegacySaveVersion.java L19-105: floor
  pass (air→stone, consecutives), block pass (occupied multiblock check,
  enabled=true, legacy chunk, health u16, packedrot nibbles w/ 8-escape team,
  items/power/liquids legacy reads, cons.valid skip, build.read(in, version)),
  air-consecutives skip — ALL match.
- PowerModule has NO legacy override in v159.7 (read(Reads) only; BlockModule
  default delegates) → port `power.read(input)` w/o legacy flag is CORRECT
  (verified PowerModule.java L28-34, ItemModule.java L308-321 legacy=ub count,
  LiquidModule.java L170-184 legacy=ub count — port passes true for both ✓).
- readLegacyShortChunk semantics: Java shares one stream (chunkReads.input =
  outer DataInput, SaveFileReader L159-164) so Java's health/packedrot/team
  reads from `stream` == chunk bytes; port copies chunk then reads header from
  copy → byte positions identical. Verified equivalent. (Chunk length trusted,
  not re-verified — same as Java.)
- Save1/2/3 classes match Save1.java/Save2.java/Save3.java exactly (v1/2:
  readLegacyEntities only; v3: team plans with RAW INT config + legacy
  entities). Save3 plan layout s16,s16,s16,s16,i32 verified.
- LegacyRegionSaveVersion.read region order meta/content/map/entities + finally
  setTemporaryMapper(null) — port saveio.ts L1147-1162 matches Java.
- MINOR CAVEAT (B3-S1, INFO): arc Pack.leftByte not in mirror; TS masks nibble
  to 0..15 (sane). If arc leftByte were sign-extended, Java's escape `==8`
  would never fire — either way port behavior is the intended one. No action.
- VERDICT: legacy saves faithful. Live check queued (canyon.msav v2).

### world/blocks/units.ts + payloads.ts + drawf.ts construct region — DONE (A11/A7 own)
- units.ts W17: removed local drawConstructUnit (W15 4x-too-big) → canonical
  Drawf.construct (drawf.ts L493-696). UnitFactoryBuild.draw (L360-396) matches
  Java UnitFactory.java L372-389 verbatim (rotdeg-90, progress/plan.time,
  speedScl, time, Layer.blockOver). Reconstructor matches Reconstructor.java
  L294-298 (old unit alpha 1-progress + reset + construct). ✓
- Drawf.construct port verified vs Drawf.java L556-603: Building form default
  size block.size*tilesize-4 ✓, Pal.accent ✓, scan line L597-600 ✓ (port adds
  explicit Lines.stroke(1); Java inherits static default 1 — benign INFO),
  u_time = -time/20 ✓, stripe band math = unitbuild.frag step(|sin|,0.9) ✓,
  reveal pass c.a=orig.a²·progress ≈ progress documented ✓.
- B3-D1 (LOW): port ItemSource.updateTile (distribution.ts) omits Java's
  `produced(outputItem)` (ItemSource.java L99) — team production-stat counts
  only; no gameplay effect in sandbox. A2 file.
- B3-D2 (LOW-MED coverage): port ghost tiling dispatch handles duct/armored-
  duct, conveyor family, conduit family, duct-router ONLY. Java also overrides
  drawPlanRegion in StackConveyor, OverflowDuct, DirectionalUnloader,
  DirectionBridge — those port ghosts fall back to generic fullIcon (no blend
  variant). A2 file (item 14 adjacent).
- getPlanTiling/buildBlendingCore/blendsPlanDir verified line-by-line vs
  Autotiler.java L21-38 (blendFinder: footprint lo=-(size-1)/2 hi=size/2 ✓,
  last-writer-wins ✓), L77-86 (getTiling: tile null → null; directionals;
  worldContext), L101-138 (buildBlending chain), L179-188 (blends plan test
  then world). Port linear scan over [plans,linePlans,selectPlans] ≡ Java
  QueryEachable(allPlans)+selectPlanTree because blendFinder always returns
  false (quadtree scans everything) — VERIFIED vs InputHandler.java L876-885.
- Duct/Conveyor/Conduit/DuctRouter drawPlanRegion ports match Java
  (Duct.java L73-84 scl+alpha .5 bot/top; Conveyor L72-79 regions[bits[0]][0]
  w/h×bits×scl; Conduit L107-120 pa/botColor; DuctRouter L60-63 base+top rot).
  ✓
- PayloadDeconstructor draw (payloads.ts): constructXY form + Pal.remove line
  matches PayloadDeconstructor.java L77-85 ✓ EXCEPT B3-PD1 (LOW): Java first
  calls `deconstructing.set(x + payVector.x, y + payVector.y, payRotation)`
  — port never moves the payload during deconstruct: drawShadow uses stale
  payload pos while constructXY uses block center. Symptom: deconstructing
  payload doesn't slide to center like Java. A11 file.
- hud.ts Scl.sclx(3) spacerImage verified vs PlacementFragment.java L698-703 ✓
  (height<=Scl.scl(3) return; draw w, h-Scl.scl(3)). A4 owns rest of hud.
- widgets.ts TextField W17 (A8 owns): touchDown/touchDragged/keyDown now match
  arc TextField.java L899-1000 (setCursorPosition w/o clearSelection — R9-19
  root cause; keyDown un-hides caret only; touchDown hasSelection=true ✓).
  Gesture hook (pointerdown capture → focusHiddenInput) is a sound web-only
  addition. B3-W1 (LOW): leftover `console.info('[W17-A9] field gesture
  focus: userActivation=…')` TEMP PROBE in production widgets.ts (marked
  "remove after live mobile verification") — A8 cleanup.
- page.tsx splash (A8 owns): reworked to EXACT LoadRenderer progress-0 frame.
  Verified vs LoadRenderer.java L112-186 + L425-446: lattice stroke 5s/
  poly4 radius 30s/60s grid/color #19150c (accent lerp black .9) ✓; light
  Fill.light max(w,h)*.6 a(.15) ≡ radial 60vmax ✓; viewport aspect 1.94 fit +
  portrait fullscreen ✓; rad=min(m/3.1, m/2-110s) rad2=+110s stroke 5s #7f693f
  ✓; band bsize*1.5=120s black + Lines.rect(xspace=10 pushes verticals
  off-screen — arc Lines.java L472-483 VERIFIED space semantics) ✓; no
  chevrons/text at progress 0 (assets.isLoaded("tech") gate) ✓. Faithful.
- game.ts playtestingMap + dialogs-editor resumeAfterPlaytest + dialogs-
  gameover quitFromGameOver: match Control.java L408-427 / GameOverDialog
  L133-140 pattern ✓. B3-G1 (LOW): Java Control.playMap L420-427 also resumes
  the editor when world.isInvalidMap() && playtest (booted out of map) — port
  equivalent not found in game.ts/dialogs-editor.ts. A9/A10 file.
- physics.ts consumeUnitWalked (MechComp walked flag) + exported
  deconstructFinish — match MechComp.java L21-30 consume/reset semantics ✓.
- env-binding.ts: liveRules getters + unitCap + wave setters verified verbatim
  vs Units.java L119-125 ✓ and LExecutor write cases — faithful R9-24 fix.
- content/units.ts: BuildWeapon aims at buildPlan (BuildWeapon.java L36-44 ✓);
  defaultCommand 'mine'/'rebuild'/'repair' match UnitCommand names (ai/
  UnitCommand.java L80-87 ✓).
- renderer.ts: drawGroundLegsPass pre-pass + units.drawBuildBeams pass +
  per-frame laserOpacity read — all verified vs Renderer.java L165-167 +
  UnitType.java L1497-1515/L1473. ✓ (legs pre-pass ordering deviation
  documented in legs.ts header — vanilla-equivalent.)
- blockrenderer.ts flushStaticZ hardening: mutate-queue-before-run + try/catch
  isolation — correct anti-R9-7 fix, mirrors Java sorted-flush resilience. ✓

### buildblock.ts — DONE (un-owned → could fix)
- W17 R9-13 change verified vs Block.drawPlaceText (Block.java L538-560):
  setUseIntegerPositions(false) + setScale(1/4/Scl.scl(1)) before measuring/
  drawing, restore ints + setScale(1) after — protocol MATCHES. Restore runs
  even when drawn.length===0 (no scale leak). font.getWidth uses current
  data scale (font.ts L1217 getLayout) ✓.
- B3-B1 (MED, cross-task): the itemsLeft icon+count row above ConstructBuild
  is a PORT INVENTION — Java itemsLeft is NEVER drawn (ConstructBlock.java
  itemsLeft only used for accounting L313-430; Java hover shows only the
  standard bars panel). If 1:1 is strict, the row should not exist; if kept
  (user expects small text?), A4/A9 must confirm against the real game what
  vanilla shows above a hovered constructing block (nothing in world space).

### Claims vs reality (DONE)
- B3-C1: "58 tests" — no test artifacts (see Scope section).

### R3 RESUME (re-dispatch) — W18 working-tree audit (user item 28 extension)
Scope: `git -c core.preloadIndex=false diff` (git threads exhausted — use that flag).
19 files +1584/-364: page.tsx, batch.ts, font.ts, region.ts, shaders.ts, element.ts,
widgets.ts, research.ts, drawf.ts, fogrenderer.ts, inputhandler.ts, mobileinput.ts,
net-client.ts, blockconfig.ts, dialogs-editor.ts, hud.ts, mainmenu.ts, ui.ts, storage.ts.
NOTE: W18-B1 landed arc-graphics changes (batch Lines simple-miter, region 1x1 inset,
shaders highp) — audit below. Other agents still editing tree concurrently.

## R3 findings — W18 working-tree (arc graphics core first)

### batch.ts (W18-B1 changes; UN-OWNED → fixed by me)
- **B3-R3-1 (CRITICAL — FIXED)**: Lines.endLine/endLineWrap lost Java's
  `building` check + reset (Lines.java L153-157 `if(!building) throw;
  polyline(...); building = false;`). building stayed true forever → the NEXT
  beginLine() anywhere threw "already building" for the rest of the session.
  Callers affected: effects.ts L4231/4270/4328 (Fx), drawers.ts L1442,
  defense.ts L475 (shield domes), batch curve/ellipse. First polyline effect
  after boot would kill every subsequent one (thrown inside draw).
  FIX: batch.ts L1302-1315 restored check+reset (Java-faithful).
- **B3-R3-2 (LOW — FIXED)**: mix-color upload `/254` without the 0xfe mask:
  Java Color.intToFloatColor (Color.java L343-347) masks alpha byte `&
  0xfeffffff` at pack, shader ×255/254 (SpriteBatch.java L481) → effective
  t = (byte&0xfe)/254 ≤ 1.0. Port raw byte/254 let t=255/254=1.0039 → mix()
  EXTRAPOLATED past the tint color (overshoot where Java clamps at exactly 1).
  FIX: batch.ts L611 + L620 `((m >>> 24) & 0xfe) / 254`.
- **B3-R3-3 (INFO, no fix)**: PRIMARY vertex-color alpha keeps full byte
  (0xff) → shader ×255/254 = 1.0039 vs Java 1.0 (toFloatBits mask + shader =
  exactly 1.0). ≤0.39% over-blend, sub-LSB of 8-bit output; documented
  deliberate uint32 design at batch.ts L20. Exact parity would require masking
  at every pack site — risk > benefit. Left as documented deviation.
- Lines.polyline + preparePointyJoin W18-B1 rewrite: verified line-by-line vs
  Lines.java L169-256 — faithful (loop bound i<len-2, x3/x4 saved before
  flat-endpoint overwrite D/E, wrap tail q1..q4 order, straight-join 0/2π case,
  simple always-miter). arc() arcFloats reuse = Java static FloatSeq ✓.
  ellipse double-draw retained ✓ (Java bug kept 1:1).
- region.ts 1x1 quarter-texel inset: matches TextureRegion.java set(float)
  L113-132 exactly (verified incl. V-flip equivalence — inset shrinks toward
  center both conventions). GOOD fix (white-rect bleed). ✓
- shaders.ts highp v_texCoords/u_texture: byte-for-byte Java fragment shader
  (SpriteBatch.java L472-476) ✓. mix via u_color uniform remains a documented
  web-port structural difference.
- ScissorStack rect pooling: pop() still returns the recycled rect; comment
  documents aliasing hazard = Java. OK.

### R3 findings — W18 working-tree (game files; all audit-only, owned by others)

### inputhandler.ts (A6/A9/A12 own) — command-mode W18 changes
- commandmodehold (default TRUE, SettingsMenuDialog L417) hold-semantics port ✓
  (DesktopInput.java L300-310 verbatim; gate `!locked && block==null && !hasField &&
  !hasDialog && !boostConflict` — port's enclosing !hasField guard covers hasField/
  hasDialog ✓). Desktop exit no longer clears selectedUnits ✓ (Java L308-310).
- G (selectAllUnits) / H (selectAllUnitFactories) / control groups num1-0: verified
  vs DesktopInput.java L315-420 line-by-line ✓ (Rect.overlaps math exact, 400ms
  double-tap camera centroid, distinctcontrolgroups removal, prune loop).
- Binding defaults verified (Binding.java L39-84): G/H/alt/ctrl/num1..num0 ✓.
  selectAllUnitTransport = KeyCode.unset → port skipping it is FAITHFUL (INFO).
- finalizeSplan ctrl+drop → planConfig.showConfig ✓ (DesktopInput.java L795-808).
- BuildPlan.isDone port = BuildPlan.java L150-161 verbatim ✓.
- B3-R3-4 (LOW, cross-task A6): control-group prune + G-key global select use
  `u.player == null` for Java isCommandable() (= controller instanceof CommandAI,
  UnitComp.java L504) — logic-controlled units (maps with microprocessors) get
  selected/commandable in port, excluded in Java. Same known lazy-CommandAI
  deviation as W17 (documented in file). No action unless user hits logic maps.
- B3-R3-5 (INFO): payloads.ts L577 + production.ts L936 canCreate miss the
  `(isCampaign && team==waveTeam)` getCap clause (Units.java L121) — unreachable
  in practice (pvp-campaign only, since !pvp already covers campaign wave team).
  env-binding.ts + hud.ts versions have it ✓.

### blockconfig.ts PlanConfigFragment (A13's region) — AUDIT PASS
- PlanConfigFragment.java L23-83 port verified line-by-line: showConfig guards,
  getPlanConfigs dispatch (PayloadSource/PayloadRouter/Constructor/UnitFactory),
  ItemSelection closeSelect, update guard (isDone/keep) + position
  (drawx/drawy - size*ts/2 - 1), Actions 0.07/0.06 scale tweens ✓. Faithful.
- wiring: blockConfig.build() calls planConfig.build(parent) (Java InputHandler.add
  L2263 same-parent order inv→config→planConfig ✓); inputhandler L1700 binds
  inputSource (selectPlans/plans/playerDead) ✓.

### mobileinput.ts (A1 owns) — W18 command changes
- tap chain L704-708 `(commandMode && units>0) || buildings>0 → commandTap` ✓
  matches Java L704-706; tapCommandUnit now the shared FULL port (buildings toggle
  + unitCommandChange trigger ✓ vs InputHandler.java L1127-1151).
- update L800-805: !commandMode clears buildings AND units ✓; validate adds
  player==null (allowCommand ≈ lazy-CommandAI, documented) ✓.
- toggleCommandMode button L311-316 verbatim (no exit-clear) ✓.
- INFO: Java `count==3 && net.active()` pingLocation branch not ported (MP-only).

### hud.ts (A4 owns) — bars/unitCap W18
- unitsGetCap = Units.java L119-125 verbatim incl. campaign clause ✓.
- power-balance bar re-reads getPowerBalance() per frame in the name supplier ✓
  (PowerNode.makePowerBalance L126-131) — fixes frozen "+X/s" (item 10).
- Turret heat bar = Turret.java L192-200 ✓ (heatReq unported → reads 0, honest
  cross-task note in code). DirectionalUnloader −items ✓, liquid-void −liquid
  (name-keyed, port-class workaround) ✓, PayloadDeconstructor +progress ✓
  (PayloadDeconstructor.java L45-49).

### storage.ts (A7 owns) — CoreBuild.isCommandable
- = CoreBlock.java L265-269 verbatim ✓ (cores commandable only in editor for
  non-default team).

### mainmenu.ts (A3 owns) — logo/version position
- Java MenuFragment.java L116-131 verified: fy flip math + portrait Scl.scl(30)
  offset ✓; version text below logo ✓. B3-R3-6 (INFO): port omits Java's
  `- Core.scene.marginTop` in `height` (vanilla sets marginTop only for OS-notch
  insets / macnotch — 0 in practice for this port).

### font.ts (A14 owns) — shared UI.packer + lazy page textures
- Shared 4096×2048 packer = Java UI.packer (Fonts.java L241) with documented
  memory rationale; ensurePageTexture + flushDirtyPages fix the item-5 page-spill
  (glyphs packed after initGL kept texture=null → silently skipped) — root cause
  analysis is sound; drawLayout/drawLayoutWorld now flush at entry + LOUD
  warnNullTexture tripwire. markupEnabled default false + def/outline only ✓
  (UI.java L119-120). initGL context-change rebuild disposes SHARED textures
  once, all six fonts re-init ✓. WARN: none — architecture OK. Live font check
  pending (Chrome blocked).

### net-client.ts (A5 owns) — bridge candidates + diagnostics
- bridgeWsUrlCandidates (gateway relative + same-host direct :3001) + open-failure
  advance ✓ sound; onerror-detach prevents double-advance ✓; null-ws safe via
  try/catch in closeActiveJoin ✓.
- B3-R3-7 (LOW, cross-task A5): WS_OPEN_TIMEOUT (8s) fires failJoin without
  trying the next candidate — a silently-hanging WS (firewalled drop) aborts the
  join instead of advancing to the direct :3001 URL. Suggest: on timer fire,
  detach + transportFailed() instead of failJoin().

### dialogs-editor.ts (A9 owns) — WIP persistence + MapView 1:1 rewrite
- WIP editor-wip.msav snapshot: DOCUMENTED web-port adaptation (Java has NO
  autosave — verified claim by A9's header; quit-confirm deletes snapshot so
  "unsaved changes will be lost" stays true). Debounce + epoch + serialized
  IndexedDB write chain + pagehide flush = sound.
- MapView rewrite verified vs Java MapView.java L20-330: zoom-derived scale ✓,
  project() trunc + even-multiblock -0.5 shift + tool-swap ✓, act WASD pan
  equivalence (offset-units math checked) ✓, scroll zoom ×(1-amountY/10)
  clamp [0.2,20] + requestScroll ✓, no bounds gate on strokes ✓, line mode-1
  drag snap + raw release point ✓, draw: Pal.remove rim + GridImage (GridImage
  .java L15-32 exact incl. jump + last-line +1) + quarter guides + center cross +
  brush pixelCircle (Geometry.java L160-207 + Angles.java L56-60 atan2 arg order
  VERIFIED — port's atan2(cy-py,cx-px) is exact) + pencil-square + multiblock
  square + Scl.scl(2)/(3) strokes + final frame ✓. line.edit=false fix = Java
  enum default ✓ (EditorTool.java L28: line has no edit=true body).
- VERDICT: high-fidelity; no bugs found in the audited regions.

### research.ts (A10 owns) — bestCoreType/wave banking: settings-based
  substitute for sector saves; remove-on-loss ≈ SectorInfo.prepare semantics.
  OK (A10's design).

### fogrenderer.ts (A13 owns) — GC scratch buffers: projScratch/copyProjScratch
  separation correct for the drawFog→copyFromCpu nest; flaggedScratch reuse ✓.
  No aliasing hazards. OK.

### element.ts (UN-OWNED) — dragged pointer-0 gate = Element.java L208-226
  exact ✓ (both touchDown return false + touchDragged early return;
  __mindustryMobile__ global set by vars.ts L474 ✓ — earlier grep display glitch
  suggested a mismatch; re-verified, all readers use __mindustryMobile__).

### widgets.ts (A8/A1 own) — inputmode/autocapitalize OSK additions:
  documented web-only, digitsOnly→numeric/floatsOnly→decimal ✓ sound.

### page.tsx splash ladder (A8 owns) — CSS bands recompute the port Scl ladder
  formula exactly for dpr {1,1.5,2,2.25,2.5,2.625,2.75,3,3.5,4} (all verified
  by hand). B3-R3-8 (INFO): uncommon dprs (1.25/1.75/3.25) fall back 0.667
  (formula: 0.8/0.571/0.615) → one-frame scale jump at splash→canvas handoff on
  those devices; CSS cannot express round(). Acceptable.

### drawf.ts (A7 owns) — comment-only phantom-region correction ✓.

## R3 INFRA BLOCKER
- Chrome launch fails: pthread_create EAGAIN — system thread cap 925 shared by
  5 concurrent agent-browser sessions (daemons 21:41/21:42/21:45/22:15/22:29).
  Retried 7×. Dev server :3000 had CRASHED (Turbopack thread exhaustion) —
  restarted it (bun run dev, 200 OK, lint clean). Live spot-checks pending on
  Chrome availability.

## R5 RESUME (re-dispatch #5) — INFRA INCIDENT + WORKAROUND (ALL AGENTS READ)
- 06:00-06:10: :3000 dev server DEAD. Root cause chain (dmesg verified): Chrome
  memory blowup (VSZ 1.5TB, thread-exhaustion) → global OOM kills 05:18-05:20
  (chrome×2 + next-server pid5792 rss 1.57GB) → the root-owned ossfs FUSE daemon
  (mounts /home/z/my-project/upload, /home/sync, /home/official_skills,
  /tmp/my-project) died/hung → EVERY readdir/getattr/mount touching those paths
  hangs forever in D state (kernel fuse_lock_inode; hung_task >368s).
- `next dev` startup scans project root incl. upload/ → every next-server wedges
  in D state unkillable (SIGKILL pending, never delivered). Zombies now hold
  :3000 + :3002 permanently (only infra reboot frees them). `umount`/`mount
  --bind` over upload also wedges (FUSE d_revalidate). No root/sudo available.
- **WORKAROUND (WORKING, in use by B3): dev server on :3003** inside a private
  user+mount namespace at /tmp/w18stage (bind-mounted src/public/node_modules/
  .next + copied root configs → watcher never sees upload/):
  ```bash
  mkdir -p /tmp/w18stage/{src,public,node_modules,.next} && cd /tmp/w18stage
  cp -p /home/z/my-project/{package.json,next.config.ts,tsconfig.json,next-env.d.ts,postcss.config.mjs,tailwind.config.ts,components.json} .
  printf 'node_modules\n.next\n' > .gitignore
  nohup unshare --map-root-user --mount bash -c '
    mount --bind /home/z/my-project/src /tmp/w18stage/src
    mount --bind /home/z/my-project/public /tmp/w18stage/public
    mount --bind /home/z/my-project/node_modules /tmp/w18stage/node_modules
    mount --bind /home/z/my-project/.next /tmp/w18stage/.next
    cd /tmp/w18stage && exec /usr/local/bin/bun run next dev -p 3003' \
    > /home/z/my-project/agent-ctx/dev3003.log 2>&1 &
  ```
  (200 OK, Ready 617ms; verified 06:12). agent-browser → http://localhost:3003/
  NOTE: /home/z/my-project/.next was renamed .next.bak-w18b3 by me (stale lock);
  fresh .next in use. Proxy :3001 unaffected (bun, no FUSE access).
- ORCHESTRATOR: other agents' :3000 sessions are bricked until sandbox reboot.

### R5 static audit — distribution.ts W17 diff (292 ln) — DONE (A2 owns)
- buildBlendingCore/blendsPlanDir/getPlanTiling/AutotilerPlan/planDirectionals +
  Duct/Conveyor/Conduit/DuctRouter drawPlanRegion ports — verified in R3 vs
  Autotiler.java L21-38/L77-86/L101-138/L179-188 (see units.ts section). ✓
- ItemSource.draw (ItemSource.java L77-87): cross-full placeholder / item-color
  Fill.square tilesize/2-0.00001 + frame region on top ✓; drawSelect =
  BuildingComp.drawItemSelection L1255-1263 (24/4=6 h, darkGray mixcol offset
  1) ✓; updateTile rate-limit 60/20=3 ticks ✓ (B3-D1 missing produced() —
  logged R3).
- LiquidSource.draw (LiquidSource.java L71-85): base → source-bottom →
  cross|drawTiledFrames(size,x,y,0,liquid,1) → base again — EXACT match ✓
  (port's 4-zero padding ≡ Java single 0f padding; 'cross' + 'source-bottom'
  sprites CONFIRMED present in sprites.aatls via strings). drawSelect ✓.
  promptText mobile OSK + desktop .disabled(allowEmpty) verified vs
  core/UI.java L313-352 ✓.

### R5 static audit — mobileui.ts W17 diff (122 ln) — DONE (A1/A3 own)
- Live-read mobileInput() refactor (R9-35 root cause: boot-time null capture)
  — CORRECT fix; Java rebuilds these tables per world-load (InputHandler.add
  L2243-2256), port builds once → live closures required. ✓
- Rotate-arrow negation `-(rot*90)` for y-down scene — correct (arc y-up CCW;
  precedent mobileinput.ts L1300-1313, dialogs-schematics L1012). ✓
- promptText: mobile branch via openOsTextInput (Java Core.input.getTextInput
  UI.java L314-326) with allowEmpty=false drop-empty ✓; desktop branch adds
  L342 `.disabled(b -> !allowEmpty && isEmpty())` ✓. B3-M1 (INFO): port
  desktop branch lacks Java L344-350 enter-key submit (minor, non-W17).
- @command.queue button = M1 stub (flag only, queued orders not consumed) —
  pre-existing W14-M1 gap, cross-task A6 (MobileInput.java L303-306 body
  needs queueCommandMode consumption in commandmode.ts).

### R5 — W18 dialogs-editor.ts new diff (A9 owns) — audited OK
- GridImage vertical bars: y-down conversion of Java's bottom-anchored +1
  last-bar height (bar pokes 1px below map bottom edge) — reasoning matches
  GridImage.java L26 + R3 verification. ✓
