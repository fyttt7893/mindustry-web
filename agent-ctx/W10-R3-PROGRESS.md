# W10-R3 Progress — REVIEW track (styles, bundle keys, minimap, misc dialogs)

Task ID: W10-R3, batch 2. REPORT ONLY — no source edits.
Mission: review W9's UI-fidelity changes that landed without full review:
1. W9-A6 Styles: `src/game/mindustry/ui/styles.ts` vs Java `mindustry/ui/Styles.java` (all factories, colors, insets).
2. W9-A5 bundle keys: `${type}.${name}` convention + fallback chain vs Java `UnlockableContent.java` L90, `Core.bundle.get`.
3. W9-A3 minimap: `ui/hud.ts` fragment + `graphics/` renderer vs Java `MinimapFragment.java` — exact formulas audit.
4. dialogs-about.ts, credits, JoinDialog '?' overflow fix (C4 from W8 list).

Ownership: READ-ONLY reviewer. Output: `/home/z/my-project/agent-ctx/W10-R3.md`.

## Milestones

### M2 — Styles audit complete (static, READ-ONLY)
- styles.ts (517 L) vs Styles.java (497 L) field-by-field: ALL 12 drawables, 2 button styles,
  15 TextButtonStyles, 17 ImageButtonStyles, 4 panes, slider, 4 labels, 4 fields, check, 2 dialogs MATCH.
