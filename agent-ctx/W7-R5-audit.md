# W7-R5 — Global 1:1 Completeness Audit (READ-ONLY)

Date: wave 7, task R5. Auditor: read-only sub-agent (no source files edited).
Scope: `/home/z/my-project/src/game/**` (97 TS files, **86,134 LOC** — arc 28 / 17,962 LOC,
platform+boot+core 4 / 620 LOC, mindustry 65 / ~67,550 LOC) vs Java reference
`/home/z/mindustry-ref/mindustry/core/src/mindustry/**` (**713 files, 168,547 LOC**) + arc engine.

---

## 1. Executive Summary

**The user's suspicion is partially right but overstated.** The port is *not* "lots of files
half-converted": the files that exist are, on average, high-fidelity (headers document exact
Java line references; wave reports contain byte-exact verification). The real gap is
**entire subsystems that were never started** (editor, mods, multiplayer protocol,
schematics, campaign, weather runtime, fog, fires/puddles, unit physics/payloads, block
config UI), plus a documented tail of ~63 gameplay blocks without real behavior.

### Counts

| Metric | Value |
|---|---|
| TS game files audited | 97 (arc 28, platform/boot/core 4, mindustry 65) |
| **COMPLETE** (≥85% 1:1, only documented minor deviations) | **62 (64%)** |
| **PARTIAL** (major gaps, 40–85%) | **34 (35%)** |
| **STUB** (<40%, skeleton only) | **1 (net/net-client.ts)** |
| Whole Java modules with **0% TS counterpart** | 14 (see §4) |
| Incompleteness markers (TODO family) | 38 (30 mark real pending work, 8 are ported Java comments) |
| "not ported / no-op / omitted" markers | ~65 |
| "simplified / approximat*" markers | ~35 |
| `as any` casts (real) | 5 · `@ts-ignore`: 0 · `throw not implemented`: 0 |
| Block behavior coverage | ~182 of ~245 behavior-relevant blocks have real Buildings (**74%**); 54 documented unported + 9 approximated |
| Volume vs Java gameplay core* | ~67.5k TS LOC vs ~130k Java LOC ≈ **52% by volume** |

\* Java content+entities+world+logic+io+type+core+ai+input+graphics+game+audio+maps packages
(excludes editor/mod/net/server-only/service/legacy UI).

### Headline findings (details in §3–§6)

1. **Block config UI is entirely missing** (Java `BlockConfigFragment` + every block's
   `buildConfiguration()` table). Tapping a building does nothing — sorters/sources/switches/
   processors/messages can only be configured by logic, not by mouse. Biggest user-facing gap.
2. **Unit layer is the weakest gameplay layer**: single simplified AI state machine instead of
   29 `ai/types/*` controller classes; no unit-vs-unit physics push-apart; abilities are data
   no-ops; no payloads; no unit build/repair (player builds via a "core builder" instead);
   no unit commands/stances.
3. **Six whole features planned in GAME_ARCHITECTURE.md never landed**: mods (`mods/mods.ts`),
   full net protocol (W4-N — no report exists, only a 213-line proxy-test client),
   Schematics, MapEditor, Research/Planet campaign UI, `content/loadouts.ts`.
4. **Erekir content is data-complete but gameplay-thin**: heat system (9 blocks), payload
   system (20 blocks), erekir reactors (3), stack conveyors/mass driver (4) all unported.
5. **Save/map format work is excellent** (v13 byte-exact, 114 real maps verified), but the
   entity IO uses port-local classIds 254/255 → **desktop saves load with their in-flight
   units skipped**, and only save v13 is supported (no legacy Save1–12 readers).
6. Risk patterns are rare and documented; the codebase is unusually disciplined (self-reporting
   `gap()` list in apply.ts, deviation headers per file).

---

## 2. Marker Inventory (file:line, marker text)

Grep: `TODO|FIXME|XXX|HACK` (case-insensitive) — **no FIXME/XXX/HACK found**.
`properties.ts:6` matched `\uXXXX` in a comment (false positive). Full list:

### 2.1 TODO markers (38)

