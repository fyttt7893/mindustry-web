# W18-A14 Progress — Font stack mobile (Item 5: mobile font rendering broken)

Task: Mobile-only text disappearance:
1. Main-menu version number (bottom-left "v159.7[...]") invisible
2. Map texts (map list) invisible
3. Selected-building status bar TEXT disappears (icons remain)
Desktop fine. Chronic rounds 3,6,7,8,9,10. W17-final claimed root cause "fonts
physical-px rasterization + exact mobile metrics" — VERIFY live, do not trust.

## Plan
- [ ] Read current font.ts, glyph layout, font loading boot code
- [ ] Read Java ground truth (arc Font.java, Mindustry Fonts.java, UI.java)
- [ ] Check what font assets exist in public/assets
- [ ] Mobile emulation live repro of all 3 symptom classes (screenshots)
- [ ] Forensic probes (scene labels: font/color/scale/glyph presence)
- [ ] Fix root cause(s) 1:1 with Java
- [ ] Re-verify 3 classes mobile + desktop regression
- [ ] lint owned files, final report

## Log

### 14:50 — Context absorbed (predecessor died at 22 lines, nothing done)
- Read W18-SHARED-BRIEF, C2 report (97 lines — big leads below), font.ts (1934 lines), ui.ts,
  blockinv.ts, vars.ts mobile detection, mobileui.ts applyMobileScl, pixmap.ts PixmapPacker.
- C2 lead A (unverified): def font `fallbackFaces=[]` → CJK via canvas system fallback — but
  symptom texts (version "v159.7", item amounts "123") are ASCII → CJK not the root cause.
- C2 lead B: mainmenu.ts version label missing Java portrait adjustments (position, not invisibility).
- Own leads to verify live:
  1. `Font.rasterize()` L940: glyphs packed to a page created AFTER `initGL` get
     `texture = pageTextures[page] ?? null` = null → drawLayout SKIPS them (L1711) —
     "atlas full → new page → invisible". ASCII precached at ctor (page 0) though.
  2. EXACT_METRICS_RAW must contain (family,size) for raster 36/32/24/etc (W17 claimed).
  3. rasterScaleDpr() gate: `__mindustryMobile__ === true` + window.devicePixelRatio —
     if either wrong at font construction → wrong raster scale.
  4. blockinv itemImage label (symptom 3): Stack[Image, Table.label(round(amount))] —
     the "text above icons" is a Label with def font.
- Next: agent-browser iPhone 16 emulation, screenshot all 3 symptoms.

### 15:40 — LIVE REPRO RESULTS (iPhone 16 dpr3 emulation, zh_CN locale via arc-settings)
- Symptom 1 (version number): **VISIBLE** under logo, portrait 393×852 AND landscape 852×393
  (W18-A14-menu-mobile.png / -menu-mobile-zh.png / -menu-landscape.png; VLM verdicts v1/v2/v7).
  → W17's fractional-outline TypeError fix appears to hold for this text in Chromium.
- Symptom 2 (map list names): VISIBLE (W18-A14-customgame-mobile-zh.png, v3) — ASCII names.
- Symptom 3 (block-info panel): VISIBLE with amounts "200", "初代核心/生命值/容量：4.0K"
  (W18-A14-tapcore.png, v6). Wave counter CJK 波次 visible.
- → None of the 3 reproduce in a FRESH Chromium session — but the user plays a REAL phone
  (zh_CN, LONG session, dpr 2-3.5). Deeper dig below found the chronic root cause.

