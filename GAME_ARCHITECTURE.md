# Mindustry Web Port — Architecture & Agent Guide (v159.7 / c9686eb5)

This document is the SINGLE SOURCE OF TRUTH for all agents working on this port.
Source of truth for game logic: Java sources at `/home/z/mindustry-ref/mindustry/core/src/mindustry/**`
Engine reference: `/home/z/mindustry-ref/arc/arc-core/src/arc/**` (Arc engine).
Original assets (already deployed): `/home/z/my-project/public/assets/**` (extracted from official v159.7 release JAR + repo).

## Goal
A source-level, semantic port of Mindustry v159.7 to run in the browser (this Next.js app, page `/`), with:
real original assets (atlas/sounds/music/fonts/maps/bundles), faithful UI (1:1), playable singleplayer core
systems, original-format saves/maps, MLOG logic processor, TCP reverse proxy for multiplayer, resource/JS mods.
No JVM, no bytecode transpilers — handwritten TypeScript + WebGL2 + Web Audio + IndexedDB.

## Hard Rules
1. TypeScript strict, ES modules, NO new external dependencies (only what exists in package.json).
2. All game code lives in `src/game/**`. It must import NOTHING from Next.js except types; it is plain browser TS.
   Entry: `src/game/boot/launcher.ts` exports `bootGame(canvas: HTMLCanvasElement): Promise<void>`.
3. Rendering: WebGL2 via our own batch. Text: glyph-cache Font (FontFace from original `font.woff`). No DOM UI for the game (canvas-only UI, like the original). No Tailwind inside game code.
4. Port semantics 1:1 from Java sources. Keep method names camelCase; keep class names. Where a Java API is `static`, mirror it as exported functions or static methods.
5. Collections mapping (use TS natives, keep arc-like helpers):
   - `Seq<T>` → `T[]` (+ helpers in `arc/util/struct.ts`)
   - `ObjectMap<K,V>` / `OrderedMap` → `Map<K,V>`; `ObjectSet<T>` → `Set<T>`; `IntMap<V>` → `Map<number,V>`
   - `Seq.with(...)`, `List.of` → `arr()` helper in struct.ts
6. Numbers: Java `int/long` → `number` (use `|0`/`Math.imul` where 32-bit semantics matter — e.g. hashing, pack). Java `byte` → number (0-255 when read unsigned).
7. No `any` unless unavoidable (external APIs). Lint must pass: `bun run lint`.
8. NEVER use `alert/confirm/prompt`. Logging via our `Log` (console with tag).
9. All async APIs: `async/await` or Promises. The boot loader shows real progress.
10. Do NOT edit files outside your assigned list (except adding clearly-marked TODO exports). If you need a missing util, implement it in your own file or use existing shared utils.