| # | Location | Marker text |
|---|---|---|
| 1 | core/teams.ts:105 | `//TODO temporarily no palettes for these teams (java comment).` *(ported Java comment — benign)* |
| 2 | core/state.ts:626 | `TODO remove / unnecessary?` *(ported Java comment)* |
| 3 | logic/logic.ts:1185 | `bullets not queryable (upstream TODO)` *(Java comment)* |
| 4 | world/building.ts:18 | `Not ported yet (documented no-ops / TODO): net (Call.*), Fx/Sounds,` |
| 5 | world/building.ts:385 | `TODO(Java): legacy module mess kept as-is for save compatibility` *(Java comment)* |
| 6 | world/building.ts:812 | `TODO(power blocks wave): PowerNode/BeamNode auto-linking` |
| 7 | world/building.ts:1064 | `TODO(entities wave): splash liquids + Damage.dynamicExplosion + rubble + sounds` |
| 8 | world/building.ts:1346 | `TODO(entities wave): liquid reactions (fire/steam effects + damage)` |
| 9 | world/building.ts:1658 | `TODO(Java): refactor to separate loop?` *(Java comment)* |
| 10 | world/building.ts:1785 | `TODO(logic wave): sense / senseObject / control / setProp` |
| 11 | world/block.ts:9 | `yet ported are represented by no-op hooks / null defaults and marked TODO` |
| 12 | world/block.ts:1215 | `TODO(planets wave): isOnPlanet(state.getPlanet())` |
| 13 | world/block.ts:1230 | `TODO(environment wave): instanceof Floor` |
| 14 | world/block.ts:1235 | `TODO(environment wave): instanceof OverlayFloor` |
| 15 | world/world.ts:479 | `TODO(sector wave): polygon sector-border darkness is not ported.` |
| 16 | world/world.ts:621 | `TODO(maps wave): FilterContext — applies GenerateFilters after generation.` |
| 17 | entities/bullets.ts:44 | `Fires (incend), puddles and lightning VISUAL rendering are no-op TODO` |
| 18 | entities/bullets.ts:432 | `Whether to make fire on impact (TODO: fires wave).` |
| 19 | entities/bullets.ts:540 | `Amount of fires attempted around bullet (TODO: fires wave).` |
| 20 | entities/bullets.ts:583 | `Number of individual puddles created (TODO: puddles wave).` |
| 21 | entities/bullets.ts:871 | `makeFire: TODO fires wave` |
| 22 | entities/bullets.ts:917 | `trail fade effect: TODO effects wave` |
| 23 | entities/bullets.ts:1171 | `lightning along the beam: TODO effects wave (spacing-based)` |
| 24 | entities/bullets.ts:1641 | `overdrive application: TODO logic wave` |
| 25 | entities/bullets.ts:2101 | `TODO: fires wave.` |
| 26 | entities/unit.ts:26 | `Unit-vs-unit physics collisions (push-apart) are not implemented yet … TODO entities/wave wave.` |
| 27 | entities/unit.ts:669 | `Fx.unitShieldBreak: TODO effects wave` |
| 28 | content/blocks.ts:2277 | `// TODO 5x5??` *(Java comment)* |
| 29 | content/blocks.ts:4446 | `TODO(Java): different reqs` *(Java comment)* |
| 30 | content/blocks.ts:4468 | `TODO(Java): requirements / only accept inputs` *(Java comment)* |
| 31 | content/blocks.ts:4565 | `TODO(Java): expand this list` *(Java comment)* |
| 32 | content/blocks.ts:4666 | `TODO(lead): Java-only field Block.allDatabaseTabs` |
| 33 | content/blocks.ts:4669 | `TODO(Java): move` *(Java comment)* |
| 34 | content/units.ts:173 | `Abilities (…DATA classes; behavior wave TODO)` |
| 35 | content/units.ts:727 | `building index: TODO world wave` (Weapon.findTarget) |
| 36 | content/units.ts:957 | `MissileAI shooter passthrough … TODO AI wave` |
| 37 | content/units.ts:1703 | `default commands/stances assignment: TODO RTS-AI wave (UnitCommand enum)` |
| 38 | content/statuses.ts:180,187,196,203 | `TODO(entities/Fx)` burning/blasted/shocked visuals + Trigger events |

### 2.2 "not ported / no-op / omitted" markers (~65, condensed — every distinct item)

| Location | What is not ported |
|---|---|
| graphics/minimap.ts:46,371,467 | fog-of-war shading, net player labels/pings, drawSpawns, attack indicators, objective markers |
| graphics/unitrenderer.ts:30–32 | legs/treads/payloads/mech sway (Leg sim), DrawPart arrays (RegionPart/FlarePart/…) |
| graphics/blockrenderer.ts:74–76 | TiledFloor/autotile (erekir tile-gen), FBO water animation, block lighting (Drawf.light no-op) |
| graphics/renderer.ts:37–39 | Launch/landing cutscene (LaunchAnimator), bloom, Pixelator, fog of war, weather renderers, env/space background |
| arc/scene/element.ts:11 | arc.scene.actions system (only fade tweens) |
| arc/graphics/font.ts:240 | Simplified GlyphLayout |
| ui/dialogs.ts:341 | FileChooser, TechTree (research), sector selection dialogs |
| ui/dialogs.ts:419 | KeybindDialog |
| ui/mainmenu.ts:203,235,243,245,247,248 | `notImplemented()` placeholders: **campaign, schematics, about, editor, mods** menu buttons |
| entities/bullets.ts:40,43,721,933 | homing-heals (ally query), drawBullet hooks stub, aimTile tree-homing, `mover` param |
| entities/effects.ts:38–39,894 | trailFade/airBubble/payloadDeposit/legDestroy/arcShieldBreak no-op fallbacks; BlockUnitc branch |
| world/block.ts:14,1580 | setStats()/setBars()/config UI tables; UI.roundAmount approximated |
| world/building.ts:18–19 | net (Call.*), Fx/Sounds, fog visibility, payloads, sense/logic sensors |
| world/tile.ts:15 | remote variants no-ops |
| entities/unit.ts:25,27,158,227,406,887,898,1266 | unit-vs-unit physics; payloads/abilities/building stubs; simplified AI state machine; VelComp.move solidity simplified; plans always empty |
| entities/damage.ts:22,32–34 | simplified collideLine; applySuppression/findAbsorber/findLength/collidePoint not ported |
| game/waves.ts:18,408,494 | core.commandPos attack spawns; campaign enemySpawnMultiplier |
| game/logic.ts:17–18 | weather, fog, buildAi/rtsAi, world processors, campaign sector logic |
| ai/pathfinder.ts:19,24,28,356 | unit avoidance fields; randomWaveAI targets; net.client() checks; main-thread only |
| gen/generators.ts:18–26 | no A* room paths, no BaseGenerator ruins, no sector rules |
| world/blocks/apply.ts:579–631 | **54 hard gaps** (full list in §3 note + §6) |
| content/units.ts:41,54,466,1179,4853…5873 (17×) | DrawParts on units/weapons; Movers (ShootHelix); building aim |
| content/blocks.ts:16, blocks-def.ts:14 | DrawBlock drawer trees, RegionParts, ambient sound loops (visual metadata) |
| content/planets.ts:348 | SectorPreset content entries for procedural sectors |
| audio/soundctl.ts:20–23 | lowpass pause filter; ambient block loops (no-op shell) |
| io/saveio.ts:38–40 | MapMarkers/UBJson, campaign sector info, data patches, control groups (write defaults) |
| io/entityio.ts:10–14 | fires/puddles never saved; port classIds 254/255 vs desktop 0..110 |
| input/inputhandler.ts:43 | schematic selection/flips |
| core/events.ts:14–21 | permissive structural placeholder event types |
| core/teams.ts:272–274 | BaseBuilderAI / RtsAI placeholders |

