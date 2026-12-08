# W14-D2 — JAVA GROUND TRUTH for round-7 items (Mindustry v159.7 + Arc @208a754044)

Sources (both verified this session):
- Mindustry v159.7: `/home/z/mindustry-ref/mindustry/core/src/mindustry/**` (full 832-file core/src restored from the
  official v159.7 tarball; `gradle.properties` pins `archash=208a754044`).
- Arc @208a754044: `/home/z/my-project/agent-ctx/tmp/d4-ref/arc/**` (byte-identical to raw.githubusercontent
  Anuken/Arc@208a754044 — cross-checked Font.java + TextField.java). NOTE: `/home/z/mindustry-ref/arc` from the brief
  does NOT exist in this sandbox; use the d4-ref path.
- Bundles: vanilla `bundle.properties` from the tarball + port `public/assets/bundles/bundle_zh_CN.properties` (identical keys).

Consumers: A1 fonts, A2 text-layout/TextField/StatValues, A3 launch-anim, A5 pause-menu, A6 database/drillTier,
A7 beamnode, A8 vent-fog, M1/M2 mobile, R1–R4 reviews.

---

## 1. Core launch / landing (round-7 item 1) → W14-A3

### 1a. VERDICT: "sector won" does NOT auto-launch the core in v159.7
- Campaign win = sector capture: `Logic.java L342-354` `checkGameState()` → `Call.sectorCapture()`.
  `Logic.java L394-423` `sectorCapture()`: `state.rules.waves=false`, marks `sector.info.wasCaptured`,
  fires `SectorCaptureEvent`, `Call.clearObjectives()`, saves. **No launch, no Fx.**
- UI on capture: `HudFragment.java L261-267`:
  ```java
  Events.on(SectorCaptureEvent.class, e -> {
      if(e.sector.isBeingPlayed()){
          ui.announce("@sector.capture.current", 5f);
      }else{
          showToast(Core.bundle.format("sector.capture", e.sector.name()));
      }
  });
  ```
  (`bundle.properties`: `sector.capture.current = [accent]Sector captured!`)
- `ui.announce` implementation: `UI.java L636-653` — a `Table(Styles.black3)`, `margin(8f).add(text).style(Styles.outlineLabel).labelAlign(Align.center)`,
  positioned at exact screen center, `Actions.fadeOut(duration, Interp.pow4In)` then remove. Auto-removes in menu / hud hidden.
- Campaign LOSS (all player cores dead): `Logic L331-334` → `GameOverEvent` → `Control L132-136` → `Call.gameOver(winner)` →
  `Logic L434-439`: `Time.run(60f*3f, () -> ui.restart.show(winner))` = `GameOverDialog` (see §3 notes).
- Non-campaign win (winWave reached / attack last team): `GameOverEvent` → same GameOverDialog (win variant, `state.won=true`).

### 1b. The actual LAUNCH paths (both player-initiated)
**Path 1 — Planet map launch** (`PlanetDialog.java L1368-1453` `playSelected()`):
```java
// L1415-1441 (inside loadouts.show(...) confirm callback)
CoreBuild core = player.team().core();
if(core == null || settings.getBool("skipcoreanimation")){
    control.playSector(from, sector);          // no cutscene
    Time.runTask(8f, this::hide);
}else{
    hide();                                     // planet dialog hides immediately
    Time.runTask(5f, () -> {
        Runnable doLaunch = () -> {
            renderer.showLaunch(core);
            //run with less delay, as the loading animation is delayed by several frames
            Time.runTask(core.launchDuration() - 8f, () -> control.playSector(from, sector));
        };
        if(!from.isBeingPlayed()){
            Time.runTask(9f, doLaunch);         // load origin sector first for correct anim
            control.playSector(from);
        }else{
            doLaunch.run();
        }
    });
}
```
Before that, L1386-1393 saves the current game; L1405 picks the launch core block (best core type only if
`sector.allowLaunchSchematics()`, else `from.planet.defaultCore`); `loadouts.show(block, from, sector, ...)` removes items.

**Path 2 — Erekir Accelerator** (`world/blocks/campaign/Accelerator.java`):
- `canLaunch()` L240: valid && !client && campaign && efficiency>0 && batteries >= powerBufferRequirement && progress>=1.
- `buildConfiguration` L258-290: opens `ui.planet.showPlanetLaunch(...)`; on confirm: `renderer.showLaunch(this)` (L273),
  then `Time.runTask(launchDuration() - 6f, () -> ... universe.updateLaunchResources ... control.playSector(sector))` (L275-285).
- `launchDuration()` L324-326 = `launchDuration + chargeDuration` (block field L50: `launchDuration = 120f`).
  `landMusic()` returns null.
