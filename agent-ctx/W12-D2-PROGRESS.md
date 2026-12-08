# W12-D2 Progress — msav ground truth (groundZero.msav)

Task: Parse `public/assets/maps/serpulo/groundZero.msav` with a standalone parser
(adapted from W10-A4a-parse-onset.ts) and produce a ground-truth report at
`agent-ctx/W12-D2.md` for complaint #9 (Ground Zero map mismatch).
Also quick structural comparison vs `maps/erekir/onset.msav` (loader-path check).
NO source edits. Scripts live in agent-ctx/ only.

## Milestones

- [2026-06-08 W12-D2] Brief read. Progress file created. Studied W10-A4a-parse-onset.ts
  (standalone node:zlib parser, SaveVersion byte layout) + Java refs:
  SaveVersion.readMap L291-391, BuildingComp.readBase L220-272, module formats
  (ItemModule/PowerModule/LiquidModule), CoreBuild.read L877, TypeIO.readObject L182+,
  Save11 (patches AFTER content), SaveVersion.readDataPatches L544, ContentType ordinals,
  Team ids, SectorPresets.groundZero, Rules/SpawnGroup fields.
- [2026-06-08 W12-D2] Wrote `agent-ctx/W12-D2-parse.ts` (full parser: meta/all tags,
  lenient arc-JSON rules parser, patches, content header all types, map region
  floor/ore/block passes, building chunks incl. readBase + CoreBuild + LogicBuild
  zlib config decode, entities/markers/custom, spatial analysis: grids, ore clusters,
  water bodies, core-relative, wall rings, special floors).
- [2026-06-08 W12-D2] First run crashed: `let data` shadowed the inflated buffer inside
  the block pass (`data.subarray is not a function`). Renamed per-tile vars → fixed.
  Also strict JSON.parse failed on the rules tag (arc JsonWriter writes unquoted keys)
  → wrote lenientJson recursive parser. Rerun: **map region consumed EXACT** (54684/54684),
  all 7 regions consume exactly, 0 trailing bytes.
- [2026-06-08 W12-D2] HEADLINE FINDINGS: 256×256; floors snow 57%/basalt 25%/ice 17%
  (WINTER map — brief's "sand/darksand" guess was wrong); ~85.6% of tiles are STATIC
  WALLS (snow-wall 45.7%, dune-wall 22.7%, ice-wall 13.8%) + 2195 snow-pine trees —
  wall-carved basin map. 61 buildings: 5 world-processors (tutorial logic decoded:
  setrule waveTimer/waveSending/mapArea, spawnwave, cutscene pan, fetch/sensor ammo
  watchers), 1 core-shard @ (129,55) EMPTY items, 55 derelict ruins (scrap-walls,
  conveyors, routers, drills). Enemy spawn overlay (135,230) — 1 point, south.
  Rules: waves=true waveTimer=FALSE (processor-gated), limitMapArea rect (90,20,70×60),
  loadout=[] (empty core), spawns = 5 groups (dagger/flare/mace), 17 MapObjectives
  (tutorial with gz.* texts), winWave=10 from preset only.
- [2026-06-08 W12-D2] Onset comparison: onset.msav is save version 11 (patches region
  AFTER content, simplified string format); first run misparsed map region → added v11
  branch (Save11.java order). Onset now parses EXACT: 512×512, 743 buildings, entities
  = sharded+malis teams, markers `{}`, custom 0. GZ is v13 (patches fmt=2 BEFORE content,
  0 assets). Both share identical content header (10 types, 446 blocks) and tail
  structure; our port's Save11/Save13 classes match Java order — loader OK.
- [2026-06-08 W12-D2] Verified all 24 distinct content names used by GZ exist in our
  port's content/blocks.ts (content registry not the issue). Checked port launch path
  dialogs-campaign.ts L1176-1248 (read-only) — flags for A7: passes
  `mode: Gamemode.survival` to startGame (Java campaign launch applies NO gamemode —
  if startGame force-applies survival, waveTimer=false would be overridden → tutorial
  breaks); camera viewpos handling + Logic.play wavetime=waveSpacing*2=14400 need audit.
- [2026-06-08 W12-D2] Wrote final report `agent-ctx/W12-D2.md` (+ evidence files
  W12-D2-groundZero-full.txt, W12-D2-onset-summary.txt, W12-D2-rules-raw.txt). DONE.