### 2.3 "simplified / approximat*" markers (~35)

Representative (all documented in file headers): turrets.ts:15 (`Predict.intercept` → aim at
current pos), turrets.ts:23 (shoot patterns — no barrel delays/firstShotDelay timing),
turrets.ts:283,1332 (instant laser bolt; erekir specialized turret approximations),
distribution.ts:337 (simplified buildBlending), production.ts:11–13 (HeatCrafter heat input
always satisfied), apply.ts:623–631 (9 approximated blocks), damage.ts:362 (collideLine),
unit.ts:882 (delta-length velocity approx), units.ts (content) `Bullets.placeholder` (real
Java field — benign), ui.ts:478 (simplified MenuRenderer), dialogs.ts:838,913 (simplified
rules editor), dialogs-info.ts:346 (simplified weapon stats), renderer.ts:464 (effect layers
approximated), blocks.ts `TODO(Java)` items, waves/generators simplifications above.

### 2.4 False-positive marker matches (excluded from counts)

`Partial<…>` TS utility types (texture.ts:30, element.ts:1039, behavior-bridge.ts:267,
dialogs-info.ts:60), `placeholder` variables in bundle formatter + MLOG printBuffer
(bundles.ts, lexecutor.ts:1130–1158 — real logic), `Bullets.placeholder` (Java parity),
audio placeholder Sound/Music objects before manifest load (graceful degradation, by design).

---

## 3. Per-File Completeness Table

Legend: **C** = COMPLETE (≥85%), **P** = PARTIAL, **S** = STUB. % = estimated 1:1 surface
coverage vs the Java counterpart(s). "Top-3 missing" lists the biggest gaps only.

### 3.1 arc engine layer (28 files)

| TS file | LOC | Java counterpart | St | % | Top-3 missing |
|---|---|---|---|---|---|
| arc/graphics/gl.ts | 269 | GL20/GL30 subset | C | 95 | depth/blend edge modes (unused) |
| arc/graphics/pixmap.ts | 498 | Pixmap | C | 90 | drawCircle/outline ops, blending modes |
| arc/graphics/camera.ts | 277 | Camera, OrthographicCamera | C | 95 | — |
| arc/graphics/texture.ts | 105 | Texture, GLTexture | C | 90 | TextureArray (skipped by design) |
| arc/graphics/color.ts | 138 | Color, Colors | C | 90 | hsl, some static names |
| arc/graphics/batch.ts | 1863 | Batch/SpriteBatch/Draw/Fill/Lines/ScissorStack | C | 90 | z-sort mode; mix/overlay blendfunc; Lines stroke caps |
| arc/graphics/math.ts | 6 | re-export shim | C | 100 | — |
| arc/graphics/shaders.ts | 326 | arc Shader + Mindustry default shader | C | 85 | DistortShader/space shaders (menu planet) |
| arc/graphics/region.ts | 200 | TextureAtlas + TextureRegion + NinePatch | C | 95 | — |
| arc/graphics/font.ts | 1031 | Font, GlyphLayout, Fonts | P | 75 | simplified GlyphLayout (no cache/layout trees); no distance-field; glyph stroking approximated |
| arc/util/properties.ts | 169 | PropertiesUtils | C | 95 | — |
| arc/util/io.ts | 192 | Reads/Writes/Streams/CRC | C | 95 | — |
| arc/util/time.ts | 192 | Time, Rand | C | 95 | — |
| arc/util/noise.ts | 1215 | Simplex/Noise/Ridged | C | 95 | — |
| arc/util/math.ts | 198 | Mathf, Vec2, Rect, Circle, Scl | C | 85 | Vec3/Mat/Angles split across files; some Mathf fns |
| arc/util/inflate.ts | 222 | java inflate (pouch) | C | 95 | — |
| arc/util/deflate.ts | 38 | java deflate | C | 95 | — |
| arc/util/struct.ts | 72 | Seq/Structs/Bits/GridBits/Queue | P | 65 | most arc struct helpers (usage-covered only) |
| arc/files/fi.ts | 483 | Fi, Files | C | 90 | — |
| arc/settings.ts | 203 | Settings | C | 90 | data-dir migration, appType keys |
| arc/audio/audio.ts | 740 | Audio, Sound, Music, buses | C | 85 | per-bus filters (lowpass), bus pause; placeholder sounds pre-manifest |
| arc/scene/table.ts | 1517 | Table + Cell | C | 90 | some layout corner cases |
| arc/scene/dialog.ts | 421 | Dialog, BaseDialog | C | 90 | — |
| arc/scene/element.ts | 1353 | Element, Group, actions | P | 80 | **actions system not ported**; touch focus edge cases |
| arc/scene/scene.ts | 620 | Scene | C | 90 | keyboard focus traversal |
| arc/scene/drawable.ts | 400 | Drawables | C | 85 | — |
| arc/scene/widgets.ts | 3051 | widgets subset | P | 80 | TextArea, Tooltip (partial), Tree, Slider styling nuances |
| arc/input/input.ts | 763 | Input, KeyCode | C | 85 | key rebinding (Binding system is mindustry-side, missing) |

### 3.2 platform / boot (4 files)

| TS file | LOC | Java counterpart | St | % | Top-3 missing |
|---|---|---|---|---|---|
| platform/webapp.ts | 234 | ApplicationCore/WebApplication loop | C | 95 | — |
| platform/graphics.ts | 104 | Graphics | C | 95 | — |
| boot/launcher.ts | 211 | ClientLauncher boot | C | 90 | LoadRenderer-style boot screen in-canvas |
| core.ts | 71 | Core statics | C | 95 | — |

### 3.3 mindustry layer (71 files)