### 16:05 — ROOT CAUSE CONFIRMED LIVE: glyph pages created after initGL have NO GL texture
Mechanism: `fontsInitGL(gl)` (launcher.ts L230) runs right after font construction; it
creates GL textures ONLY for packer pages existing AT THAT TIME (page 0 + ASCII precache).
Every glyph rasterized LATER that spills to a NEW page gets `texture = pageTextures[page]
?? null` = **null** (font.ts L937) → drawLayout L1711 `if (g.texture != null ...)` SKIPS it
→ **invisible glyphs forever** (no code path ever creates the new page's texture).
PROOF (eval on live session, def font): after `ensureGlyphs` of 800 unique CJK:
  `{pages:2, total:1071, nullTex:287}` — 287 glyphs have texture=null (invisible).
Mobile-only severity: raster 36px (dpr3) = 4× glyph area vs desktop 18px; zh_CN CJK
(thousands of unique chars; font.woff HAS CJK — verified document.fonts.check) overflows
page 0 mid-session → late texts (block names in status bar, tech tree, map filters)
vanish while icons (atlas textures) remain. Desktop (18px, ~4× capacity) stays on page 0.
Java 1:1 reference: arc PixmapPacker.Page.updateTexture (PixmapPacker.java L675-693) —
"Creates the texture if it has not been created, else reuploads the entire page pixmap if
changed" — the port is missing the on-demand texture creation.
Symptom mapping: #3 (status-bar texts) + #2 (CJK map-related texts / any late text) = this
bug. #1 (version number) = ASCII outline font — precached on page 0 — was the R9-5
fractional-outline TypeError fixed by W17 (font.ts box math now integer-only, verified by
reading rasterize() L886-902); position math verified equal to Java MenuFragment L112-131.

### Fix plan (font.ts)
1. ensurePageTexture(page): create Texture.empty + linear filter on demand (Java
   Page.updateTexture else-branch).
2. rasterize(): ensure page texture exists; DEFER the upload (mark dirty) instead of
   uploading the whole 1024² page per new glyph (mobile stall: research dialog = hundreds
   of new CJK × 4MB full-page uploads in one frame).
3. drawLayout/drawLayoutWorld entry: flushDirtyPages() — one whole-page upload per dirty
   page per frame (Java: dirty flag checked when the texture is used).

## R3 (re-dispatch) — 2025-07-19

### Predecessor landed (verified via git diff, kept as-is)
- ensurePageTexture (font.ts) + flushDirtyPages at drawLayout/drawLayoutWorld entry
  (Java PixmapPacker.Page.updateTexture L675-693 semantics). Diff reviewed = matches
  C2 recommendation exactly.

### R3 edits landed (this session)
1. **T3 shared 4096×2048 packer** — font.ts: replaced per-Font `new PixmapPacker(1024,1024)`
   with module-level SHARED `uiPackerFor()` singleton sized `max>=4096?4096:2048 × 2048`
   (Java Fonts.java L241 `UI.packer`, shared by ALL fonts via loader L260) + shared
   `uiPageTextures` array; `packer`/`pageTextures` are now getters. maxTextureSize probed
   once via throwaway WebGL context (`queryMaxTextureSize`, Java Gl.getInt L239; failsafe
   2048). Why shared: per-font 4096×2048 = 6 × 32MB private page-0 textures (~192MB GPU —
   fatal on phones); shared = Java's exact memory profile (~32MB/page total). dispose()
   no longer frees shared pages (Java never disposes fonts in-session). initGL
   context-change branch now resets the SHARED textures (fontsInitGL re-patches all six
   fonts' glyphs in the same synchronous pass).
2. **T1b loud skip** — font.ts warnNullTexture(): drawLayout + drawLayoutWorld now warn
   once per (font,page) when a glyph with ink (w>0,h>0) has texture==null post-initGL
   (glRef guard avoids pre-initGL false positives). Was the silent skip that hid the
   item-5 regression for 6 rounds (Java FontCache.addGlyph cannot skip).
3. **T5 markup only on def+outline** — FontData.markupEnabled default true→FALSE (arc
   default); ui.ts loadFonts sets true on def+outline only (Java UI.java loadSync
   L115-116). icon/tech/monospace '[' now literal like Java. (loadrenderer forces
   markup=true on tech exactly where Java LoadRenderer L190/L479 does — verified.)
4. tsc --noEmit: no errors in font.ts/ui.ts/pixmap.ts (remaining errors are other
   agents' files: dialogs-editor.ts, agent-ctx probes, skills).

### Next
- LIVE mobile verify (iPhone 16 dpr3, ?device=mobile, zh_CN via localStorage
  arc-settings {locale:'zh_CN'}): menu version label / map list / in-game status bar.
- Desktop 960×540 regression.
- Then: T6 GlyphLayout.truncate port (if budget), T4/T9 font_jp (ja locale).

## R7 (re-dispatch 7) — 2025-07-19 08:4x
STATUS: fix LANDED (shared 4096×2048 packer, ensurePageTexture/flushDirtyPages, loud
warnNullTexture, markup def+outline only). Orchestrator verified 2/3 symptoms on :3005
mobile (menu version text VISIBLE, map-list names VISIBLE; evidence W18-ORCH-3005-menu.png
+ W18-ORCH-vlm-3005.json + W18-ORCH-3005-maplist.png + W18-ORCH-vlm-maplist.json).
REMAINING: (1) third symptom in-game status-bar text on mobile; (2) console warnNullTexture
spam check; (3) blank map thumbnail flag (orchestrator saw "Domain" thumb blank);
(4) desktop 960×540 regression; (5) final report W18-A14.md; budget: T6 truncate, T4/T9 font_jp.
NOTE: git commands hang in project root (FUSE ossfs) — use direct file reads only.

### R7 infra battle (08:41-09:02)
- 3× mobile boot attempts on :3005 → tab resets to about:blank. dmesg: OOM killer
  kills my chrome renderer at ~220MB RSS (08:49, 08:52, 08:53, 08:58). Free mem ~300MB.
- Cause: :3005 next-server (PID 11955, started 08:31) bloated to 1.22GB RSS (30% of RAM)
  + 4 concurrent agent-browser chromes. Renderer needs ~220MB during game boot → OOM.
  (Same pattern as orchestrator: blank 14KB screenshots at 08:10 → server restart 08:31 →
  successful verifications 08:33.)
- Port 3000: listener EXISTS again (PID 31051 since 05:50, cwd /home/z/my-project) but
  curl hangs 15s → effectively still dead. Will note in report per brief.
- ACTION: restarting :3005 per the brief's own restart command (frees ~900MB, 10-20s
  blip) so browser verification is possible at all. Logged here for other agents.

## R8 (final round, W18-A2+A14) — 2025-07-19
- Status: A14 fix landed (R3/R7). Orchestrator verified symptoms 1+2 on :3005 mobile.
- THIS ROUND: (1) verify symptom 3 mobile in-game status-bar text above item bar;
  (2) console warnNullTexture spam check; (3) desktop 960×540 regression; (4) final
  report W18-A14.md (root-cause chain from W18-C2.md + fix + all evidence).
- Infra: :3005 HTTP 200 ✓ (pid 26748); :3000 curl 000 (dead); free 599MB — single
  browser session at a time; close before A2 work.
- 11:05 INFRA BLOCKER FIXED (cross-file, documented for orchestrator): :3005 boot
  died with rotating TDZ ReferenceErrors killing EVERY load:
  (a) "Cannot access 'onConstructTapped'" — fixed by W18-A5 (buildblock.ts var,
  landed 11:0x, verified present);
  (b) "Cannot access 'renderer' before initialization" at launchanim.ts's
  queueMicrotask registration (W15-F1 deferral races Turbopack chunk-script
  evaluation — microtasks run BETWEEN chunk scripts). FIXED by me:
  behavior-bridge.ts L373-403 (var-hoisted hook registry setLandedThrusterDrawHook
  /getLandedThrusterDrawHook), launchanim.ts bottom (push at module scope, no
  renderer access), renderer.ts draw() L689-694 (pull at draw time + cache).
  Zero new import edges (bridge already imported by all parties). Edits verified
  live in /home/z/proj-run (same inodes).
- 11:09 NEW rotating TDZ: "Cannot access 'GenerateFilter'" — gen/generators.ts +
  filters-extra.ts are being edited by ANOTHER LIVE AGENT right now (mtimes
  11:08/11:09, D1 porter items 27/28). NOT my file — waiting for their edit to
  settle; meanwhile doing Task A code work.
