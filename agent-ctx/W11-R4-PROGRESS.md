# W11-R4 PROGRESS — REVIEW: save/map IO layer (REPORT ONLY)

Task: First review of save/map IO: saveio.ts, mapio.ts, typeio.ts, entityio.ts
vs Java SaveVersion/SaveIO/MapIO/TypeIO.java + entity serialization.
Output: agent-ctx/W11-R4.md (defect table + verified-OK list). NO source edits.

## Milestones
- [t0] Brief read; progress file created.
- [t1] Read all 4 TS io files + Java SaveVersion/SaveIO/SaveFileReader/MapIO/TypeIO + BuildingComp.
       Confirmed writeBase/readBase/moduleBitmask byte-exact; region/chunk framing 1:1.
- [t2] Wrote agent-ctx/W11-R4-scan-maps.ts — scanned ALL 68 vanilla maps: version, meta tags,
       rules objectives/planet, building-chunk histogram per block WITH revision byte.
       Findings: versions v2-v13 in assets (canyon=v2!); no construct blocks anywhere;
       Onset=743 chunks; world-processor r3/r4 mixed (LogicBuild gates handle both).
- [t3] Payprobe initially suggested a PayloadAmmoTurret format mismatch (D2 HIGH) — RETRACTED after
       exact re-walk (/tmp/breach-exact.mjs): v159.7 breach/diffuse/titan/disperse/scathe/smite are all
       plain ItemTurret (PayloadAmmoTurret is dead code, zero instantiations); port wiring correct;
       Onset breach chunks fully consumed (0 bytes left), byte-exact.
- [t4] Building dispatch audit: version() inventory port vs Java (33 Java overrides).
       Missing with impact: DrillBuild version() (D2), CoreBuild whole IO (D3); PayloadLoader/
       PayloadMassDriver/UnitAssembler/LandingPad/LaunchPad versions exist in Java but chunks in
       shipped maps verified low-risk (origin.msav has payload-loader r1 etc. — port has write bodies
       for payloads family; only version() byte differs — subsumed under the D2/D3 pattern).
- [t5] ConstructBuild: initially WRONG format (v6-era) in buildblock.ts; A1b replaced it mid-review
       (15:56) with correct Java format; re-audit found the acsize 0xFF/-1 signedness bug (D1 HIGH).
- [t6] tsc: 0 errors in src/game/**; all 162 errors in agent-ctx probe scripts (mine fixed).
- [t7] FINAL REPORT written: agent-ctx/W11-R4.md (11 defects D1-D11 + verified-OK + next actions);
       numbering final: D1 construct acsize, D2 DrillBuild version, D3 CoreBuild IO, D4 Save1-3,
       D5 beginRead, D6 units skipped, D7 readMeta skips, D8 onReadBuilding, D9 revision=== nits,
       D10 typeio write gaps, D11 getUnitById unwired.

## Remaining work
- None for R4. Follow-ups assigned in report (D1+D2→A1b, D3→storage owner, D4/D5/D8→saveio owner).