| TS file | LOC | Java counterpart | St | % | Top-3 missing |
|---|---|---|---|---|---|
| core/content.ts | 102 | ctype/*, ContentLoader | C | 90 | loadColors (table-backed instead) |
| core/state.ts | 1853 | GameState, GameRules, SpawnGroup, Gamemode, CampaignRules-lite | C | 90 | bannedBlocks; full CampaignRules/Universe |
| core/teams.ts | 571 | Teams, Team | C | 85 | BaseBuilderAI/RtsAI (placeholder no-ops) |
| core/events.ts | 579 | EventType | C | 85 | some payloads are loose Ref structs |
| core/vars.ts | 377 | Vars, Platform, PlayerComp subset | P | 75 | Player is a subset (no team/name sync, no admin); Version minimal |
| core/bundles.ts | 247 | I18NBundle | C | 95 | — |
| core/game.ts | 256 | Control subset + Logic.play/reset composition | P | 60 | saves management, input full wiring, tooltips, modifyBan; only startGame/quit flow |
| content/items.ts | 157 | Items.java + Item | C | 100 | — (verified vs Java) |
| content/liquids.ts | 105 | Liquids.java + Liquid | C | 100 | — |
| content/statuses.ts | 210 | StatusEffects.java | C | 90 | burning/blasted/shocked Fx no-ops; Trigger events |
| content/weathers.ts | 121 | Weathers.java | P | 55 | data only — **no WeatherState runtime/renderer** |
| content/blocks.ts | 4866 | Blocks.java (446 entries, exact order) | C | 85 | drawer trees/RegionParts/ambient loops (visual metadata only) |
| content/blocks-def.ts | 2992 | block family stat carriers | C | 85 | some Java-only fields (allDatabaseTabs); visual metadata |
| content/units.ts | 6251 | UnitTypes.java + Weapon + abilities (verified 586 assignments) | C | 85 | DrawParts (17 sites); Movers; abilities no-op; commands/stances |
| content/planets.ts | 413 | Planets + SectorPresets | P | 70 | planet meshes/grids (g3d); SectorPreset content entries |
| content/techtree.ts | 1666 | Serpulo/ErekirTechTree | P | 55 | data only — no TechNode runtime, unlock state, research UI |
| **content/loadouts.ts** | — | Loadouts.java | **MISSING** | 0 | planned in arch doc; never created (needs Schematics) |
| type/types.ts | 1040 | Item/Liquid/StatusEffect/Weather/Planet/SectorPreset types | C | 85 | ItemSeq; some Liquid helpers |
| world/world.ts | 623 | World, WorldContext | P | 70 | generate()/sector loading; GenerateFilters; sector-border darkness |
| world/tile.ts | 1059 | Tile, Tiles, packing, Edges, Geometry | C | 90 | remote variants (net) |
| world/block.ts | 1599 | Block + world/meta enums | C | 85 | setStats/setBars/**config UI tables**; isOnPlanet |
| world/building.ts | 1815 | gen.Building (BuildingComp merge) | C | 85 | Call.* net remotes; sense/control logic hooks; splash liquids/explosion rubble |
| world/power.ts | 511 | PowerGraph, PowerModule | C | 90 | — |
| world/blocks/distribution.ts | 1748 | Conveyor/Router/Junction/Sorter/Overflow/ItemBridge/Duct/liquid conduits | P | 70 | **StackConveyor (3), MassDriver**; duct-bridge link visuals; simplified buildBlending |
| world/blocks/production.ts | 809 | Drill/GenericCrafter/AttributeCrafter/Pump/SolidPump/Separator/WallCrafter | P | 75 | **HeatCrafter heat input (5 crafters approximated)**; BeamDrill range scan; BurstDrill warmup |
| world/blocks/powerblocks.ts | 734 | PowerNode/BeamNode/Battery/Generators/Thermal/Solar/RTG/Nuclear | P | 75 | **PowerDiode**; erekir heaters (heat output); ImpactReactor warmup |
| world/blocks/defense.ts | 556 | Wall/Door/MendProjector/OverdriveProjector/RepairTower/RepairTurret | P | 65 | **ForceProjector, BaseShield (3), ShockMine, ShockwaveTower**; wall lightning deflection |
| world/blocks/storage.ts | 414 | CoreBlock/StorageBlock/Unloader | C | 90 | launch pads (campaign) |
| world/blocks/units.ts | 343 | UnitFactory/Reconstructor | P | 60 | payload production model (spawn-at-edge approximation); **UnitAssembler (4)**; Constructor (2) |
| world/blocks/turrets.ts | 1487 | BaseTurret/ReloadTurret/Turret/ItemTurret/PowerTurret/LaserTurret/LiquidTurret | P | 75 | **PointDefense (segment), BuildTurret**; Predict.intercept approx; shoot-pattern timing (barrel delays); continuous-beam bookkeeping (sublimate/lustre); TractorBeam simplif. |
| world/blocks/logicblocks.ts | 814 | LogicBlock/LogicDisplay/MemoryBlock/MessageBlock/SwitchBlock | P | 70 | **LogicDisplay rendering (queue built, never drawn)**; Canvas (2); processor UI editor |
| world/blocks/apply.ts | 779 | behavior attach layer (port-specific) | C | 100 | (glue itself complete — 58 attach sites, ~182 blocks; see gaps in families) |
| world/blocks/behavior-bridge.ts | 364 | port-specific wave bridge | C | 95 | — |
| entities/groups.ts | 271 | gen.Groups + Units query subset | P | 65 | quadtree index (linear scans); Units.java helpers subset; no per-team counts |
| entities/unit.ts | 1402 | gen.Unit (UnitComp+comps merge) | P | 55 | **physics push-apart; payloads/abilities/building; real AI controllers; commands/stances** |
| entities/bullets.ts | 2585 | bullet types + BulletComp + Bullets.java + Damage subset | C | 80 | homing-heal; Movers; fires/puddles/lightning visuals; drawBullet in unitrenderer only partially |
| entities/effects.ts | 3813 | Effect + Fx (~190 effects) + Drawf/Pal | C | 85 | 5 no-op fallback effects (Trail etc.); no light renderer |
| entities/damage.ts | 528 | Damage + Lightning | P | 75 | applySuppression; findAbsorber; pierce caps in collideLine |
| game/waves.ts | 656 | WaveSpawner + Waves + SpawnGroup | C | 90 | attack-mode commandPos spawns |
| game/logic.ts | 303 | core.Logic | P | 70 | weather/fog ticks; RTS AI; world processors; campaign |
| ai/pathfinder.ts | 859 | Pathfinder | P | 75 | avoidance fields; randomWaveAI; worker-thread budget model |
| gen/generators.ts | 609 | BasicGenerator/SimplexGenerator/Serpulo+ErekirPlanetGenerator | P | 45 | 3D planet projection; A* room paths; BaseGenerator ruins; sector rules |
| io/saveio.ts | 1352 | SaveIO/SaveVersion/Save13 | C | 90 | legacy Save1–12 readers; real markers/patches |
| io/mapio.ts | 590 | MapIO | C | 90 | preview via lightweight parser (equivalent pixels) |
| io/typeio.ts | 382 | TypeIO | C | 85 | — |
| io/entityio.ts | 181 | gen.EntityMapping analog | P | 70 | **desktop classIds unmapped → desktop-save units skipped on load**; no fires/puddles |
| maps/maps.ts | 518 | Maps, Map | C | 85 | MapEditor hooks, publishing |
| logic/logic.ts | 2505 | LogicOp/ConditionOp/LVar/LAccess/enums/GlobalVars | C | 90 | logic.ttf real metrics (placeholder values) |
| logic/lparser.ts | 732 | LParser + LAssembler | C | 95 | — (plus documented infix superset) |
| logic/lexecutor.ts | 3270 | LExecutor + LStatements (52+53 classes) | C | 90 | display draw replay; createWeather env noop |
| audio/soundctl.ts | 360 | SoundControl | P | 70 | ambient block loops; lowpass pause; dark/boss music subsets |
| **net/net-client.ts** | 213 | Net + ArcNetProvider + Packets + NetworkIO | **S** | **10** | **everything**: Mindustry packet framing, connect/join flow, world snapshot, chat sync — only a proxy WS test client |
| input/inputhandler.ts | 1474 | InputHandler + DesktopInput + Placement + ConstructBlock + BuildPlan | P | 60 | **schematics select/copy/paste; unit control (command mode basic only); BlockConfigFragment hookup; MobileInput; keybinds**; player = core builder (no builder units) |
| graphics/renderer.ts | 610 | core.Renderer | P | 70 | weather/fog/bloom/pixelator/cutscene; Draw.sort; env space bg |
| graphics/blockrenderer.ts | 1639 | BlockRenderer + FloorRenderer | C | 85 | TiledFloor/autotile; water animation; lighting |
| graphics/unitrenderer.ts | 539 | UnitType.draw/Weapon.draw/BulletComp.draw equivalents | P | 60 | **DrawParts (legs/treads/mech/weapon parts)**; payloads; single health bar |
| graphics/minimap.ts | 579 | MinimapRenderer + ui.Minimap | C | 85 | fog shading; labels/pings; markers |
| graphics/layer.ts | 332 | Layer | C | 95 | — |
| ui/ui.ts | 586 | UI.java core + fragments glue | P | 65 | config fragments; console; player list; hints |
| ui/mainmenu.ts | 374 | MenuFragment/MainMenu layout | C | 90 | 5 notImplemented buttons (campaign/schematics/about/editor/mods) |
| ui/menubg.ts | 773 | MenuRenderer | P | 70 | simplified terrain generation vs Java biome pipeline |
| ui/dialogs.ts | 1745 | 9 dialogs (Settings+Language+CustomGame/MapList/MapPlay+Load+Save+Paused+GameOver+Join) | P | 65 | **simplified rules editor (CustomRulesDialog subset)**; no editor/schematic/research/planet/mods/keybinds/about/host dialogs |
| ui/dialogs-info.ts | 729 | DatabaseDialog + ContentInfoDialog | P | 75 | Stats/StatValue framework (plain rows); displayExtra; mod info |
| ui/hud.ts | 1046 | HudFragment + PlacementFragment + ChatFragment + CoreItemsDisplay | P | 65 | **BlockConfigFragment (none)**; Hints; console; performance overlay; minimap markers |
| ui/styles.ts | 481 | Styles | P | 75 | some styles missing (checked against usage) |
| ui/icons.ts | 1453 | Icon/Iconc/Fonts.getGlyph | C | 90 | — |

**§3.3 subtotals: 34 C · 30 P · 1 S · 1 MISSING (loadouts.ts) of 66 planned mindustry files.**
**Grand totals (97 files): 62 C · 34 P · 1 S — plus 14 whole missing modules (§4).**

> Note on block coverage inside the "world/blocks" family: `apply.ts` self-reports
> **54 blocks with no behavior** (plastanium/surge conveyors, surge router, mass driver,
> impact/flux/neoplasia reactors, diode, 3 heat redirectors, 6 heat producers,
> force/shield projectors ×3, shielded-wall, shock-mine, shockwave-tower, radar, segment,
> build-tower, 4 assemblers, 10 payload blocks, payload source/void, 2 constructors,
> 2 cargo blocks, 2 canvases, 4 campaign launch blocks, 2 incinerators) and
> **9 approximations** (blast-door, duct-bridge, 2 plasma bores, sublimate, lustre,
> parallax, duct-unloader, regen-projector).

---

## 4. Java Modules With NO or THIN TS Counterpart

Ordered by gameplay/user impact. "Java LOC" = mindustry core package size.

| # | Java module | Files/LOC | TS state | Impact |
|---|---|---|---|---|
| 1 | `ui/fragments/BlockConfigFragment.java` + all `Block.buildConfiguration()` tables | 1 + spread | **NONE** | Critical: no way to configure buildings by mouse (sorter item, source item/liquid, switch, message, logic code editor, turret ammo view, power links UI) |
| 2 | `ai/types/*` (AIController, FlyingAI, GroundAI, SuicideAI, MinerAI, DefenderAI, CargoAI, MissileAI, RepairAI, BuilderAI, FormationAI, LogicAI, RtsAI, BaseBuilderAI…) + `ai/UnitCommand/UnitStance` | 29 files / 6,942 LOC | **THIN** (simplified 5-state machine in unit.ts; LogicAI partial in lexecutor) | Enemy/unit behavior fidelity; wave difficulty; RTS commands |
| 3 | `entities/comp/PhysicsComp` + `async/PhysicsProcess` + `EntityCollisions` | 4+ files | **NONE** (no unit push-apart; bullets do own collision) | Unit clumping/overlap; naval ramming |
| 4 | `entities/Fires`, `Puddles`, `comp/{FireComp,PuddleComp}`, `Trail` | ~6 files | **NONE** (bullets carry the data fields; deposit no-ops) | Incendiary weapons, slag/oil puddles, cyerce/oxynoe mechanics |
| 5 | `world/blocks/payloads/*` (10) + UnitAssembler + Constructor + cargo | ~16 files | **NONE** (gap list) | Erekir unit progression; endgame serpulo blocks |
| 6 | `world/blocks/heat/*` (8) + HeatConsumer model | 8 files | **NONE** (heat crafters approximated as always-satisfied) | Whole erekir heat economy |
| 7 | `game/Schematic` + `Schematics` + `io/SchematicIO` + `ui/dialogs/SchematicsDialog` + input copy/paste + `content/Loadouts` | ~6 files | **NONE** | Core UX feature (copy builds, import/export schematics) |
| 8 | `editor/*` (MapEditor, MapEditorDialog, EditorTool×N, DrawOperation, MapView, WaveGraph, MapObjectivesDialog, EditorRenderer…) | 28 files / 8,386 LOC | **NONE** (menu button = notImplemented) | Map editor (arch doc promised "basic") |
| 9 | `mod/*` (Mods, ModContentParser, browser) | 24 files / 5,813 LOC | **NONE** (arch doc planned `mods/mods.ts`) | Resource/JS mods |
| 10 | `net/*` real protocol (Net, Packets ~50, NetworkIO, ArcNetProvider) + `net/net-core` | 15 files / 3,247 LOC (+ netcore) | **STUB** (net-client.ts proxy test only) | Multiplayer (proxy service itself exists) |
| 11 | Campaign: `ui/dialogs/{PlanetDialog,ResearchDialog,SectorSelectDialog,LaunchLoadoutDialog,LoadoutDialog}` + `game/{Universe,SectorInfo,CampaignRules,CampaignStats,Objectives,MapObjectives}` + `g3d` planet rendering + `type/Sector` | ~15 files / ~8k LOC | **NONE** (techtree data + planet data only; menu button = notImplemented) | The entire campaign/planet mode |
| 12 | Weather runtime: `type/weather/*` update loops + WeatherState + weather renderer (`graphics` + `core.Logic.weather`) | ~4 files | **DATA ONLY** (classes exist, never ticked/drawn; logic createWeather noop) | Rain/snow/sandstorm visuals + status application |
| 13 | `game/FogControl` + fog renderer + `radar` block | ~3 files | **NONE** | Fog of war (rules.fog) |
| 14 | `input/MobileInput` + `input/Binding` + `ui/dialogs/KeybindDialog` | 3 files / 2,235 LOC | **NONE** (DesktopInput only, hardcoded keys) | Touch support; key rebinding |
| 15 | `world/blocks/defense/turrets` specials (PointDefenseTurret `segment`, TractorBeam full model, ContinuousTurret bookkeeping) + `BuildTurret` | 4 files | **THIN** (approximations) | Erekir defense fidelity |
| 16 | `io/versions/Save1..Save12` | 12 files | **NONE** (only v13 read/write) | Loading old saves |
| 17 | `maps/filters/*` (GenerateFilters) + `maps/planet` full generators + `maps/SectorDamage` | ~20 files | **THIN** (generators.ts simplified; filters TODO world.ts:621) | Custom-game map filters; procedural sector fidelity |
| 18 | `entities/part/*` (DrawPart: RegionPart, FlarePart, HoverPart, ShapePart) + Leg simulation | ~8 files | **NONE** (unitrenderer fixed-function subset) | Unit visual fidelity (~40 units look plain) |
| 19 | `graphics/{LightRenderer, ParticleRenderer, Voronoi, Pixelator, LaunchAnimator}` + g3d | 5+ files | **NONE/THIN** (Drawf.light no-op) | Lighting, launch cutscene, bloom |
| 20 | `service/*`, `net/Administration` (server), steam | — | N/A (out of scope for web) | — |

---

## 5. Risky-Pattern Inventory

### 5.1 `as any` — 5 real occurrences (0.006% of LOC — excellent)

| Location | Code | Risk |
|---|---|---|
| core/content.ts:30 | `(globalThis as any).__mindustryBundle` | low — bundle hook; guarded |
| core/content.ts:31 | `(this as any).name` ×2 | low — localizedName fallback |
| entities/effects.ts:3789 | `fx.at(x, y, rotation ?? 0, c as any)` | low — color param shape |
| audio/soundctl.ts:211 | `(state as any).enemies` | **medium** — if `State` lacks `enemies`, `chance(NaN)` is silently false → ambient sound never plays; should use the typed field |

### 5.2 `@ts-ignore` / `@ts-expect-error` / `throw new Error('not implemented')`

**Zero occurrences.** Notable — incompleteness is expressed via documented no-ops, not crashes.

### 5.3 Empty / no-op method bodies (sampled)

All sampled empty bodies are *intentional, documented* no-op hooks (port convention):
`Building.tapped() {}` (building.ts:858), `Building.senseable` fields, event payload classes
(events.ts — 30+ `class XEvent {}` placeholders), `fallbackControl` no-ops (core/game.ts:49–55),
`createWeather: () => {}` env noop (logic/logic.ts:2472), audio placeholder Sound/Music
(audio.ts:686,711). The **behavioral risk** is silence (feature missing) rather than crashes.
Notable offenders to fix next wave:
- `world/building.ts` collide()/handleDamage no-op overridden elsewhere; splash-liquid path missing
- `content/units.ts` ability `update()` no-ops (ShieldRegenField/ForceField etc. — units with
  shields/regen behave as if they had none)
- `logic/logic.ts:2472` `createWeather` noop → `weather` instruction + rules weather do nothing

### 5.4 Other runtime risks

| Risk | Location | Detail |
|---|---|---|
| **Perf: linear spatial queries** | entities/groups.ts:128–146 | O(n) scans per query per frame (turret targeting, bullets, AI). Java uses per-team quadtrees. Fine ≤ ~100 units; late waves (200+) may drop frames |
| **Perf: main-thread pathfinder** | ai/pathfinder.ts:13–16 | synchronous full refresh ≤1/30 ticks; OK ≤200×200, worse above |
| **Menu dead buttons** | ui/mainmenu.ts:203 | campaign/schematics/about/editor/mods show fake "loading..." toast — looks like a bug to users |
| **Desktop-save units dropped** | io/entityio.ts:26–30 | classIds 254/255 only; desktop saves' units (ids 0..~110) skipped on load |
| **State mutation via debug hook** | boot/launcher.ts:210 | `globalThis.__game` — dev only, ship-risk low |
| tsc verification | sandbox | `bunx tsc --noEmit` could not be completed in this sandbox (timeout); all wave reports claim clean for their files; W3-M2's earlier `Groups.count()` TS2393 duplicate is RESOLVED (two classes now) |

---

## 6. Prioritized Top-20 Backlog (seeds the next wave)

Effort: S = one agent session · M = 1–2 sessions · L = 3+ sessions / split required.

| # | Gap | Affected TS files | Java reference | Ef | Suggested task split |
|---|---|---|---|---|---|
| 1 | **Block config UI** (tap-to-configure: item/liquid pickers, sorters, switches, messages, power links, turret ammo, logic editor textarea) | new `ui/blockconfig.ts` + hud.ts hookup + per-family `buildConfiguration` in world/blocks/* | ui/fragments/BlockConfigFragment.java, ItemSelection.java, world/blocks/* buildConfiguration | M | (a) fragment + generic item/liquid table; (b) per-family tables (config types already registered via `block.config()`); (c) logic code editor (TextArea + LParser) |
| 2 | **Real unit AI controllers** (FlyingAI/GroundAI/SuicideAI/MinerAI/DefenderAI/CargoAI/MissileAI/RepairAI/BuilderAI + commands/stances) | entities/unit.ts (replace state machine), content/units.ts (aiControllerName), new ai/types.ts | ai/types/*.java (29 files) | L | (a) AIController base + FlyingAI + GroundAI; (b) SuicideAI/MissileAI/MinerAI; (c) Defender/Repair/Builder/Cargo; (d) UnitCommand/UnitStance + command-mode input |
| 3 | **Unit physics** (push-apart, unit-build soft collisions, crush damage) | entities/unit.ts, entities/groups.ts | async/PhysicsProcess.java, EntityCollisions.java, PhysicsComp | M | single task; integrate into logic.update order exactly like Java |
| 4 | **Fires + Puddles + Trail** (incend, slag/oil puddle damage+statuses, extinguish, rain interplay) | new entities/fires.ts, entities/puddles.ts; bullets.ts hooks (fields already exist); damage.ts | entities/{Fires,Puddles,comp/FireComp,comp/PuddleComp,Trail}.java | M | (a) Puddle grid + deposit/damage; (b) Fire spread/burnout; (c) wire bullet hooks + save IO (entityio) |
| 5 | **Payload system** (payload conveyor/router/loader/unloader/deconstructor/mass driver + UnitAssembler + Constructor + unit cargo) | world/blocks/units.ts, new world/blocks/payloads.ts, entities/unit.ts (payload carry), apply.ts | world/blocks/payloads/*.java, world/blocks/units/UnitAssembler.java | L | (a) Payload payload-type + carry on units/buildings; (b) transport blocks; (c) assemblers/constructors + cargo |
| 6 | **Erekir heat system** (HeatConductor/HeatProducer/HeatConsumer, 9 blocks + fix 5 approximated crafters) | new world/blocks/heat.ts, production.ts, apply.ts | world/blocks/heat/*.java, HeatConsumer.java | M | single task (small, self-contained graph like power) |
| 7 | **Missing transport/reactor blocks**: StackConveyor×3 + StackRouter, MassDriver, PowerDiode, ImpactReactor, VariableReactor(flux), HeaterGenerator(neoplasia) | distribution.ts, powerblocks.ts, apply.ts | world/blocks/distribution/{StackConveyor,StackRouter,MassDriver}.java, power/{PowerDiode,ImpactReactor,VariableReactor}.java, production/HeaterGenerator.java | M | (a) stack conveyor family; (b) mass driver; (c) diode + reactors |
| 8 | **Missing defense blocks**: ForceProjector, BaseShield×2, ShieldWall, ShockMine, ShockwaveTower, PointDefense(segment), BuildTurret, Radar | defense.ts, turrets.ts, apply.ts | world/blocks/defense/* | M | (a) shield projectors + wall; (b) mine + shockwave; (c) point defense/build turret (+radar after fog) |
| 9 | **Schematics** (Schematic data + placement/copy/paste in input + SchematicsDialog + import/export + Loadouts) | new game/schematics.ts, inputhandler.ts, ui/dialogs.ts, new content/loadouts.ts | game/{Schematic,Schematics}.java, io/SchematicIO.java, ui/dialogs/SchematicsDialog.java, content/Loadouts.java | L | (a) Schematic parse/serialize + place; (b) input select-copy; (c) dialog + tags |
| 10 | **Weather runtime** (WeatherState spawn/tick, particle + rain renderers, sound loops, rules.weather + logic createWeather) | weathers.ts (extend), new graphics/weather.ts, game/logic.ts, logic/logic.ts env | type/weather/*.java, graphics/ParticleRenderer.java, WeatherState (game) | S | single task (data classes already exist) |
| 11 | **Logic display rendering** (replay DisplayCmd queue into a Pixmap/texture per display; CanvasBlock) | logicblocks.ts (queue exists), new graphics/displayrender.ts, blockrenderer/layer hookup | world/blocks/logic/LogicDisplay.java (renderer side) | S | single task; also un-gap canvas/large-canvas |
| 12 | **Campaign/planet mode** (PlanetDialog + sector grid + Universe + SectorInfo + ResearchDialog + unlock persistence + g3d planet) | new ui/planet.ts, ui/research.ts, game/universe.ts, techtree.ts (runtime), content/planets.ts | ui/dialogs/PlanetDialog.java, ResearchDialog.java, game/Universe.java, SectorInfo.java, g3d/** | L | (a) Universe + Sector state + saves; (b) ResearchDialog + unlocks; (c) PlanetDialog + 3D planet (or pre-rendered sector images); (d) sector capture rules + launch flow |
| 13 | **Map editor** (MapEditor core + dialog + tools + draw ops + resize + generate dialog + wave graph) | new editor/*.ts, ui hookup | editor/* (28 files) | L | (a) MapEditor model + EditorTile + ops/undo; (b) MapView + tools UI; (c) MapGenerateDialog + WaveGraph + save/play integration |
| 14 | **Multiplayer protocol** (packet registry/framing, connect/join handshake, world snapshot receive, chat/sync) | net/net-client.ts (extend), new net/packets.ts, core/vars Player | net/*.java + netcore (Packet/Packets/NetworkIO) | L | (a) packet IO layer + ping/serverinfo; (b) join handshake + ConnectPacket/WorldStream; (c) call remotes mapping (Building Call.* hooks already stubbed) |
| 15 | **Fog of war** (FogControl + tile visibility + renderer + radar block + minimap shading) | new game/fog.ts, graphics/renderer.ts, minimap.ts | game/FogControl.java, radar block | M | (a) visibility data; (b) renderer + minimap; (c) radar block |
| 16 | **Save compat hardening**: map desktop entity classIds (per UnitType, from classids.properties) so desktop saves keep units; legacy Save1–12 read support | io/entityio.ts, io/saveio.ts | gen classids.properties, io/versions/* | M | (a) classId table + per-type readers; (b) legacy version readers (read-only) |
| 17 | **Map generation fidelity** (SerpuloPlanetGenerator 3D→2D projection, ErekirPlanetGenerator, BaseGenerator ruins, A* room paths, GenerateFilters pipeline) | gen/generators.ts, world/world.ts:621 | maps/planet/*.java, maps/generators/*.java, maps/filters/* | M | (a) projection + rooms parity; (b) filters pipeline (map rules tags already parse); (c) ruins/derelicts |
| 18 | **DrawParts unit rendering** (RegionPart/FlarePart/HoverPart/ShapePart + legs/treads/mech sway + payload draw) | content/units.ts (data exists in 17 marked sites), graphics/unitrenderer.ts | entities/part/*.java, UnitType.draw, LegsComp | L | (a) part data extraction (units.ts markers); (b) part renderer + progress mirrors; (c) leg/tread animation states |
| 19 | **MobileInput + keybinds** (Binding map + KeybindDialog + touch input) | arc/input, inputhandler.ts, new ui/keybinds.ts | input/{Binding,MobileInput}.java, ui/dialogs/KeybindDialog.java | M | (a) Binding registry + settings persistence; (b) KeybindDialog; (c) MobileInput (or explicitly descope) |
| 20 | **Mods system** (zip import → IndexedDB, sprite/bundle/sound override, JSON content, JS worker sandbox) — arch doc §mods | new mods/mods.ts, boot/launcher.ts hook, mainmenu.ts button | mod/Mods.java, ModContentParser.java | L | (a) zip load + override pipeline; (b) JSON content parser; (c) JS mod sandbox; (d) ModsDialog UI |

**Sequencing recommendation:** Wave A = #1 (config UI) + #10 (weather) + #11 (logic display) +
#6 (heat) — small, user-visible, unblock each other's UI patterns. Wave B = #2+#3 (unit AI +
physics, one agent), #4 (fires/puddles), #5 (payloads), #7+#8 (block gaps). Wave C = #9, #12,
#13, #14, #16. Wave D = #15, #17–#20.

---

## 7. Method & Confidence Notes

- Marker scan: ripgrep over `src/game/**/*.ts` for the requested patterns (case-insensitive),
  with manual triage of false positives (§2.4).
- Per-file scoring: header deviation docs (every file carries a SOURCES/DEVIATIONS header),
  LOC ratios vs the mapped Java files (per GAME_ARCHITECTURE.md + headers), export-surface
  spot checks, and cross-reference with the 23 wave reports in agent-ctx/ (W1–W6).
- Java package inventory: `find`/`wc` over the reference checkout (v159.7 @ c9686eb5).
- `bunx tsc --noEmit` could not complete in this sandbox (resource timeout) — flagged in §5.4.
- No source files were modified. (agent-ctx/ report file is the only artifact written.)