- `beginLaunch(true)` L334-369: `Fx.coreLaunchConstruct.at(x,y,launchBlock.size)`, white `Image` fade-in overlay
  (`Actions.delay((launchDuration()-margin)/60f), Actions.fadeIn(margin/60f, Interp.pow2In), Actions.delay(6f/60f), Actions.remove())`, margin=30f,
  `chargeSound`/`constructSound`; after `chargeDuration`: second `Fx.coreLaunchConstruct`, `Fx.launchAccelerator.at(x,y)`,
  `Effect.shake(10f, 14f, this)`, `launchSound`, `launchLightning` lightning bolts. Accelerator implements
  `LaunchAnimator` itself (drawLaunch at L399+ uses `renderer.getLandTime()`, thruster sprite via
  `Mathf.sample(CoreBlock.thrusterSizes, (in + 35f) / launchDuration())`).

### 1c. LaunchAnimator plumbing (`world/blocks/LaunchAnimator.java`, interface)
`drawLaunch()`, `drawLaunchGlobalZ()` (default {}), `beginLaunch(boolean launching)`, `endLaunch()`, `updateLaunch()`,
`launchDuration()`, `landMusic()` (default Musics.land), `zoomLaunch()`.

`Renderer.java`:
- L54-71: `private @Nullable LaunchAnimator launchAnimator;` … `landTime` (starts at launchDuration, ends 0; >0 ⇒ cutscene),
  `private boolean launching` (true = launching, false = landing).
- L180-196 (`update()`):
  ```java
  if(launchAnimator == null) landTime = 0f;
  if(landTime > 0){
      if(!state.isPaused()) launchAnimator.updateLaunch();
      weatherAlpha = 0f;
      camerascale = launchAnimator.zoomLaunch();
      if(!state.isPaused()) landTime -= Time.delta;
  }else{
      weatherAlpha = Mathf.lerpDelta(weatherAlpha, 1f, 0.08f);
  }
  if(launchAnimator != null && landTime <= 0f){ launchAnimator.endLaunch(); launchAnimator = null; }
  ```
- L257-263: `isCutscene()` = landTime > 0; `landScale()` = landTime>0 ? camerascale : 1f.
- L538-572:
  ```java
  public boolean isLaunching(){ return launching; }
  public float getLandTimeIn(){
      if(launchAnimator == null) return 0f;
      float fin = landTime / launchAnimator.launchDuration();
      if(!launching) fin = 1f - fin;
      return fin;
  }
  public void showLanding(LaunchAnimator landCore){
      this.launchAnimator = landCore; launching = false; landTime = landCore.launchDuration();
      landCore.beginLaunch(false); camerascale = landCore.zoomLaunch();
  }
  public void showLaunch(LaunchAnimator landCore){
      control.input.config.hideConfig(); control.input.planConfig.hide(); control.input.inv.hide();
      this.launchAnimator = landCore; launching = true; landTime = landCore.launchDuration();
      landCore.beginLaunch(true);
  }
  ```
  NOTE on `getLandTimeIn()` (used as `fin` everywhere in the draw code): LANDING goes **0→1** (0 at start,
  1 = touchdown); LAUNCH goes **1→0** (starts at 1, 0 when the sector switches). `fout = 1 - fin` accordingly.
- Draw (inside `Renderer.draw()`): L405-414 — after fog:
  ```java
  if(state.rules.fog) Draw.draw(Layer.fogOfWar, fog::drawFog);
  Draw.draw(Layer.space, () -> {
      if(launchAnimator == null || landTime <= 0f) return;
      launchAnimator.drawLaunch();
  });
  if(launchAnimator != null){ Draw.z(Layer.space); launchAnimator.drawLaunchGlobalZ(); Draw.reset(); }
  ```
  The launch/landing cutscene is the ONLY thing above fog (Layer.space=160 > fogOfWar=155).

### 1d. LANDING on sector ENTER (`Control.java L198-222`, fired by `Trigger.newGame`):
```java
Events.run(Trigger.newGame, () -> {
    var core = player.bestCore();
    if(core == null) return;
    camera.position.set(core);
    player.set(core);
    float coreDelay = 0f;
    if(!settings.getBool("skipcoreanimation") && !state.rules.pvp){
        coreDelay = core.launchDuration();
        //delay player respawn so animation can play.
        player.deathTimer = Player.deathDelay - core.launchDuration();   // deathDelay = 60f (PlayerComp.java L36)
        if(settings.getInt("musicvol") > 0){
            Music music = core.landMusic();
            if(music != null){ music.stop(); music.play(); music.setVolume(settings.getInt("musicvol") / 100f); }
        }
        renderer.showLanding(core);
    }
    ...
```
`Trigger.newGame` is fired from `Control.playNewSector` (L571-589): `logic.play(); saves.saveSector(sector);
Events.fire(new SectorLaunchEvent(sector)); Events.fire(Trigger.newGame); reloader.end(); state.set(State.playing);`
**and also from `Control.playMap` L414 (custom maps / playtests!)** — so ANY new game with a player core
(campaign OR custom, unless `skipcoreanimation` or pvp rules) plays the landing cutscene; the announce inside
it is campaign-only (`state.isCampaign() && Vars.showSectorLandInfo`).

**Landing "block buildup" wave** (both planets — `Planet.java L133` `prebuildBase = true` default, NOT overridden
by Erekir/Serpulo): `Control.java L230-283` — every non-core, non-privileged building of the default team is
picked up and re-placed at `Time.run(delay)` where `delay = build.dst(ccore)/2f + coreDelay` (unitsPerTick=2f);
each gets `placeLandBuild(build)` (search: `Fx.coreBuildBlock` + `block.placeEffect` in the net-active branch, L270-271);
after maxDelay+1 `configurePlaced()` reapplies configs of blocks with `block.delayLandingConfig`.
On load of an EXISTING sector save, `state.rules.cloudColor = sector.planet.landCloudColor` (L461).

### 1e. CoreBlock numbers + landing rendering
`CoreBlock.java`:
- L39-44: `cloudScaling=1700f, cfinScl=-2f, cfinOffset=0.3f, calphaFinOffset=0.25f, cloudAlpha=0.81f`;
  `cloudAlphas = {0, 0.5f, 1f, 0.1f, 0, 0f}`;
  `thrusterSizes = {0f,0f,0f,0f,0.3f,1f,1f,1f,1f,1f,1f,1f,1f,0f}`.
- L57-67: `landDuration = 160f` (≈2.67s at 60fps), `landMusic = Musics.land`,
  `launchSound=Sounds.coreLaunch`, `landSound=Sounds.coreLand` (volumes 1f), `launchEffect = Fx.launch`,
  `landZoomInterp = Interp.pow3`, `landZoomFrom = 0.02f, landZoomTo = 4f`.
- `launchDuration()` L306-308 → `landDuration` (160f). NO core overrides landDuration/landMusic —
  per-core differences are only `thrusterLength` (Blocks.java: shard default 14/4; foundation/citadel 34/4;
  nucleus 40/4; bastion 34/4; acropolis 48/4) and size (3/4/5 — Erekir cores are 4/5/6).
- `zoomLaunch()` L600-603:
  ```java
  Core.camera.position.set(this);
  return landZoomInterp.apply(Scl.scl(landZoomFrom), Scl.scl(landZoomTo), renderer.getLandTimeIn());
  ```
  → camera snaps to the core; LANDING: zoom pow3 0.02×→4× as `getLandTimeIn()` goes 0→1 (touchdown).
  LAUNCH: `getLandTimeIn()` goes 1→0 so zoom pow3 4×→0.02× (view pulls back 200× while the core rises).
- `updateLaunch()` L606-620: `tsize = Mathf.sample(thrusterSizes, (in + 35f)/launchDuration())`;
  `landParticleTimer += tsize * Time.delta`; each whole tick emits, on 40% of linked tiles,
  `Fx.coreLandDust.at(t.worldx(), t.worldy(), angleTo(...)+range(30), Tmp.c1.set(t.floor().mapColor).mul(1.5f + range(0.15f)))`.
- `beginLaunch(false)` [LANDING] L341-367: `landSound.at(Core.camera.position, 1f, landSoundVolume)`;
  full-screen white `Image` with `color.a=1f`, `Actions.fadeOut(35f/60f)` (flash); then
  `Time.run(launchDuration(), () -> { launchEffect.at(this); Effect.shake(5f, 5f, this); thrusterTime = 1f; ... })`:
  on touchdown → **Fx.launch ring + shake + thruster retract animation (`thrusterTime=1f` decays at `Time.delta/90f`, L595)**
  and, if campaign && `Vars.showSectorLandInfo` (default true) && (preset==null || preset.showSectorLandInfo):
  ```java
  ui.announce("[accent]" + state.rules.sector.name() + "\n" +
      (state.rules.sector.info.resources.any() ? "[lightgray]" + Core.bundle.get("sectors.resources") + "[white] " +
          state.rules.sector.info.resources.toString(" ", UnlockableContent::emoji) : ""), 5);
  ```
  (EN `sectors.resources = Resources:`) — THIS is the announce on landing.
- `beginLaunch(true)` [LAUNCH] L316-340: `Fx.coreLaunchConstruct.at(x, y, size)`, `launchSound` at camera,
  white Image fading IN starting at `(launchDuration-30f)/60f` over 0.5s (screen goes white right before sector switch).
- `drawLaunch()` L375-425 (drawn at Layer.space): lightTrail particles
  (`Angles.randLenVectors(1, pfin, 100, 800f*scl*pfin, ...)` stroked lines), `drawLanding(x,y)`,
  `Draw.mixcol(Color.white, pow5In(fout))` (+ `Pal.accent` tint `f = clamp(1 - fout*12)` when launching),
  then clouds if `state.rules.cloudColor.a > 0.0001f`: scrolling `sprites/clouds.png` region sized to the camera,
  `alpha = Mathf.sample(cloudAlphas, fin + calphaFinOffset) * cloudAlpha`, `mixcol(cloudColor, cloudColor.a)`,
  scroll offset `10f*cloudSeed`.
- `drawLanding(x,y)` L427-485: `scl = Scl.scl(4f)/renderer.getDisplayScale()` where
  `getDisplayScale()` = current `camerascale` (Renderer L517-519) — i.e. **scl compensates the cutscene zoom**,
  so the on-screen core size ≈ `24 * 3.6 * pow2Out(fout) * Scl.scl(4)` px REGARDLESS of zoom:
  `s = region.width*region.scl()*scl*3.6f*pow2Out(fout)` — LANDING (fout 1→0) the fake core is screen-filling
  (≈345px for a size-3 core) at start and shrinks to 0 at touchdown (the 0→real-core pop is masked by the
  Fx.launch ring + shake fired at that instant); LAUNCH (fout 0→1) it grows 0→screen-filling while the camera
  pulls back to 0.02× (world shrinks to specks around it) before the white fade.
  `rotation = pow2In(fout)*135f` (landing: 135°→0 spins down as it lands; launch: 0→135°); `circle-shadow` under it (Pal.lightTrail);
  4 engine flames at `i*90+rotation` (team color 6f*strength then white 3.5f*strength,
  `strength = (1+(size-3)/2.5f)*scl*thrusterSize*(0.95+absin(2f,0.1f))`);
  `drawLandingThrusters` (2 passes, thrusterLength offset `(size*tilesize/2+1)*scl + strength*2 + offset`);
  `Drawf.spinSprite(region, x, y, rotation)` + team overlay, thrusters re-drawn at `alpha=pow4In(thrusterFrame)`.
  While LAUNCHING (L442-446): thrusters stay fully out (`pow2Out(clamp(fout*13f))` frame, `pow2Out(clamp(fout*9f))` size).

### 1f. Fx excerpts (Fx.java)
```java
launch = new Effect(28, e -> { color(Pal.command); stroke(e.fout() * 2f); Lines.circle(e.x, e.y, 4f + e.finpow() * 120f); }),            // L2741
launchAccelerator = new Effect(22, e -> { color(Pal.accent); stroke(e.fout() * 2f); Lines.circle(e.x, e.y, 4f + e.finpow() * 160f); }),  // L2735
coreLaunchConstruct = new Effect(35, e -> {   // L269-277
    color(Pal.accent); stroke(4f - e.fin() * 3f);
    Lines.square(e.x, e.y, tilesize / 2f * e.rotation * 1.2f + e.fin() * 5f);
    randLenVectors(e.id, 5 + (int)(e.rotation * 5), e.rotation * 3f + (tilesize * e.rotation) * e.finpow() * 1.5f, (x, y) -> {
        Lines.lineAngle(e.x + x, e.y + y, Mathf.angle(x, y), 1f + e.fout() * (4f + e.rotation));
    });
}),
coreLandDust = new Effect(100f, e -> {   // L2838-2843, layer = Layer.groundUnit + 1  (= 61)
    color(e.color, e.fout(0.1f)); rand.setSeed(e.id);
    Tmp.v1.trns(e.rotation, e.finpow() * 90f * rand.random(0.2f, 1f));
    Fill.circle(e.x + Tmp.v1.x, e.y + Tmp.v1.y, 8f * rand.random(0.6f, 1f) * e.fout(0.2f));
}).layer(Layer.groundUnit + 1f),
coreBuildBlock = new Effect(80f, e -> { if(!(e.data instanceof Block block)) return;   // L215-221, layer = Layer.turret - 5 (=45)
    mixcol(Pal.accent, 1f); alpha(e.fout()); rect(block.fullIcon, e.x, e.y); }).layer(Layer.turret - 5f),
```
Sounds: `public/assets/sounds/block/coreLaunch.ogg`, `coreLand.ogg`, `public/assets/music/land.ogg` (+`launch.ogg` for menus).

### 1g. Port spec for A3 (summary)
1. Win/capture: announce "Sector captured!" (5s) — no launch.
2. Player launches via planet map (or Erekir accelerator): play launch cutscene in CURRENT sector
   (core rises, thrusters, camera zoom 4×→0.02×… reversed pow3, clouds, white fade at end), then
   after `launchDuration-8f` (planet) / `-6f` (accelerator) switch sector.
3. On sector enter (new game / after launch): landing cutscene — camera on core, zoom 0.02→4 pow3,
   core sprite scales pow2Out + rotates pow2In*135°, thruster flames + dust `Fx.coreLandDust` per linked tile,
   white flash fade-out (35/60 s) at start, at touchdown `Fx.launch` ring + shake(5,5) + thruster retract
   (`thrusterTime` 1→0 over 90 ticks, drawn in `CoreBuild.draw()` L287-303) + sector-name announce with resources.
   Optional: prebuildBase shockwave buildup of AI-base blocks (both planets in vanilla).

---

## 2. CJK line-breaking (round-7 item 6) → W14-A2 — VERDICT

**Vanilla Arc @208a754044 has NO CJK-specific breaking. `breakChars` is NEVER set anywhere
(arc or mindustry — `rg breakChars` finds only the declaration `Font.java L540` and its two readers).**

`arc/graphics/g2d/Font.java` L539-540 (FontData):
```java
/** Additional characters besides whitespace where text is wrapped. Eg, a hypen (-). */
public char[] breakChars;                       // null default
```
L919-936:
```java
public boolean isBreakChar(char c){
    if(breakChars == null) return false;        // ALWAYS false in vanilla
    for(char br : breakChars) if(c == br) return true;
    return false;
}
public int getWrapIndex(Seq<Glyph> glyphs, int start){
    int i = start - 1;
    if(isWhitespace((char)glyphs.get(i).id)) return i;
    for(; i > 0; i--) if(!isWhitespace((char)glyphs.get(i).id)) break;
    for(; i > 0; i--){
        char ch = (char)glyphs.get(i).id;
        if(isWhitespace(ch) || isBreakChar(ch)) return i + 1;
    }
    return 0;
}
public boolean isWhitespace(char c){ switch(c){ case '\n': case '\r': case '\t': case ' ': return true; default: return false; } }
```
`FreeTypeFontGenerator.FreeTypeFontData` extends FontData and does NOT touch breakChars.

**Wrap algorithm** (`GlyphLayout.setText`, L73-303):
- L78-81: `if(truncate != null) wrap = true; else if(targetWidth <= fontData.spaceXadvance * 3) wrap = false;`
- Runs are split ONLY by `\n` and (if markupEnabled) `[...]` color tags. A same-color CJK+Latin run is ONE run.
- Fit loop L174-196: at loop var `i`, `x` = pen x after glyphs[0..i-2] advanced; the tested overflow glyph is
  `glyphs.get(i-1)`; when `x + glyphWidth > targetWidth`:
  ```java
  int wrapIndex = fontData.getWrapIndex(run.glyphs, i);
  if((run.x == 0 && wrapIndex == 0) // Require at least one glyph per line.
  || wrapIndex >= run.glyphs.size){ // Wrap at least the glyph that didn't fit.
      wrapIndex = i - 1;
  }
  ```
- `getWrapIndex` semantics (start = i, so inner i = index of the overflowing glyph):
  1. if the OVERFLOW glyph itself is whitespace → break before it (return its index);
  2. skip back over trailing whitespace; then scan back to the first whitespace (or breakChar — never) →
     return that index + 1 (break AFTER it);
  3. none found → return 0.
- If `wrapIndex == 0` returned AND `run.x != 0` (run is mid-line): the **entire run moves to the next line**
  (L198-224 branch: leading whitespace trimmed from the moved run, trailing whitespace stripped from the
  previous run on this line). The moved run then starts the new line at `x=0`.
- If `wrapIndex == 0` AND `run.x == 0` (run already starts the line): **emergency per-glyph fallback**
  `wrapIndex = i - 1` → glyphs[0..i-2] stay, the overflowing glyph `glyphs[i-1]` starts the next line.

**Plain-English verdict for CJK (zh_CN) text:**
1. Vanilla break opportunities are ONLY after ' ', '\t', '\r', '\n' (CJK chars are neither whitespace nor break chars).
2. Pure-CJK unspaced text (one run, starts line at x=0) → **breaks per glyph at the first overflow**
   (greedy, minimum 1 glyph per line) — this is an EMERGENCY fallback, and it is what makes vanilla appear to
   "break anywhere" in CJK. The break point is exactly: the first glyph whose visible width crosses targetWidth.
3. A CJK run preceded on the same line by another run (e.g. `[accent]标签[]中文` or latin word with no trailing space)
   that overflows → the whole run is demoted to the next line FIRST, then per-glyph fallback applies there.
4. `wrap` is silently disabled when `targetWidth <= spaceXadvance*3`.
5. After wrapping, leading whitespace on the new line is stripped; trailing whitespace on the old line is stripped
   (and the previous line's `adjustLastGlyph` uses glyph width not xadvance).
- Alignment (L279-299): non-left halign shifts each line's runs by `targetWidth - lineWidth` (center: /2), per line.

**Port rule: replicate EXACTLY this — per-glyph emergency fallback at line start, whole-run demotion mid-line,
whitespace-only normal breaks, NO CJK char-class tables, NO Kinsoku (禁则) rules — vanilla has none of that.**

---

## 3. PausedDialog.java (round-7 item 5) → W14-A5

`ui/dialogs/PausedDialog.java` (v159.7, complete file read). Base: `BaseDialog("@menu")` (title "Menu"/菜单),
`shouldPause = true`, `clearChildren(); add(titleTable).growX().row(); stack(cont, rulesButton)`; `addCloseListener()`.
An overlay button (bottom-left of dialog, `Icon.book`, 70f, tooltip "@customize") is visible only when
`state.rules.allowEditRules && (net.server() || !net.active())` — opens CustomRulesDialog.
`update()` hides itself when state.isMenu(). On show: `rebuild()` + `state.getPlanet().saveStats()` if campaign.

**DESKTOP branch (`!mobile`, L60-113)** — cell defaults `width(220f).height(55).pad(5f)`:
| order | button | bundle | icon | conditions |
|---|---|---|---|---|
| 0a | (steam only, top) checkbox | `steam.friendsonly` | – | `steam && net.server()`; width 440, colspan 2 |
| 0b | Objective | `@objective` | Icon.info | `state.rules.sector.preset != null && preset.description != null`; `padTop(-60f)` |
| 0c | Abandon | `@abandon` | Icon.cancel | visible `sector != null`; disabled `net.client() \|\| state.gameOver`; colspan 1 if objective else 2, width dw or 2*dw+10; `padTop(-60f)` |
| 1 | Back | `@back` | Icon.left | always (name "back") |
| 2 | Settings | `@settings` | Icon.settings | always (name "settings") |
| 3 | Save | `@savegame` | Icon.save | `!campaign && !editor` |
| 4 | Load | `@loadgame` | Icon.upload | `!campaign && !editor`; disabled `net.active()` |
| 5 | Host | `@hostserver` (`@hostserver.mobile` in editor) | Icon.host | colspan 2 (editor: 1); disabled `!((steam && net.server()) \|\| !net.active())`; text swaps to `@invitefriends` when steam server |
| 6 | World processors (editor) | `@editor.worldprocessors` | Icon.logic | editor only; same row as Host in editor |
| 7 | Quit | `@quit` / `@save.quit` | Icon.exit | colspan 2, width dw+10; update(): text = "@save.quit" if current save autosaves |

Quit: `showQuitConfirm()` L157-168 → if `Vars.confirmExit` `ui.showConfirm("@confirm","@quit.confirm",quit)` else direct.
`runExitSave()` L185-212: editor → resumeEditing; playtest → resumeAfterPlaytest; else loadAnd("@saving") + save + logic.reset().

**MOBILE branch (L114-154)** — `cont.defaults().size(130f).pad(5)`, uses `cont.buttonRow(...)`:
| order | button | bundle | icon | conditions |
|---|---|---|---|---|
| 1 | Back | `@back` | Icon.**play** | always |
| 2 | Settings | `@settings` | Icon.settings | always |
| 3 | Save | `@save` | Icon.save | `!campaign && !editor` |
| 4 | Load/Database | `@load` → `@database` when net | Icon.download → Icon.book | `!campaign && !editor`; net.active() shows database |
| 5 | Research | `@research` | Icon.tree | campaign only |
| 6 | Planet map | `@planetmap` | Icon.map | campaign only; hide() + ui.planet.show() |
| 7 | Host | `@hostserver.mobile` | Icon.host | disabled `net.active()` |
| 8 | Quit | `@quit`/`@save.quit` | Icon.exit | `getLabelCell().growX().wrap()` |

**There is NO Statistics/Info/Restart/Import button in vanilla PausedDialog (either branch).
Desktop has NO Research/Planet-map buttons (they are mobile-campaign only; W13 added them to the port's pause menu —
that is a deliberate port addition beyond vanilla; A5 should keep desktop 1:1 with the table above).
`ui.restart` = GameOverDialog, shown on game over, not part of pause menu.**

---

## 4. DatabaseDialog.java (round-7 item 7) → W14-A6 (+ R3)

`ui/dialogs/DatabaseDialog.java` (complete file read):
- BaseDialog("@database"), `shouldPause = true`, `addCloseButton()`.
- On show: `checkTabList(); sortContents();` and if in campaign/game and the current planet is a tab → select it.
- **Tabs are PLANETS, not content types**: `tab = Planets.sun` ("all content"); `allTabs` = sorted union of every
  content's `databaseTabs` (ObjectSet<UnlockableContent>, default empty → derived from `shownPlanets` → Serpulo fallback),
  `allTabs.insert(0, Planets.sun)`. Tab row: `t.button(...)` 50f, `Styles.clearNoneTogglei`, checked == selected tab,
  10 per row; icon: sun → `Icon.eyeSmall`; planet → `Icon.icons.get(p.icon, Icon.commandRally)` tinted `p.iconColor`;
  other content tabs → `content.uiIcon`. Tooltip `@all` for sun, else localizedName.
- Search row (top): `s.image(Icon.zoom).padRight(8); search = s.field(null, text -> rebuild()).growX().get();
  search.setMessageText("@players.search")` ("search"/搜索). `cont.pane(all).scrollX(false)`;
  `all.margin(20).marginTop(0f).marginRight(30f)`.
- `sortContents()`: groups ALL UnlockableContent by `databaseCategory` (fallback `contentType.name()`) →
  `databaseTag` (fallback "default"). Section order = content-map order = ContentType enum order
  (item, block, bullet, liquid, status, unit, weather, sector, planet, team, …; bullets/weather mostly hidden).
- Filter (L134-137): `!u.isHidden() && !u.hideDatabase && (tab == Planets.sun || u.allDatabaseTabs || u.databaseTabs.contains(tab))
  && (text.isEmpty() || u.localizedName.toLowerCase(ROOT).contains(text))`.
  In-game sort within tag: not-banned first, then id (L144-146).
- Section header: `all.add("@database-category." + cat).growX().left().color(Pal.accent)` + row +
  `all.image().pad(5).padLeft(0).padRight(0).height(3).color(Pal.accent).growX()`.
- Tag sub-header (only when tagName != "default"): `sub.add("@database-tag." + tag).left().color(Pal.gray)` +
  gray 3px growX divider, padded (4,8,4,8).
- **Cards**: grid `cols = clamp((graphics.getWidth() - Scl.scl(30)) / Scl.scl(32+12), 1, 22)`;
  card = `Image` **size `8*4 = 32f`, pad 3**. Unlocked → `new Image(new TextureRegionDrawable(u.uiIcon), mobile ? Color.white : Color.lightGray)`
  scaling fit; locked → `new Image(Icon.lock, Pal.gray)`. Banned (in-game) → stacked with scarlet `Icon.cancel`;
  patched (in-game, `state.data.isPatched`) → stack with 12f `Icon.fileSmall` white a=0.5 bottom-right.
  Desktop hover: color lerps lightGray↔white at `0.4f*Time.delta` + HandCursorListener. Click: shift+click copies the
  icon unicode char (`Fonts.getUnicode(u.name)`, `ui.showInfoFade("@copied")`), else `ui.content.show(u)` (detail dialog).
  Tooltip: localizedName (+ `\n[gray]name` if console). Trailing transparent filler Images pad out the last row.
- `unlocked(u)` = `(!state.isCampaign() && !state.isMenu()) || content.unlocked()` — custom games show everything unlocked.
- No results → `@none.found`.
- Bundle keys: `database-category.{item,liquid,unit,block,status,sector,team}` (EN: Items/Fluids/Units/Blocks/Status
  Effects/Sectors/Factions; zh: 物品/流体/单位/建筑/状态效果/区块/派系) and
  `database-tag.{turret,production,distribution,liquid,power,defense,crafting,units,effect,logic,unit-air,unit-naval,unit-ground}`.
  Block tag defaults to `category.name()` (Block.java L1334-1335); unit tag = unit-air/unit-naval/unit-ground
  (UnitType.java L537-543). **Planets are `isHidden()==true` (Planet.java L518-522) → never cards, only tabs.**

**Detail pane = ContentInfoDialog** (`ui/content.java`): `super("@info.title")`, addCloseButton, `blockInfo` key closes.
`show(content)`: icon `iconXLarge` + `[accent]localizedName`; patched note `@database.patched`;
`@category.purpose` + `UI.formatIcons(displayDescription())` (wrap, width 500, padLeft 10 if stats exist);
if `!stats.useCategories` also `@category.general`; then per StatCat (accent, fillX): per stat row
`stats.statInfo(inset.add("[lightgray]" + stat.localized() + ":[] ").left().top(), stat)` then EACH StatValue
`value.display(inset)` followed by `inset.add().size(10f)` spacer (multiple values separated by 10f cells),
row `fillX().padLeft(10)`. Details: `[gray]` + details or `Iconc.lock + " " + @unlock.incampaign` when locked in
campaign and `hideDetails`. `content.displayExtra(table)` last. Everything inside a `ScrollPane`, `table.marginRight(30f)`.

---

## 5. TextField.java message rendering (round-7 item 8) → W14-A2

`arc/scene/ui/TextField.java`:
- L233 (layout): `textHeight = style.font.getCapHeight() - style.font.getDescent() * 2;`
- `getTextY` L379-390:
  ```java
  protected float getTextY(Font font, Drawable background){
      float height = getHeight();
      float textY = textHeight / 2 + font.getDescent();
      if(background != null){
          float bottom = background.getBottomHeight();
          textY = textY + (height - background.getTopHeight() - bottom) / 2 + bottom;
      }else{
          textY = textY + height / 2;
      }
      if(font.usesIntegerPositions()) textY = (int)textY;
      return textY;
  }
  ```
- `draw()` L336-366 (excerpt):
  ```java
  float textY = getTextY(font, background);
  calculateOffsets();
  ...
  float yOffset = font.isFlipped() ? -textHeight : 0;
  if(displayText.length() == 0){
      if(!focused && messageText != null){
          Font messageFont = style.messageFont != null ? style.messageFont : font;
          messageFont.getColor().write(Tmp.c1);
          if(style.messageFontColor != null){
              messageFont.setColor(style.messageFontColor.r, ..., style.messageFontColor.a * color.a * parentAlpha);
          }else{
              messageFont.setColor(0.7f, 0.7f, 0.7f, color.a * parentAlpha);
          }
          boolean had = messageFont.getData().markupEnabled;
          messageFont.getData().markupEnabled = false;
          messageFont.draw(messageText, x + bgLeftWidth, y + textY + yOffset, 0, messageText.length(),
              width - bgLeftWidth - bgRightWidth, textHAlign, false, "...");
          messageFont.getData().markupEnabled = had;
          messageFont.setColor(Tmp.c1);
      }
  }else{
      font.setColor(fontColor...);
      drawText(font, x + bgLeftWidth, y + textY + yOffset);
  }
  ```
- **Spec**: the hint/message is drawn at EXACTLY the same y (`y + textY`, textY from getTextY — vertically centered
  between the background's top/bottom insets, using capHeight/descent math, NOT lineHeight), same x start
  (`x + bgLeftWidth`), same alignment (`textHAlign` — the field's, not forced left), same target width, truncated with
  "…" if wider; markup disabled while drawing; only when `!focused && messageText != null && text.isEmpty()`.
  Mindustry style (`Styles.java L398-409` defaultField): `font = messageFont = Fonts.def`,
  `messageFontColor = Color.gray`, background = `underline` drawable, fontColor white, selection `Tex.selection`,
  cursor `Tex.cursor`. So the zh "搜索" hint is gray, same baseline as typed text. Drift-up in the port = port bug.

---

## 6. BeamNode.drawPlace vs PowerNode.drawPlace (round-7 item 9) → W14-A7

`world/blocks/power/BeamNode.java` L72-105 — drawPlace (VERBATIM):
```java
@Override
public void drawPlace(int x, int y, int rotation, boolean valid){
    for(int i = 0; i < 4; i++){
        int maxLen = range + size/2;
        Building dest = null;
        var dir = Geometry.d4[i];
        int dx = dir.x, dy = dir.y;
        int offset = size/2;
        for(int j = 1 + offset; j <= range + offset; j++){
            var other = world.build(x + j * dir.x, y + j * dir.y);
            if(other != null && other.isInsulated()) break;                          // insulated wall blocks beam
            if(other != null && other.block.hasPower && other.team == Vars.player.team()
               && !(other.block instanceof PowerNode)){                              // never link PowerNodes
                maxLen = j; dest = other; break;
            }
        }
        Drawf.dashLine(Pal.placing,
            x * tilesize + dx * (tilesize * size / 2f + 2),
            y * tilesize + dy * (tilesize * size / 2f + 2),
            x * tilesize + dx * (maxLen) * tilesize,
            y * tilesize + dy * (maxLen) * tilesize);
        if(dest != null){
            Drawf.square(dest.x, dest.y, dest.block.size * tilesize/2f + 2.5f, 0f);
        }
    }
}
```
Expected visuals: for EACH of the 4 cardinal directions a **dashed line** (`Drawf.dashLine`, Pal.placing =
"84f4f4"-ish accent; double stroke: 3px `Pal.gray` underlay at color alpha + 1px color; segments =
`max(|dx|,|dy|)/tilesize*2`) from the block edge (+2px) to `maxLen` tiles out (maxLen = range+size/2 when nothing
found, else the found building's distance). If a connectable building was found: an **axis-aligned accent square
outline** (`Drawf.square(..., rotation=0f)`: 3px gray square at radius+1 then 1px accent square at radius+1) of
`dest.block.size*tilesize/2 + 2.5f`. NO circle range indicator, NO potential-links, NO ghost beam sprites, NO laser.
Note beam node default `range = 5` (L29), clip radius `(range+1)*tilesize` (L68).
Also `changePlacementPath` L108-112 uses `Placement.calculateNodes(..., max(|dx|,|dy|) <= range+size-1)` (line placement chains nodes).

`PowerNode.drawPlace` L159-176 for contrast:
```java
public void drawPlace(int x, int y, int rotation, boolean valid){
    Tile tile = world.tile(x, y);
    if(tile == null || !autolink) return;
    Lines.stroke(1f);
    Draw.color(Pal.placing);
    Drawf.circles(x * tilesize + offset, y * tilesize + offset, laserRange * tilesize);   // double dash-circle range
    getPotentialLinks(tile, player.team(), other -> {
        Draw.color(laserColor1, Renderer.laserOpacity * 0.5f);
        drawLaser(x * tilesize + offset, y * tilesize + offset, other.x, other.y, size, other.block.size);
        Drawf.square(other.x, other.y, other.block.size * tilesize / 2f + 2f, Pal.place);
    });
    Draw.reset();
}
```
(PowerNode: full **circle** range + real translucent **laser beams** to every potential link + Pal.place squares at 45°… 
no — `Drawf.square(x,y,radius,color)` → rotation 45 (diamond). PowerNode squares are DIAMONDS; BeamNode square is axis-aligned.)

Draw order (DesktopInput.drawBottom L203-223): `drawArrow → drawPlan (ghost sprite, build-plan shader)
→ block.drawPlace(...) → drawPlanConfig → drawOverlapCheck`. `drawPlace` is drawn AFTER the ghost, both in the
same Draw.z context (plans layer); nothing in vanilla draws the beam-node preview UNDER the cursor ghost — if the
port hides it under the cursor sprite, the port's z-order is wrong, not vanilla's.

---

## 7. Fog vs effects layer order (round-7 item 11) → W14-A8 — VERDICT: FOG COVERS EFFECTS

`mindustry/graphics/Layer.java` (all values): min -11, background -10, floor 0, scorch 10, debris 20,
blockUnder 29.5, block 30, blockCracks 30.1, blockAfterCracks 30.2, blockAdditive 31, blockProp 32, blockOver 35,
blockBuilding 40, turret 50, turretHeat 50.1, groundUnit 60, power 70, legUnit 75, **darkness 80**, plans 85,
flyingUnitLow 90, bullet 100, **effect 110**, flyingUnit 115, overlayUI 120, buildBeam 122, shields 125,
weather 130, light 140, playerName 150, **fogOfWar 155**, **space 160**, end 200, endPixeled 210, max 220.

`Renderer.draw()` order (L326-419): `Draw.sort(true)` (everything sorted by z) →
background(-10) → floor(0) → shadows(block-1) → walls cache → blockBuilding(40) → env renderers →
light(140) → darkness(80) → bloom capture(bullet-0.02)→render(effect+0.02) → drawCommanded → plans(85) →
shield/buildBeam buffers → objective markers → overlayUI(120) → **fogOfWar(155)** → space(160, launch anim) →
drawBlocks (blocks at their z) → `Groups.draw.draw(Drawc::draw)` (units/effects at their z) → flush.

- **Effect default layer = 110** (`entities/Effect.java L43 public float layer = Layer.effect;`) < 155 → fog covers ALL
  normal effects (explosions, muzzle flashes, vent particles if they were at default layer).
- **Vent steam specifically**: `Fx.ventSteam` = `.layer(Layer.darkness - 1)` = **79** (Fx.java L1461-1472) — even lower;
  emitted by `SteamVent.renderUpdate` (`world/blocks/environment/SteamVent.java` L76-81: every `effectSpacing=15f`
  ticks at the vent center tile if the (-1,-1) neighbor is air) → **fog covers vent steam, verdict certain**
  (79 < 110 < 155). Weather (130), player names (150) also under fog. Only Layer.space (160, launch/landing cutscene)
  is above fog.
- Fog rendering (`graphics/FogRenderer.java drawFog`, L44-122): dynamic fog FBO (black + white polys per
  fog-radius building/unit) drawn with `Shaders.fog`, `Draw.color(state.rules.dynamicColor, max(0.5, dynamicColor.a))`;
  static fog FBO drawn after with `staticColor` alpha 1 + half-tile offset. `fog.frag`:
  `gl_FragColor = vec4(1,1,1, (1.0 - floor(color.r / 0.3) * 0.3) * step(color.r, 0.99)) * v_color;`
  → alpha quantized in 0.3 steps; visible (white) texels → alpha 0. Erekir campaign: `staticFog = true`
  (Planets.java ruleSetter L78-79) → undiscovered area = fully opaque staticColor (default black) — nothing below shows.
- Port fix: draw the fog pass at z=155 AFTER effects (z≤150) and BEFORE Layer.space (160).

---

## 8. Drill stats drillTier (round-7 item 12) → W14-A6

`world/blocks/production/Drill.java` L174-191:
```java
stats.add(Stat.drillTier, StatValues.drillables(drillTime, hardnessDrillMultiplier, size * size, drillMultipliers,
    b -> b instanceof Floor f && !f.wallOre && f.itemDrop != null &&
    f.itemDrop.hardness <= tier && (blockedItems == null || !blockedItems.contains(f.itemDrop)) &&
    (indexer.isBlockPresent(f) || state.isMenu())));
stats.add(Stat.drillSpeed, 60f / drillTime * size * size, StatUnit.itemsSecond);
if(liquidBoostIntensity != 1 && ... booster ...) stats.add(Stat.booster, StatValues.speedBoosters("{0}" + StatUnit.timesSpeed.localized(), ...));
```
`StatValues.drillables` L413-437 — for each passing block (the ORE FLOOR, e.g. `Blocks.oreCopper`):
```java
c.table(Styles.grayPanel, b -> {
    b.image(block.uiIcon).size(40).pad(10f).left().scaling(Scaling.fit);      // the ore floor sprite (ore-copper1 etc.)
    b.table(info -> {
        info.left();
        info.add(block.localizedName).left().row();                          // ← FLOOR localizedName (see below!)
        info.add(block.itemDrop.emoji()).with(l -> withTooltip(l, block.itemDrop)).left();  // item emoji glyph
    }).grow();
    if(multipliers != null){
        b.add(Strings.autoFixed(60f / (Math.max(drillTime + drillMultiplier * block.itemDrop.hardness, drillTime)
            / multipliers.get(block.itemDrop, 1f)) * size, 2) + StatUnit.perSecond.localized())
        .right().pad(10f).padRight(15f).color(Color.lightGray);
    }
}).growX().pad(5);
if(++i % 2 == 0) c.row();        // 2 cards per row
```
**THE TRAP — OreBlock names** (`world/blocks/environment/OreBlock.java` L17-28, L37-41):
```java
public OreBlock(String name, Item ore){
    super(name);
    this.localizedName = ore.localizedName;      // ← floor localizedName = ITEM localizedName
    this.itemDrop = ore; ...
}
public void setup(Item ore){
    this.localizedName = ore.localizedName + (wallOre ? " " + Core.bundle.get("wallore") : "");
    ...
}
```
init() (L76-84) calls `setup(ore)` — so:
- normal ore floors (`oreCopper` …): localizedName = **the ITEM's localized name** — EN "Copper", zh_CN "铜"
  (NOT "Copper Ore", NOT "ore-copper" — there is no `block.ore-*` key in any vanilla bundle).
- wall-ore floors (`wallOreThorium` etc.): item name + " " + `wallore` (EN "(Wall)", zh "（墙）").
- `UnlockableContent.init` L90 fallback (`bundle.get("block.<name>.name", name)`) is irrelevant for OreBlocks —
  the constructor/init assignment above wins (and runs before/independently of bundle lookup for these).

**Expected mechanical-drill card (zh_CN)**: [ore floor sprite] 铜 newItemEmoji [lightgray 7.50/秒 right-aligned].
BeamDrill (plasma bore, `BeamDrill.java` L122-125) uses the same StatValue but its filter selects `wallOre` floors +
`StaticWall`s with itemDrop → cards named "钍 （墙）" etc. Port fix: the drillTier cards must show the ITEM name
(OreBlock rule above), item emoji second line, floor sprite as icon, 40px/2-per-row grayPanel, speed text right.

---

## 9. StatValues "x" multiplier cells (round-7 item 2) → W14-A2 (+ R3)

`world/meta/StatValues.java`:
```java
public static StatValue number(float value, StatUnit unit, boolean merge){     // L57-68
    return table -> {
        String l1 = (unit.icon == null ? "" : unit.icon + " ") + fixValue(value), l2 = (unit.space ? " " : "") + unit.localized();
        if(merge){ table.add(l1 + l2).left(); }
        else{ table.add(l1).left(); table.add(l2).left(); }                    // ← TWO CELLS
    };
}
public static StatValue multiplierModifier(float value, StatUnit unit, boolean merge){   // L74-85
    ... same but l1 = (unit.icon == null ? "" : unit.icon + " ") + multStat(value) ...
}
public static StatValue multiplierModifier(float value, StatUnit unit){ return multiplierModifier(value, unit, true); }  // merge = TRUE
public static StatValue multiplierModifier(float value){ return multiplierModifier(value, StatUnit.multiplier); }
private static String multStat(float val){ return (val >= 1 ? "[stat]" : "[negstat]") + Strings.autoFixed(val, 2); }   // L885-887
```
- `StatUnit.multiplier = new StatUnit("multiplier", false)` (space=false); bundle `unit.multiplier = x` (EN+zh),
  `unit.timesspeed = x speed`, `unit.percent = %`, `unit.persecond = /sec`.
- **So `stats.addMultModifier(stat, 1)` (Stats.java L42-44, used by StatusEffect L99-103) renders ONE single Label
  cell with the string `"[stat]1x"`** — value and "x" are ONE string in ONE cell; the `[stat]` color tag colors BOTH
  the number and the x (no `[]` pop before x). There is NO vanilla bundle key `stat.x` — the port invented it.
- Two-cell layout exists ONLY via `number(value, unit)` (merge=false default): value Label + unit Label in ADJACENT
  table cells — the table layouter guarantees spacing (cells never overlap); units with `space=true` additionally
  prepend " " inside their own cell text.
- Ammo multipliers (turret info): `bullet.multiplier = [stat]{0}[lightgray] ammo/item` (EN) /
  `[stat]{0}[lightgray]x 装填倍数` (zh) — one formatted string, one cell, `sep(bt, ...)` (L866-869: `table.row(); table.add(text)`).
  `bullet.reload = [stat]{0}%[lightgray] fire rate`. `Weapon.addStats` reload line (Weapon.java L180-183):
  `"[lightgray]Reload: " + (mirror ? "2x " : "") + "[white]" + autoFixed(60f/reload*shots, 2) + " /sec"` — again ONE string.
- Booster cells (speedBoosters L506-529): `unit.replace("{0}", "[stat]" + autoFixed(...) + "[lightgray]")` where
  `unit = "{0}" + StatUnit.timesSpeed.localized()` = "{0}x speed" — one string cell, right side of the grayPanel row.
- Stat row context (ContentInfoDialog L90-99): stat-name Label cell, then StatValue cells, then `inset.add().size(10f)`
  spacers between multiple values. **A port that renders "1" and "x" as separately positioned draws CAN overlap —
  vanilla never does; either merge into one string or put them in adjacent flex cells.**

---

## 10. MobileInput + mobile UI branching (round-7 item 13) → W14-M1/M2 (+ R4)

### 10a. Mode selection
- `Vars.java L378`: `mobile = Core.app.isMobile() || testMobile;` (`testMobile` L201 = debug force flag → port's
  `?device=mobile` query param ≈ testMobile; URL param should win over UA/coarse-pointer detection).
- `Control.java L372-376`: `if(mobile){ input = new MobileInput(); } else { input = new DesktopInput(); }`
  (applied on locale set / player init; `Events.on(ClientLoadEvent, e -> input.add())`).

### 10b. MobileInput structure (`input/MobileInput.java`, 1122 lines)
**Fields (L33-77)**: `maxPanSpeed=1.3f`, `edgePan=Scl.scl(60f)`; gesture `vector/movement/targetPos` (Vec2),
`lastZoom`; line `lineStartX/Y, lastLineX/Y, lineScale`; `crosshairScale`, `lastTarget`; `shiftDeltaX/Y`;
`removals` (fading plans), `selecting` (drag-shifting plans), mode flags `lineMode, schematicMode, rebuildMode,
queueCommandMode`, `mode` (PlaceMode none/placing/breaking/schematicSelect/rebuildSelect), `lastBlock`, `lastPlaced`,
`down`, `manualShooting`, `target`, `payloadTarget`, `unitTapped`, `buildingTapped`.

**Input plumbing** (`InputHandler.add()` L2240-2265): removes old processors; adds
`new GestureDetector(20, 0.5f, 0.3f, 0.15f, this)` (halfTapSquareSize=20px, tapCountInterval 0.5s,
longPressDuration 0.3s, maxFlingDelay 0.15s; arc defaults would be 20/0.4/1.1/0.15) THEN `this` (InputAdapter). Scene `"inputTable"` gets `buildPlacementUI`; a fresh
`uiGroup` (fillParent, childrenOnly, added to `ui.hudGroups`, toBack) gets `buildUI`; `group` (fillParent, added
before "overlaymarker") gets `inv` (BlockInventoryFragment), `config`, `planConfig` fragments.

**Gesture handlers**:
- `touchDown` L518-555: `down=true`; ignore menu/locked/off-UI; `selecting = hasPlan(cursor) && !commandMode`;
  pointer 0: schematicMode&&block==null → enter schematicSelect (set lineStart); else if !tryTapPlayer &&
  settings "keyboard" → shoot on tap.
- `touchUp` L558-603: `lastZoom = renderer.getScale()`; `down=false` when no touches; manualShooting/selecting off;
  lineMode: placing → `flushSelectPlans(linePlans)` + LineConfirmEvent, breaking → `removeSelection(...,true)`;
  schematicSelect → `schematics.create(...)`, `useSchematic`; rebuildSelect → `rebuildArea`; else tryDropItems;
  `selectUnitsRect()`.
- `longPress` L606-673: mode none + commandMode → `commandRect=true` (rect unit selection starts at mouse world);
  mode none otherwise → payload pick-up target (Payloadc: closest unit/building/drop-vec) or `manualShooting=true`
  (shoot at finger while held), `Fx.select.at(pos)`; mode placing/breaking → **lineMode = true** from that tile
  (+`Fx.tapBlock`), i.e. long-press-drag = line placement/breaking.
- `tap` L676-740: `Call.tileTap`; checkTargets (auto attack target if enemy unit/building in 20f); priority:
  remove plan if tapped a plan → placing: `selectPlans.add(lastPlaced = new BuildPlan(x,y,rot,block,nextConfig))`
  if valid & !overlapping → breaking: add removal plan → commandMode: `commandTap(x,y,queueCommandMode)` or
  `tapCommandUnit()` → count==3 && net: ping → count==2 (double tap): possess `unitTapped`/`buildingTapped`
  (Call.unitControl / buildingControlSelect) else `tileTapped` — else first tap: record unitTapped/buildingTapped,
  and if not repair-derelict/stop-mine/tap-player/config-tap/tile-tap and !doubletapmine → `tryBeginMine`.
- `pan` L944-986: scale delta by `camera.width/graphics.getWidth()`; blocked when dialog/keyboard-mode/commandRect/
  (lineMode single-finger)/dropping/schematicMode/!down/manualShooting; `selecting` → shift selectPlans by whole
  tiles (shiftDelta accumulates, `plan.x += shiftedX`); else camera -= delta (clamped to world+quarter-screen).
- `zoom` L995-1003: `renderer.setScale(distance/initialDistance * lastZoom)` (pinch).
- `update()` L772-912: commandMode forces mode=none & clears schematic; locked/hasField/hasSchematic clears
  commandMode; selectedUnits validity; zoom via axis tap when not rotating placement; !keyboard → camera stick
  axes (`Binding.moveX/moveY`, camSpeed 6f); `updateMovement(player.unit())` when alive/!paused/!locked;
  mode invariants (block!=null ⇔ placing …); lineMode: lineScale lerp→1, autoPan while touched, updateLine on
  cursor move; removals fade out (`animScale`→0 then removed); shooting disabled while building/mining.
- `autoPan` L914-941: pans camera toward the touched screen edge (`edgePan` band), speed capped `maxPanSpeed`.
- `updateMovement` L1008-1118: **the player unit FOLLOWS THE CAMERA** (`targetPos = camera.position`;
  movement vector limited to unit.speed, angle-slerped toward velocity 0.05; stop within 15f, boost when
  colliding solid or farther than 85f); manualShooting → aim/shoot at finger; else autotarget (setting
  "autotarget", `Units.closestTarget` in unit range, or damaged buildings for healers); predictTarget intercept;
  `unit.controlWeapons(shooting && !boosted)`.
- Placement flow summary: pick block in bar → mode=placing → tap tiles to queue selectPlans (ghosts drawn by
  `drawOverSelect` L412-463 with drawPlan/drawOverPlan + drawPlace on lastPlaced + drawOverlapCheck) →
  confirm button (buildPlacementUI) commits to `player.unit().addBuild(...)` / tryBreakBlock; long-press-drag
  lines; hammer button toggles breaking; rotate button rotates (or toggles schematic mode when block not rotatable).

**buildPlacementUI** (L192-268, shown in the placement bar): 48f buttons —
[Icon.hammer break-mode toggle] [Icon.diagonal swap-diagonal toggle] [Icon.right rotate / Icon.copy schematic-mode toggle,
image rotates with `rotation*90`] [Icon.ok confirm (visible when selectPlans non-empty or schematic/rebuild mode;
icon becomes Icon.wrench in schematic mode)].
**buildUI** (L279-354, screen-space group): bottom-left [Icon.cancel clear-building (155/2×50, visible showCancel())]
[Icon.pause/Icon.play pause-building toggle]; above: ["@command.queue" Icon.rightOpen queue-command-mode toggle,
visible when commandMode] ["@command" Icon.units command-mode toggle 155×48] + spacerY(showCancel?50:0) +
bottom inset fill (`Styles.black6` when marginBottom>0); schematic panel (Tex.pane, 50f buttons):
save (Icon.save, disabled if lastSchematic saved), clear (Icon.cancel), flipX, flipY, rotate (Icon.rotate mirrored).
Desktop `buildPlacementUI` (DesktopInput L545-563) instead: paste/book/tree(campaign)/map(campaign) icon buttons 48f.

### 10c. UI branching checklist (where `mobile`/`Vars.mobile` changes UI)
- **HudFragment**: L360-450 mobile top-left button row ("mobile buttons": Icon.menu → paused dialog, Icon.upOpen/
  Icon.terminal (show/hide HUD or console), Icon.paste (schematics), Icon.pause (pause / player-list when net),
  Icon.chat→Icon.tree(research)/Icon.book(database) contextual) + portrait "paused" label (L370-374) + paneRight
  inset; L290 paused banner hidden in portrait; L302 pauseDisable banner desktop-only; L536-545 editor block
  spacer (portrait half-screen / 156f schematic / 50f cancel); L593 core-items collapser `!mobile` only;
  L651 boss bar hidden in portrait; L190 double-tap wave label on mobile; L1012-1017 tapping the player chip on
  mobile clears unit control (`Call.unitClear(player)`, resets recentRespawnTimer/controlledType/droppingItem).
- **MenuFragment** L50-57: `buildDesktop()` (left-aligned menu) vs `buildMobile()` (centered) + mobile gutters and
  bottom-left terminal/info buttons (L68-97).
- **UI.java** L140-142: tooltips offsetY += Scl.scl(60) on mobile; L314-326 `showTextInput` uses native
  `Core.input.getTextInput` on mobile vs in-scene dialog on desktop; dialogs width 400 vs 500 (L584/L610).
- **PausedDialog**: see §3 (two completely different button sets).
- **DatabaseDialog** L179: mobile card icons Color.white (no lightGray), L199: no hover-color-lerp/hand cursor.
- **SettingsMenuDialog**: game settings hide desktop-only binds (L279), "keyboard" virtual keys setting
  (L349), mobile graphics defaults: `minimap` default `!mobile` (L515), `linear` default `!mobile` (L545),
  landscape-lock / always-landscape dialogs (L376).
- **InputHandler** L55: `playerSelectRange = mobile ? 17f : 11f` (tap radius around player); L2484 line-rotation
  override ignored on mobile for `block.ignoreLineRotation`.
- **MinimapRenderer** L243: desktop-only minimap click actions; **Minimap** L100 mobile tap opens bigger view.
- **MenuRenderer** L22: menu background noise map 60×40 on mobile (vs 100×50).
- **ConsoleFragment**: chatspace 60 vs 50, mobile console = overlay toggle (`toggleMobile`), closes on tap outside.
- **ChatFragment** L244: mobile adds tap-to-focus behavior.
- **Scl.java L26-37**: mobile UI scale = `max(round((density/1.5 + addition)/0.5)*0.5, 1) * product`
  (density-based, 0.5 steps, min 1) vs desktop/web `product` (uiscale setting). ALL font sizes go through
  `Scl.scl()` (see §11) → mobile text is bigger; also `LandscapeDialog` prompts rotate on portrait phones.
- Fonts.java: `Fonts.cursorScale()` returns 1 (cursors are desktop-only anyway); no font swap on mobile.

---

## 11. Fonts.java parameter table (round-7 item 3/10) → W14-A1 (+ R1)

`mindustry/ui/Fonts.java` + arc `FreeTypeFontGenerator$FreeTypeFontParameter` defaults.

**Shared loader overrides** (`Fonts.loadDefaultFont` L243-263, custom FreetypeFontLoader for EVERY font):
```java
if(fileName.endsWith("outline")){                       // "outline" AND "font_jp_outline"
    parameter.fontParameters.borderWidth = Scl.scl(2f);
    parameter.fontParameters.spaceX -= parameter.fontParameters.borderWidth;
}
if(!scaled.contains(parameter.fontParameters) && !unscaled.contains(fileName)){   // unscaled = {"iconLarge","logic"}
    parameter.fontParameters.size = (int)(Scl.scl(parameter.fontParameters.size));
}
parameter.fontParameters.magFilter = TextureFilter.linear;
parameter.fontParameters.minFilter = TextureFilter.linear;
parameter.fontParameters.packer = UI.packer;           // shared 4096(or 2048)×2048 PixmapPacker, page 2px padding
```
**FreeTypeFontParameter defaults (nobody overrides unless listed)**: size 16, mono false, hinting autoMedium,
color white, **gamma 1.8f, renderCount 2**, borderWidth 0, borderColor black, borderStraight false,
**borderGamma 1.8f**, shadowOffsetX/Y 0, shadowColor (0,0,0,0.75), spaceX/spaceY 0, pads 0,
characters DEFAULT_CHARS, kerning true, flip false, genMipMaps false, incremental false.

| font (asset name) | file | size (pre-Scl) | Scl.scl'd? | incremental | characters | shadow | border | other |
|---|---|---|---|---|---|---|---|---|
| **default** (`Fonts.def`) | fonts/font.woff | 18 | YES | true | DEFAULT_CHARS (`\0`+ASCII+Latin-1) then on-demand | darkGray, offsetY 2 | none | `fontParameter()` L358-365 |
| **outline** (`Fonts.outline`) | fonts/font.woff | 18 | YES | true | DEFAULT_CHARS | **none** (offsetY 0) | **darkGray, width Scl.scl(2f)**, spaceX -= borderWidth (rounded border) | loaded first (loading screen) |
| **tech** (`Fonts.tech`) | fonts/tech.ttf | 18 | YES | false | DEFAULT_CHARS | none | none | post-load: `tech.getData().down *= 1.5f` (L277) |
| **monospace** (`Fonts.monospace`) | fonts/monospace.woff | 16 | YES | true | `"\u0000 "` (nothing pre-baked) | none | none | **fallback → Fonts.def** |
| **icon** (`Fonts.icon`) | fonts/icon.ttf | 30 | YES | true | `"\0"` | none | none | icon glyphs generated on demand |
| **iconLarge** (`Fonts.iconLarge`) | fonts/icon.ttf | 48 | **NO** (unscaled) | **false** | `"\0" + Iconc.all` | none | **darkGray, width 5f** | all icons pre-baked with borders |
| **logic** (`Fonts.logic`) | fonts/logic.ttf | 16 | **NO** (unscaled) | **false** | ASCII subset `"\0A-Za-z0-9\"!`?'.,;:()[]{}<>|/@\\^$€-%+=#_&~*"` | none | none | used by logic editor |
| font_jp (locale ja only) | fonts/font_jp.woff | 18 | YES | true | `"\u0000 "` | darkGray, offsetY 2 | none | `Fonts.def.data.setOverride(f.data)` |
| font_jp_outline (ja only) | fonts/font_jp.woff | 18 | YES | true | `"\u0000 "` | none | darkGray + width Scl.scl(2f), spaceX -= bw | `Fonts.outline.data.setOverride(...)` |

Notes:
- `DEFAULT_CHARS` = `\0` + ASCII printable + U+0080–U+00FF (Latin-1). **CJK is NOT pre-baked in any font** —
  incremental fonts raster CJK (and any other missing char) on demand with the SAME parameters; non-incremental
  fonts (tech/logic/iconLarge) render missing glyphs via `missingGlyph`/fallback.
- Content icons are injected into `def` AND `outline` as runtime Glyphs by `registerIcon` (L137-164):
  glyph box = `Scaling.fit(region.w, region.h, size, size)` where `size = def.lineHeight/scaleY` (integer),
  centered (`xoffset=(size-w)/2`, `yoffset=(size-h)/2 - size`), `xadvance = size`, `fixedWidth = true`,
  UVs from the sprite region — **no Y flip: v/v2 used directly (v=region.v for top… note glyph.v = region.v2,
  glyph.v2 = region.v — glyph UV convention maps the region upright), and NO outline pass for these glyph
  injections (outline font gets the same glyph objects)** → for A4: message icons share the text baseline
  (yoffset relative to cap line), never flipped, size = font lineHeight, fixed advance.
- `Fonts.getLargeIcon` (L125-135) cuts a TextureRegion out of iconLarge's texture from its Glyph UVs.
- `mergeFontAtlas` (L282-313) merges the UI atlas page into the font packer page (one texture for UI+fonts).
- `Scl.scl` = desktop/web: uiscale product only; mobile: density-based (see §10c) — so mobile default sizes are
  larger (e.g. density 2.25 → scl 1.5 → def size 27px).

---

## Cross-cutting surprises worth flagging to fixers
1. **No auto-launch on win** (§1a) — the user's "sector won ⇒ core launches" is actually planet-map/Accelerator launch;
   capture only announces. Do NOT invent a launch on capture.
2. **Fx.launch fires on LANDING touchdown, not on launch** (CoreBlock L356-357, only in the landing branch).
3. **CJK breaking**: no breakChars anywhere — replicate the emergency per-glyph fallback + whole-run demotion (§2).
4. **OreBlock.localizedName = item name** (+ " (Wall)" for wall ores) — NOT a bundle key (§8).
5. **"1x" is one merged Label cell "[stat]1x"** for multiplierModifier; two adjacent cells only for
   `number(v, unit)`; no `stat.x` bundle key exists (§9).
6. **Desktop pause menu has NO Research/PlanetMap buttons in vanilla** — mobile-only (§3).
7. **Vent steam layer is 79 (darkness-1), not 110** — but still under fog 155 (§7).
8. BeamNode preview = 4 dashed lines + axis-aligned squares only (§6); PowerNode = circle + real lasers + diamonds.