## The arc Layer (`src/game/arc/**`) — ported engine
| Module | Files | Port from (Java) | Notes |
|---|---|---|---|
| math | `arc/util/math.ts` | arc/math/geom/*, arc/util/Mathf, Scl | Vec2, Rect, Circle, Mathf, Angles, Scl, Geometry |
| structs | `arc/util/struct.ts` | arc/struct/* | helpers over natives, Bits, GridBits, Queue |
| time | `arc/util/time.ts` | arc/util/Time, Rand, noise | Time.delta/fps, Rand (Java Random port), Simplex/Noise |
| io | `arc/util/io.ts` | arc/util/io/Reads,Writes,Streams,CRC | DataView-based Reads/Writes, java UTF strings, CRC32 |
| deflate | `arc/util/deflate.ts` | java.util.zip semantics | `deflate(bytes):Promise<Uint8Array>` (zlib, level -1/6), `inflate(bytes):Promise<Uint8Array>` via CompressionStream + validation; throw on bad stream |
| properties | `arc/util/properties.ts` | arc/util/io/PropertiesUtils | .properties parser incl. unicode escapes |
| color | `arc/graphics/color.ts` | arc/graphics/Color, Colors | packed int rgba (0xaarrggbb), Color.hsv etc. Colors map |
| files | `arc/files/fi.ts` | arc/files/Fi, Files | Fi class: `internal` = fetch(/assets/...), `local` = IndexedDB-backed; async read/write bytes/string |
| settings | `arc/settings.ts` | arc/util/Settings | localStorage-backed (simple, sync) with defaults; key APIs getBool/putBool etc |
| gl | `arc/graphics/gl.ts` | arc/graphics/GL20/GL30 (subset) | WebGL2 wrapper: createShader/Program, VAO, FBO, uniforms, blend, scissor, viewport, clear, texture params |
| texture | `arc/graphics/texture.ts` | arc/graphics/Texture, GLTexture | Texture from ImageBitmap; filters/wraps; TextureArray skip |
| pixmap | `arc/graphics/pixmap.ts` | arc/graphics/Pixmap (subset) | Uint32 pixel buffer, fillRect, drawPixmap, toImageData; used for minimap/preview/screenshot |
| region | `arc/graphics/region.ts` | TextureAtlas.java + TextureRegion | `.aatls` parser (VERIFIED format below), AtlasRegion, TextureAtlas.find/has, NinePatch |
| camera | `arc/graphics/camera.ts` | arc/graphics/Camera, OrthographicCamera | port matrices (Mat via Float32Array) |
| batch | `arc/graphics/batch.ts` | arc/graphics/g2d/{Batch,SpriteBatch,Draw,Fill,Lines,ScissorStack} | WebGL2 sprite batch: pos(2f)+uv(2f)+color(1 packed uint32) vertex, dynamic growable buffers, flushing, `Draw.*` statics mirroring arc API |
| shaders | `arc/graphics/shaders.ts` | Mindustry core/assets/shaders/default.vert/frag + arc Shader | Shader class (compile/link/Uniforms), SpriteShader port (must handle `a_color` packed) |
| font | `arc/graphics/font.ts` | arc/graphics/g2d/Font, GlyphLayout + Mindustry Fonts.java | glyph cache texture (Packer) rasterized via OffscreenCanvas+FontFace; markup `[]` parsing incl. Mindustry colors (accent=orange #ffd37f etc from Mindustry Color); Font.draw via batch quads; outline via 4-direction baked stroke |
| audio | `arc/audio/audio.ts` | arc/audio/{Audio,Sound,Music,AudioBus} | WebAudio: AudioContext, decodeAudioData (lazy), buses (master/sound/music gains), pan, volume, loop, concurrent voice cap + priority (port SoundControl behavior at Mindustry level) |
| input | `arc/input/input.ts` | arc/Input, KeyCode | key state (down/pressed/released), mouse x/y, wheel, touch→mouse mapping; KeyCode enum ported names (arc/input/KeyCode.java) |
| scene | `arc/scene/**` | arc/scene/** (Element,Group,Table,actions...) | Scene2D subset: Element/Group, Table+Cell layout system (port arc Table semantics: grow/fill/pad/align/colspan/row), widgets (Label, Button, TextButton, ImageButton, CheckBox, Slider, TextField, ProgressBar, ScrollPane, Box), Dialog (fade in/out), Drawable (TextureRegionDrawable, ScaledDrawable, NinePatchDrawable, ColorDrawable), Scene root with input routing |

### .aatls format (VERIFIED working)
```
magic "AATLS" (5 bytes) + version byte(0)
repeat until EOF:
  byte 1 (page marker, reader uses it as EOF check)
  utf str image (2-byte BE len + modified-UTF8)
  short pageW, short pageH
  byte minFilterIdx, byte magFilterIdx   // ['nearest','linear','mipmap','mipmapNN','mipmapLN','mipmapNL','mipmapLL']
  byte wrapXIdx, byte wrapYIdx           // ['mirroredRepeat','clampToEdge','repeat']
  int regionCount
  regionCount × {
    utf str name; short left, top, width, height;
    bool hasOffsets → 4 shorts (offX, offY, origW, origH);
    bool hasSplits → 4 shorts; bool hasPads → 4 shorts
  }
```
`utf str` = Java DataInput.readUTF: 2-byte big-endian byte length + modified-UTF8 bytes.

## The mindustry Layer (`src/game/mindustry/**`)
| Module | Files | Port from | Notes |
|---|---|---|---|
| framework | `core/content.ts` | mindustry/ctype/* | ContentType enum (ORDER CRITICAL — see below), Content, UnlockableContent, MappableContent, ContentLoader (registration in exact original order) |
| state | `core/state.ts` | mindustry/core/GameState, GameRules, Teams | GameState fields (wave, waveTimer, wavetime, rules, isEditor...), Rules JSON-serializable struct |
| teams | `core/teams.ts` | mindustry/game/Teams, Team | Team enum with color packed + TeamEntry; Team.derelict etc |
| events | `core/events.ts` | mindustry/game/EventType | typed event bus; port event types used by our systems |
| vars | `core/vars.ts` | mindustry/core/Vars, Platform | Vars statics (player name, mobile detection), Platform impl for web (shareFile via download, fileChooser via input element, uuid) |
| items | `content/items.ts` | content/Items.java, type/Item.java | ALL items in exact order + Item fields (color, hardness, explosiveness, flammability, radioactivity, charge, cost, radioactivity...) |
| liquids | `content/liquids.ts` | content/Liquids.java, type/Liquid.java | all liquids + fields (barColor, viscosity, temperature, capacity...) |
| statuses | `content/statuses.ts` | content/StatusEffects.java, type/StatusEffect.java | all statuses (damage modifiers, speedMultiplier...) |
| weathers | `content/weathers.ts` | content/Weathers.java | names + basic fields |
| blocks | `content/blocks.ts` | content/Blocks.java, world/blocks/** | ALL block names in EXACT registration order (mandatory for save/map compat). Each block gets real stats (size, health, requirements, category, buildVisibility, power/liquid/item stats, consume stats). Behavior classes in `world/blocks/**` implement core families; unported families fall back to faithful generic behavior. |
| units | `content/units.ts` | content/UnitTypes.java, type/UnitType.java | all unit types + core fields (health, speed, armor, hitSize, weapons...) |
| bullets | `content/bullets.ts` | content/Bullets.java, entities/bullet/* | core bullet types used by ported weapons |
| loadouts | `content/loadouts.ts` | content/Loadouts.java | loadout schematics minimal |
| planets | `content/planets.ts` | content/Planets.java, content/SectorPresets.java | planet defs (for campaign + menu background) |
| techtree | `content/techtree.ts` | content/TechTree.java, SerpuloTechTree, ErekirTechTree | full tree structure data |
| world | `world/world.ts`, `world/tile.ts` | world/World.java, world/Tile.java, world/Tiles.java, world/edges | Tiles grid (packed data arrays via arc.util.pack — port pack.ts), Tile API, WorldContext |
| buildings | `world/building.ts` | world/blocks/Building + modules | Building base (x,y,rotation,health,team,items,liquids,power, timer, config), update loop, draw, write/read save chunk (version byte + fields), `Building.create(block, tile)` |
| block logic | `world/blocks/*.ts` | world/blocks/** | distribution (conveyor/router/sorter/overflow/underflow/bridge/junction...), production (drills+water extractor+cultivator), power (node/generator/thermal/battery/beam node/solar), defense (walls/doors/mender/repair), turrets (base+ItemTurret+PowerTurret+LaserTurret), units (factories/reconstructor/repair point), storage (core/vault/container/unloader), crafting (generic crafter recipes full port), effects (projector), environment (floors/walls/ores as Blocks entries — air, stone-wall, etc) |
| power | `world/power.ts` | world/blocks/power/PowerGraph.java | graph building, satisfaction, production/consumption |
| entities | `entities/*.ts` | entities/* | Unit (movement, weapons mounts, mining, AI), Bullet, Effects/Fx (port used effects), Damage, Waves (WaveSpawner) |
| path | `ai/pathfinder.ts` | ai/Pathfinder.java | flow-field on main thread (tile costs), DijkstraPathField semantics |
| save | `io/saveio.ts`, `io/typeio.ts` | io/SaveIO.java, SaveVersion.java, SaveFileReader.java, TypeIO.java | EXACT format: "MSAV" magic + int version + SaveVersion regions (meta/patches/content/map/entities/markers/custom) deflated with zlib (CompressionStream). Content header = name mapping. Map region = RLE floors/overlays + blocks + building chunks. Writes must be loadable by desktop v159.7 (fields we don't track are written as defaults matching original `write`). |
| maps | `maps/maps.ts` | maps/Maps.java, io/MapIO.java | maps from assets + IndexedDB (custom/imported), preview rendering, tags, import/export .msav |
| logic | `logic/lparser.ts`, `logic/lexecutor.ts` | logic/LParser.java, LExecutor.java, LAssembler | FULL MLOG: tokenizer, expressions, jump conditions, all instructions, instruction budget, sensor/radar/control/ucontrol/ulocate, draw/print buffers; logicids.dat mapping can be embedded |
| audio | `audio/soundctl.ts` | audio/SoundControl.java, Sounds/Musics generated | ambient sounds, menu music, game music shuffle, UI sounds hookup |
| input | `input/inputhandler.ts` | input/InputHandler.java, DesktopInput.java | selection, placement (plans + rotation), breaking, block picking, camera pan/zoom (edge/WASD), command mode basics |
| render | `graphics/*.ts` | graphics/* | Renderer (camera bounds, layers via Draw.z), BlockRenderer (cache static blocks, animated per-frame), UnitRenderer, MinimapRenderer, fog optional off, overlays (block select, lasers, power lines via Lines) |
| ui | `ui/*.ts` | ui/UI.java, ui/dialogs/**, ui/fragments/** | MainMenu 1:1 (logo, buttons, planet background with real planet colors + starfield), SettingsDialog (graphics/sound/game tabs, sliders), CustomGameDialog (map select grid, rules editor basic, gamemode select), LoadDialog (saves grid), PauseDialog, JoinDialog (proxy config: proxyUrl/targetHost/targetPort/transport + test), ModsDialog (list + import), SchematicsDialog, ResearchDialog (tree), HudFragment (wave, pause button, minimap, block bar with categories, item counts), BlockInventory 1:1 category bar, ChatFragment, editor (MapEditorDialog basic: paint floors/blocks, save, play) |
| net | `net/net.ts` | net/*, netcore | WebNetTransport (ws via mini-service proxy `/?XTransformPort=3001`), Mindustry protocol basics: packet framing, `sendPing`/server info parse (parse `Packet + 0x1` etc) — see PROXY docs |
| mods | `mods/mods.ts` | mod/Mods.java, ModContentParser subset | resource mods: zip load from IndexedDB, sprite/bundle/sound override + simple JSON content (items/blocks); JS mods: Worker sandbox with tiny API (Events, Content registration limited), timeout kill |

## Content Registration Order (CRITICAL for save compat)
`ContentLoader.createBaseContent()` order:
`Items, StatusEffects, Liquids, Bullets, UnitTypes, Blocks, Loadouts, Weathers, Planets, SectorPresets, TechTrees`
ContentType enum order (used in saves): `item, block, mech_UNUSED, bullet, liquid, status, unit, weather, effect_UNUSED, sector, loadout_UNUSED, typeid_UNUSED, error, planet, ammo_UNUSED, team, unitCommand, unitStance`.
Every content list must register the same names in the same order as v159.7 Java sources.

## Mindustry-specific constants
- Tile size: 8 world units. Block sprite: 32px per tile of size.
- default UI font size 16-18 (see Fonts.java / Styles).
- Menu music: `music/menu.ogg`; game music shuffle list in Musics.java generated from music folder.
- Bundles: `bundles/bundle.properties` (EN), `bundle_zh_CN.properties` etc. `Core.bundle.get("key")` with `{0}` formatting.
- Mindustry colors: accent `#ffd37f`, palish accent, place, break, remove, team colors — port from mindustry/graphics/Pal.java + core/ColorLib.

## Boot sequence (faithful to ClientLauncher/ApplicationCore)
1. Create WebGL2 canvas context; `WebApplication` (rAF loop, Time delta, ApplicationListener events: init/update/render/resize/pause/resume).
2. Load: atlas (aatls + 4 pages) → fonts (font.woff via FontFace; icon.ttf) → bundles (locale detect: zh-CN → bundle_zh_CN) → sounds (lazy registry) → music (lazy) → logicids.
3. `content.createBaseContent()` (log content counts).
4. Initialize UI: UI.load/styles, build Scene, show LoadingFragment → MainMenu.
5. Menu: planet background (rotating planet with atmosphere shader-lite), logo (`logo` region? actually "logo" text drawn with 'title' font — check MainMenuDialog), buttons per bundle keys, menu music.

## Multiplayer proxy (mini-services/proxy)
Bun service on port 3001 (see `mini-services/proxy/`): WS endpoint (path `/`) with binary control protocol:
- client→proxy JSON text frame `{type:"connect", target:{host,port,protocol}, options?{compression,timeoutMs,middleware[],auth}}` → proxy validates (allowlist, block private IPs unless LOCAL_DEV=1, rate limit, auth token) → connects TCP → replies `{type:"connected", sessionId}`.
- binary frames both directions prefixed with 1-byte channel tag: 0x01 = TCP data. `{type:"close"}` etc as JSON.
- middleware: JS files in `proxy/middleware/*.js` exporting `{name, priority, transform(payload,ctx), inspect, onConnect, onClose}` executed in isolated function scope with `vm`-like `new Function`; errors caught; timeouts.
- stats endpoint `/stats` JSON; logs with session/direction/byte counts.
Client `net/proxyClient.ts` uses `new WebSocket('/?XTransformPort=3001')` relative + `XTransformPort` query (gateway rule).

## Verification (each agent MUST do)
- `bun run lint` passes for your files (no unused vars! prefix intentionally-unused with `_`).
- `bunx tsc --noEmit` passes (project tsconfig).
- For parsers: write a quick node script under `/tmp` to sanity-check against real asset files when feasible (e.g. aatls, msav maps, bundles) — do not commit test files into repo.

## File ownership
Each task lists files you create/own. Shared files (`core.ts`, `arc/util/*`, `ARCHITECTURE.md`) are owned by the lead — request changes via your final report instead of editing.
