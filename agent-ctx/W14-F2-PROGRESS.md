# W14-F2 PROGRESS — batch-1 patch application (outside-author patches)

Task: apply report patches that landed outside authors' ownership.
Ownership: arc/input/input.ts, vars.ts consumers (runtime reads), game/research.ts (GameOverEvent), ui/ui.ts, font.ts DRAW sections (A1/A4 patches only).

Patch queue (priority):
1. R4-R1 BLOCKER — input.ts L731-744 touch pointerdown stuck mouseLeft
2. R4-R4 — Vars.mobile frozen at module-init in 4 hardcoded copies → runtime reads
3. A5 — research.ts GameOverEvent listener; ui.ts optional UI.fullText
4. A1 — font.ts DRAW mulRGB markup tint
5. R1 M4/M5 — font.ts draw/layout (scaled capHeight yoffset bake; drawWorld −ascent sign)
6. (if ctx) A8 blockrenderer debris-position

## Milestones

### M1 — R4-R1 BLOCKER input.ts touch stuck-mouseLeft — APPLIED
- drain() Ev.TouchDown: key-state injection now gated `e.pointer === 0` (mouse/pen only; touch fingers are idx ≥ 1 in this backend). TouchUp release already pointer-0-only → now symmetric. Desktop unchanged (SDL parity: SdlInput.java L61-64 queues ALL button events as pointer 0; KeyboardDevice.java L52-61). Java Android verified: vanilla MobileInput never reads mouseLeft key state (grep /tmp/MobileInput.java — only axisTap zoom), so no mobile consumer depends on finger key injection.
- M1's DesktopInput gate verified COMPLETE: update() mobile branch (inputhandler.ts L640-643) returns before isGame check → whole poll chain (camera/WASD/keybinds/mouse/cursor) skipped; wheel attach desktop-only (L538); cursor-ghost draw gated (L3668); canTapPlayer range 17 (L3018); reset() forwards to mobileInput. GAPS (others' ownership, report-only): updateState() pre-gate includes DesktopInput.updateState clears (mode/splan/shooting) — benign superset vs Java MobileInput.updateState (L743-753) which clears equivalents; hud.ts Esc/C/Space keyboard toggles (M2b); scene.ts act() always-desktop hover branch (W15-M4); swapdiagonal/ignoreLineRotation mobile branches (W15-M1c, not yet landed).
- tsc: src/ clean (only pre-existing agent-ctx/* + skills/* errors).

### M2 — R4-R4 Vars.mobile frozen copies → runtime reads — APPLIED
- env-binding.ts L793 `mobile: false` → `get mobile() { return Vars.mobile; }` (LogicEnv interface unchanged — getter satisfies it; lazy per this file's TDZ pattern). env-binding.ts tickLogicEnv logicVars.update mobile arg `false` → `Vars.mobile` (per-tick read). Java: GlobalVars.java L215 `varClientMobile.numval = mobile ? 1 : 0` with live static import; LExecutor.java L2404 `.mobile` map-locale keys — both `import static mindustry.Vars.*`.
- mapobjectives.ts L69 `const mobile = false` → `isMobile()` helper (Vars already imported); usage L254 fetchMarkerText `.mobile` bundle variant.
- dialogs-editor.ts L124 `const MOBILE = false` → `isMobile()`; 4 usages updated (L2847 size 50/58, L2876 altModes, L3039 center btn, L3114 cols 4/6). Vars already imported (L100).
- dialogs-mods.ts L77 same → `isMobile()`; 2 usages (L635 openfolder, L818 search row); added Vars import (no cycle: vars imports Core/state/teams only).
- logic.ts:2529 defaultLogicEnv `mobile: false` left AS-IS deliberately: it is lexecutor's pre-game placeholder env (replaced by env-binding before any real map logic runs) and logic.ts is documented self-contained (arc/util only) — standalone harness import. Reported, not patched.
- tsc: src/ clean.

### M4 — A1 markup-tint mulRGB (font.ts DRAW) — APPLIED
- drawLayout L1362-1367 AND drawLayoutWorld L1460-1465 (R1 H2 extends A1's patch to A4's world variant; both are DRAW sections): `runColor.setc(run.color); runColor.a = run.color.a * base.a` → `runColor.setc(run.color).mul(base)` (all channels). Verified Java FontCache.java L141 `tempColor.set(run.color).mul(tint)` + Label.java L224-225 `color.mul(fontColor)` → cache.tint — full-channel multiply, not alpha-only. Port Color.mul (color.ts L71) multiplies rgba ✓. draw() doc updated. Non-markup branch (runColor.setc(base)) untouched — matches (run.color ≡ base there).

### M5 — R1 M4 + M5 (font.ts raster + drawWorld) — APPLIED
- M4 (L761): `yoffset: this.data.capHeight + boxTop` → `this.data.capHeight / this.data.scaleY + boxTop`. Verified: port FontData.setScale mutates capHeight (font.ts L154, ≙ arc Font.java L966); Java incremental getGlyph divides it back (FreeTypeFontGenerator L730 `baseline = ((flipped?-ascent:ascent) + capHeight) / scaleY`) because createGlyph (L621-623) stores yoffset in UNSCALED units and FontCache.addGlyph multiplies by scaleY at draw. Latent-only: glyphs first rasterized at scale 1 (all normal UI) unchanged; glyphs first rasterized while scaled (world labels 0.25-0.3) had double-scaled capHeight in both drawLayout gy and drawLayoutWorld top.
- M5 (L1488→1500): `top = lineCapY - d.ascent - g.yoffset * sy` → `top = lineCapY - g.yoffset * sy`. RE-DERIVED from Java (did not trust either report blindly): addText (FontCache.java L557) adds +data.ascent·s to y; quad top = y + run.y + (ascent + yoffsetArc + h)·s; with W12-R1 identity yoffsetArc = −ascent − yoffsetPort − h (unscaled; numerically verified on 'M': yoffA=−18=−1−2−15) BOTH ascent terms cancel ⇒ top = lineY − yoffset·s. Old code 1px low at scale 1 (def ascent=1). Section comment (L1430-1437) corrected to the addText-inclusive derivation.
- A4's drawWorld call sites (mapobjectives/production/buildblock) untouched — internal quad-top correction only (this IS the fix for those sites' ≤1px offset).
- tsc: src/ clean.

### M6 — A8 blockrenderer debris-position patch — VERIFIED, NOT APPLIED (F3 owns blockrenderer)
- Batch-2 ownership assigns blockrenderer (A8) to W14-F3 (running concurrently) → applying here risks double-application. Verified the patch ready for F3 instead:
  1. Insertion site confirmed: blockrenderer.ts draw() L2628-2630 `Effect.renderDecals(); Effect.decalPassHooked = true;` — insert `Effect.renderRange(Layer.debris, Layer.blockUnder)` right after (BEFORE drawShadows/walls/blocks = Java-sorted position for z=20 debris under blocks 30+; scorch 10 renders first ✓).
  2. Deletion site confirmed: renderer.ts L649 `Effect.renderRange(-Infinity, Layer.blockProp)` + its L639-648 comment block.
  3. Partition-completeness verified: enumerated ALL Effect layer declarations (effects.ts): below 45 only `Layer.debris`=20 (unitDrop/Land/Dust/LandSmall/Pickup/crawlDust/ripple-class + 2 more); default layer=Layer.effect(110); scorch=10 lives in decalStates (renderDecals, separate list); NOTHING in [−∞,20) or [29.5,32) → deleting [−∞,32) and adding [20,29.5) loses/双-renders nothing.
  4. blocks.draw() has exactly ONE caller (renderer.ts L628 `this.blocks.draw(false)`) → no double-render risk.
  5. Residual (documented by A8): effects at z∈[29,29.5) would draw before the shadow texture (z=29) — none exist today.

### M3 — A5 report patches (research.ts GameOverEvent + ui.ts fullText) — APPLIED
- research.ts: NEW Events.on(GameOverEvent) listener after the ResetEvent banking hook: campaign loss → immediately `appSettings().remove(sector-items-<p>-<id>)` + `remove(sector-base-<p>-<id>)` + set bankedRunKey (later bankOnRunEnd same-run no-op via its guard). Verified Java Control.java L188-196 ("save gameover state immediately" — save written at event time, before the 3s dialog), and port chain: GameOverDialog Continue (dialogs-gameover.ts L230-233) only hides + shows UI.campaign — never runs logic.reset, so keys previously survived until next launch. state.gameOver already true at fire (logic.ts L208-210/L254-258). Cures ALL campaign losses incl. A5's pause-menu abandon.
- ui.ts: `fullText!: BaseDialog` field + `this.fullText = fullTextDialog()` in init (Java ui.fullText, UI.java; sole caller PausedDialog.java L75 — already routed via showFullText; registration is parity-only). No import cycle (dialogs-fulltext imports arc/state/styles only; research.ts imports no ui/*).
- tsc: src/ clean.

## Wrap-up
- Final report: agent-ctx/W14-F2.md. All 5 queue patches applied + queue-6 (A8) verified-for-F3.
- Per-patch tsc clean (my files); final tree: pre-existing agent-ctx/* + skills/* + 5 transient dialogs-info.ts errors (A6b concurrent in-flight edit).
- `bun run lint` (the one allowed run): SIGKILL by env OOM (4GB box, parallel agents + dev server). Scoped `bunx eslint` on my 8 changed files: clean.
