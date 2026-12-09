# W15-F1 PROGRESS — launch/landing anim gating fix

## Task
Round-8 item 1: launch/landing cutscene renders EVERY frame; must only render during actual
launch/landing. Audit `src/game/mindustry/game/launchanim.ts` (938 LOC) gates vs Java
Control.java / Renderer.java / CoreBlock.java; fix gates verbatim.

## Log
- [x] Read shared brief; read launchanim.ts fully (939 lines); mapped all hooks:
  - Layer.space hook renderer.ts L737-740 (gated animator!==null && landTime>0 = Java
    Renderer.java L407-409 ✓)
  - landedThrusterDraw renderer.ts L668-670 → launchanim drawLandedThrusters L862 (gated by
    build.thrusterTime > 0; decays via CoreBuild.updateTile storage.ts L64 = Java CoreBlock L595 ✓)
  - FadeOverlay (scene) — self-removes; beginLaunch-only (Java CoreBlock L328-354 ✓)
- [x] Java ground truth: Control.java L198-287/400-425/427-589/700-770; Renderer.java
  L151-249/395-430/530-572; CoreBlock.java L270-373/374-521/591-618; arc Time.java; arc
  g2d/Draw.java L272-277; PlayerComp L215-246; SettingsMenuDialog L559.
- [x] HEADLESS SIMS (bun, /home/z/tmp-w15f1): (1) landing landTime 160 ticks → endLaunch, no
  relapse in +240f; (2) launch same; (3) FadeOverlay removed at 35/60s; (4) full
  beginLaunch(false): Time.run(160) effects fire at f159, thrusterTime=1 → 0 in EXACTLY 90
  ticks; scene clean after. ALL GATES VERIFIED 1:1 + SELF-TERMINATING.
- [x] REAL BUG (reproduced): launchanim.ts L897 eager `renderer.landedThrusterDraw = ...` →
  TDZ ReferenceError when launchanim evaluates while renderer.ts mid-init (bun: importing
  graphics/renderer first crashes; Next's current order dodges it — latent boot-crash).
  FIX: defer registration to a microtask (fires after module graph settles, before frame 1).
- [x] Confirmed NOT bugs: `renderer.launching` persists after a launch cutscene = Java
  Renderer.java L70-71/L538-540 (reset only by showLanding/showLaunch; Java's only reader is
  CoreBlock.beginLaunch L325; port's extra readers are behind the same ordering). Landing on
  every beginRun = Java playMap L414 + playNewSector L586 both fire Trigger.newGame (vanilla
  plays it on custom games + playtests too; `skipcoreanimation` default false
  SettingsMenuDialog L559; port exposes the same toggle dialogs.ts L1493). Java skips it only
  on sector RE-ENTRY via save-load (Control L520-551, no newGame) — port lacks sector saves
  (documented P3 deviation; needs the saves wave).
- [x] Residual robustness gaps REPORTED (other owners): layer.ts flushZ/flushZUpTo keep
  queued entries if a queued fn throws (Layer.space entry re-runs each frame; its internal
  gate still blocks the draw, but queue grows); FadeOverlay lacks Java's ui.loadfrag.toFront()
  (CoreBlock L335/L349) so the white fade covers the loading banner during launch loads.
- [x] Applied fixes:
  1. launchanim.ts: TDZ-safe microtask hook registration (+ header notes) — fixes the
     reproduced boot-crash hazard.
  2. logic.ts beginRun: Trigger.newGame now GATED on banked sector re-entry
     (parseSectorKey+hasSectorItems) = Java Control.playSector L452-551 save-load branch
     (never fires newGame) — the actual "animation plays every time" fix: cutscene now
     plays only on FIRST arrival at a sector / custom games / playtests (exactly vanilla's
     set), not on every re-entry/restart. Lost/abandoned runs remove the bank
     (GameOverEvent → research.ts L1286-1293) → those re-enter fresh WITH cutscene = Java.
  3. launchanim.ts header: corrected the wrong claim that Java only fires newGame from
     playNewSector (it also fires from playMap L414 — custom games/playtests).
- [x] tsc --noEmit: 0 errors under src/ (only pre-existing agent-ctx/skills noise). Dev
  server serves clean. Sim (bun): banked sector → newGame NOT fired; fresh → fires.
- [x] Vision-checked W14-ORCH evidence: 18-onset-start.png = cutscene visible+correct;
  19-onset-live.png = gameplay clean (no residual visuals). Confirms gates end cleanly.
- [x] Final report: agent-ctx/W15-F1.md
