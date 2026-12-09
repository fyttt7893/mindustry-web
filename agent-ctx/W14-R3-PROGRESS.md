# W14-R3 PROGRESS — Database + content-info + stats-display subsystem review (REPORT ONLY, NO EDITS)

Task: exhaustive review vs Java (v159.7 = commit c9686eb5) of:
1. `src/game/mindustry/ui/dialogs-info.ts` (2631 lines, read fully in 7 chunks)
2. StatValues port (inside dialogs-info.ts; ui/format.ts is only formatAmount)
3. Stats table rendering (fillContentInfo / blockClassStats / sv* values)
4. Bundle raw-key leak sweep (dialogs-info + all ui/*.ts, programmatic key check)
5. Locked/unlockable filtering vs Java

NOTE: `/home/z/mindustry-ref` in this sandbox contains ONLY PausedDialog.java — the full Java
reference was missing, so I downloaded the pinned-commit source tarball to /tmp:
  https://codeload.github.com/Anuken/Mindustry/tar.gz/c9686eb5 → /tmp/mref/Mindustry-c9686eb5/
  (extraction: core/src/mindustry/**; arc pulled per-file from Anuken/Arc @208a754044)

## Milestones
- [t0] Brief read; progress file created.
- [t1] Java refs obtained (tarball); StatValues/Stats/Stat/StatCat/StatUnit/DatabaseDialog/
      ContentInfoDialog/UnlockableContent/Weapon/Ability + all setStats subclasses read.
- [t2] dialogs-info.ts fully read; stat framework compared line-by-line (Stat order verified
      exact incl. boostingspeed/moduletier/unittype quirks; toMap sort ✓).
- [t3] All per-block setStats compared (Drill/BeamDrill/BurstDrill/Pump/SolidPump/Fracker/
      Separator/crafters/projectors/turrets/units/abilities/power/logic/distribution/payload).
- [t4] Bundle sweep: 52 static + all dynamic keys in dialogs-info exist in EN+ZH bundles ✓;
      Label @/$ auto-localization matches arc Label L111-116 ✓; 9 EN-fallback-only keys in
      OTHER dialogs (out-of-scope list). Confirmed vanilla bundle has NO block.ore-*.name keys
      → root cause of round-7 item 12; port's OreBlock.localizedName override exists but
      dialogs-info `contentName()` bypasses it.
- [t5] Unlock filtering: Java unlocked() = (!isCampaign && !isMenu) || content.unlocked();
      port shows all-unlocked in menu (documented deviation, now stale — research persistence
      landed in W13). Planet tabs/databaseTabs/shownPlanets model absent (blocks.ts L5108 TODO).
- [t6] Wrote deliverable W14-R3.md: 2 HIGH / 16 MEDIUM / 13 LOW / 12 INFO + 14 exact patches
      (P1..P14) + verified-correct list + round-7 item 2 verdict ("1x" overlap is font/glyph
      advance — A1/A2 — NOT dialogs-info cell structure, which is Java-identical).
      NO source files edited. DONE.