- Verified supporting layers: Pal colors (accent ffd37f, darkestGray ~#1a1a1a (0.1f rounding ok), gray 454545),
  arc Color statics (TS 0.5/0.75/0.25 vs 0x7f/0xbf/0x3f — ≤1/255, negligible), Table margins = arc Table.java
  setBackground/getMargin pattern identical, NinePatchDrawable setPatch = arc identical (padding falls back
  to splits), createFlatDown zero-padding variant identical, TextButton/TextField draw-state machines =
  arc identical, chat-field style COPY fix present (hud.ts L2341).
- Scene registry: Java registers only fields starting with "default" (AssetsProcess L110-111 +
  Scene.registerStyles) = 10 styles. TS registers 11 (extra 'outlineLabel' + 'progressBar'→defaultSlider
  cast — additive, no Java-equivalent consumers; progressBar has no Java scene default). MISSING:
  defaultTree (TreeStyle) — no TreeElement in port (N/A gap).
- Deviations (documented, LOW): missing-key marker (port: raw key vs arc "???key???"); no Scl-based
  ScaledNinePatchDrawable (scale=1 == Java default); TextButton does not defensive-copy style (Java
  TextButtonStyle(style) copy ctor) — shared-style mutation hazard for future code.
- All 39 atlas region names verified present in public/assets/sprites/sprites.aatls (binary grep).

### M3 — Bundle key audit complete
- bundle.properties byte-identical (md5 53a22f97...) to Java v159.7 core/assets/bundles.
- Key construction `<contentType>.<name>.name` matches UnlockableContent.java L90; ContentType enum
  order matches exactly (19 entries incl. _UNUSED placeholders); ContentTypeNames mapping verified.
- Programmatic check of 159 port content entries (22 items, 10 liquids, 23 statuses, 54 units, 6 weathers,
  4 planets, blocks): every key present in bundle EXCEPT status.none/invincible/dynamic, planet.tantros,
  unit.block — all 5 also missing in Java (identical fallback to internal name) → 1:1.
- Registered-name sets: items/liquids/planets/statuses/units/weathers EXACT match vs Java content classes.
  Port blocks 370 vs Java 456 — the delta = known unported rows (heat/payload/defense per W9-D2), no phantom names.
- OreBlock localizedName override (blocks-def.ts L548-556) = Java OreBlock ctor+setup ✓.
  LOW finding: Java OreBlock.getDisplayName(tile) returns bare itemDrop name for hover; port lacks this
  override → wall-ore tiles show "Beryllium Wall Ore" in hover vs Java "Beryllium" (BuildingComp display
  path itself is correct in port, building.ts L1100-1108).
- bundles.ts fallback chain = arc I18NBundle parent-chain (locale over default); get/getOrNull/getOr =
  arc semantics except missing-key marker (documented W1-G deviation); bundleFormat = TextFormatter.simpleFormat
  with lenient error paths (documented).
- Port bundles dir = Java's minus global.properties (launcher strings) — N/A.

### M4 — Minimap audit complete
- Interaction formulas (hud.ts L366-659) vs Minimap.java + MinimapFragment.java: ALL 1:1 —
  rectBounds, toggle player-centering (incl. correct y-down pany flip, algebra verified),
  panCameraToMap (= panTo/convert with y-flip + clamp ±ts/2), scroll zoom 0.25..10, HUD right-click
  region-UV formula incl. the Java (cx-x)/width margin quirk (verified port ClickListener passes
  element-local coords like arc), tap-square 11 ClickListener, hover requestScroll, zoomBy clamp
  [1, min(w,h)/32], panCamera sets panning=true (DesktopInput L965-969), WASD re-attach (L265-270).
- Renderer (graphics/minimap.ts 571 L) vs MinimapRenderer.java: baseSize 16, updateInterval 2
  (flush cadence + 1x1 texSubImage2D ✓, update() called per frame from renderer.ts L416 ✓ =
  Java Renderer.render L207), colorFor chain ✓ (block minimapColor w/ cliff 1.2 + colored-floor/wall
  overrides → floor → MapIO.colorFor (mapio.ts L273-291 = Java MapIO L208-213 exactly) → darkness mul
  → 0.7 under-wall → liquid edge 0.84/0.84/0.9), getRegion unclamped-sz getRect quirk kept, zoom 4 reset.
- FINDINGS: MEDIUM drawSpawns (wave/spawn marker, Java L240+297-319) not ported (fullscreen map);
  MEDIUM attack indicators (L253-275, drawn in BOTH views) not ported; LOW drawEntities marker
  transform missing Java's final trans.translate(tilesize/2, tilesize/2) (L152) → dots/camera-rect
  offset ~0.5-1.5px; LOW documented: unit dots are flat squares not team-tinted rotated icons
  (L157-166); NIT clickWorldPosition clamps sx/sy (Java extrapolates by margin quirk, ≤5px strip);
  documented N/A: fog, net labels/pings, pinch, mobile ping, objectives markers.
- Camera model deviations (pre-existing, documented in-code): renderer.clamp() added (Java desktop
  never clamps; W4 contract), middle-drag pan is port convenience (Java Binding.pan = mouseForward
  edge-pan), follow lerp is linear approx of lerpDelta (≤0.7% at delta 2). inputhandler panCamera
  citation comment says "renderer.clamp()" as if Java — Java L2122-2126 has no clamp (port addition).

### M5 — About/Credits/JoinDialog review complete
- dialogs-about.ts vs AboutDialog.java + Links.java: ALL 12 link entries (order/URL/icon/color),
  card layout (grayPanel, 40px strip + 0.6/0.6/0.8 darker edge, h-5×h icon panel, w-100-h labelWrap,
  clearNonei link btn h-5×h, padTop 5), portrait h/w, showCredits (accent divider 3px, 3-per-row pane)
  = 1:1. contributors asset byte-identical to Java (197 lines). bundle fallback for link titles = Java.
- NEW FINDING (LOW-MED): port BaseDialog.addCloseButton (arc/scene/dialog.ts L470-475) omits
  Icon.left — Java BaseDialog.java L73-78 has it; ~20 port dialogs' Back buttons lack the arrow.
- C4 JoinDialog '?' overflow: current row = [growX][Back 210][Connect 210-def][Test 210-def][growX][? 60]
  ≈ 690+margins min → fits at 960 (slack ~250px) and any width ≥ ~715px; below that it can overflow
  (Java threshold ~564 due to no Test button) — inherent to the web-proxy adaptation, acceptable.
  Transport buttons now label-sized (max(110, labelW+30)) — clips fixed generally (any locale/label).
  makeButtonOverlay + addCloseButton defaults(210,64) semantics = Java (defaults persist clearChildren ✓).

### M6 — Report written
- Final report: /home/z/my-project/agent-ctx/W10-R3.md (verdict, findings table, styles audit table,
  bundle spot-check results, minimap formula audit, N/A list). No source edits (REPORT ONLY).


