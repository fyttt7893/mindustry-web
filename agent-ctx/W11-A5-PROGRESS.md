# W11-A5 Progress — Main menu rendering 1:1

## Task
Fix menu page rendering (complaint #5): exhaustive pixel-level diff of `ui/mainmenu.ts` + `ui/menubg.ts`
vs Java MenuFragment.java + MenuRenderer.java and reference screenshots.
NO 3D port (W11-A6 owns planet 3D) — fix all NON-3D diffs, leave a clean seam in menubg.ts for batch-2.

## Ownership (edit rights)
- `src/game/ui/mainmenu.ts`
- `src/game/ui/menubg.ts`
Report only: everything else.

## Milestones
- [t0] Brief read; progress file created.
- [t1] JAVA REF MISSING: /home/z/mindustry-ref does NOT exist in this sandbox (verified find /).
  Ground truth assembled from: prior verified reports (W2-a/W4-a/W6-c quote MenuFragment.java,
  MenuRenderer.java, Styles.java, arc Table/Cell exact lines), W9/W10 font+style audits (W9-D3,
  W10-R3), and my knowledge of Mindustry v7 source. All citations below carry file:line from those.
- [t2] REFERENCE SCREENSHOTS AUDITED (VLM + direct pixel measurement):
  - evidence-orig-menu.png (1280x800): REAL menu, 900x700 viewport letterboxed +190,+50. VALID.
  - orig-ref-2.jpg: NOT Mindustry — "Arcade Archives Camel Try" (Taito) screenshot. INVALID as menu ref.
  - orig-ref-4.jpg: 3-panel factory-games collage (Factorio/Satisfactory/Mindustry IN-GAME panel). NOT a menu ref.
  => only evidence-orig-menu.png is the menu ground truth.
- [t3] CURRENT STATE measured (W11-D5-1-menu.png, 1280x800, fresh Dec 3):
  - 6 button rows y-centers 225..577 pitch 70 = Java exact; panel x 128..358 full height, interior
    lum 27.2 vs orig 27.7 (alpha 0.6 exact); logo ink x 303..977 y 12..92 = ORIG PIXEL-EXACT
    (orig: 303..977, 62..142 minus 50 offset); discord banner flush bottom-right (blue px at 1222,760);
    version text centered x=639.5, cap y 111-115 (Java 115), white #ffffffba core (223,217,218).
  - Tile edge periodicity = 32px BOTH (autocorr) => scaling/camera correct.
  - Version text outline: glyph page dump (W9-D3-glyphpage-outline.png) HAS #3f3f3f border baked;
    rendered glyphs show the subtle 1-2px dark fringe = d3work/d3_javasim.out "EXACT JAVA" 18px sim
    (border mostly covered by double-rendered fill at 18px). VERDICT: version text is 1:1 for its data.
    Content/color diff ("release build 159.7 (...)" white vs "custom build" orange) is Version-data
    driven (Version.build != -1) — W6-c ruled this 1:1-for-its-data; noted as Remaining item.
  - Background: port biome = bright warm sand/shale (meanLum 104.7) vs orig dark purple moss biome
    (68.7) — per-boot RNG biome in BOTH Java and port (W4-a verified). Not a defect per se.
- [t4] Findings so far: menu STRUCTURE is essentially Java-exact. Remaining suspects to audit in
  menubg.ts: (a) W8-B TEMP DIAGNOSTIC comment at menubg.ts L667 needs cleanup check; (b) whether
  MenuRenderer non-3D elements all match (flyers, shadows, darkness, biome pick weights);
  (c) the documented seam for W11-A6's 3D planet renderer. NEXT: full menubg.ts vs Java audit.
