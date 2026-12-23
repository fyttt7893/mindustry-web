/**
 * WebLauncher — the boot sequence and main loop of Mindustry Web.
 * Mirrors ClientLauncher/ApplicationCore wiring: platform → assets → content → UI → loop.
 *
 * The boot animation is the 1:1 port of mindustry.graphics.LoadRenderer
 * (v159.7) — the black "tech" loading screen with the diamond matrix, the four
 * stenciled corner panels (asset text / system bars / frame times / planet
 * grid), the skewed progress bar band and the `[[ content ]] <release  159.7>`
 * center text — driven by a virtual AssetManager (BootAssets) whose queue
 * mirrors the exact ClientLauncher.setup() load order. The renderer itself
 * lives in `mindustry/core/loadrenderer.ts` (shared with the world-load
 * overlay, which re-uses the same screen for map loading — the ui.loadAnd
 * role, drawn from the main loop below).
 *
 * After loading finishes, the main menu fades in through a port of
 * FadeInFragment (black overlay fading out over 40 frames), exactly like
 * UI.java's `new FadeInFragment().build(group)` on ClientLoad.
 */
import Core, { AppListener } from '../core';
import { WebApplication } from '../platform/webapp';
import { WebGraphics } from '../platform/graphics';
import { WebInput } from '../arc/input/input';
import { WebFiles, Fi } from '../arc/files/fi';
import { settings } from '../arc/settings';
import { TextureAtlas } from '../arc/graphics/region';
import { Texture } from '../arc/graphics/texture';
import { GL } from '../arc/graphics/gl';
import { SpriteBatch } from '../arc/graphics/batch';
import { Draw } from '../arc/graphics/batch';
import { SpriteShader } from '../arc/graphics/shaders';
import { Time } from '../arc/util/time';
import { Log } from '../arc/util/struct';
import { Mathf } from '../arc/util/math';
import { audio, initAudioManifest, preloadCoreSounds } from '../arc/audio/audio';

// W19-A10 (#9) lazy boot: these used to be STATIC imports, which forced the
// browser to download the ENTIRE game bundle (~25 MB of dev chunks: every
// content module, the world/block graph behind menubg, all dialogs, the
// 5.7k-line inputhandler…) BEFORE bootGame could start — so during the whole
// JS-download period the user only ever saw the static pre-JS splash, and the
// real (canvas) LoadRenderer never painted until the end. They are now
// dynamic imports, awaited inside the loading-screen stage that corresponds
// to the Java asset phase (ClientLauncher.setup() queue order), i.e. the
// game code downloads WHILE the loading screen animates — the same model as
// the desktop original, whose AssetManager.update() loads every asset
// underneath LoadRenderer.draw(). Statically imported here remain only the
// arc framework + platform + core (light) needed to draw the loader.
import { content } from '../mindustry/core/content'; // no imports of its own — logContent only

import { loadBundles } from '../mindustry/core/bundles';
import { LoadRenderer, BootAssets, FadeInElement, worldLoad } from '../mindustry/core/loadrenderer';
import { attachCursorElement } from '../arc/graphics/cursor';
import { state, State } from '../mindustry/core/state';
import { Scene } from '../arc/scene/scene';
import { Events, ClientLoadEvent } from '../mindustry/core/events';
import { initTitleManager, updateTitleFrame } from '../mindustry/ui/title-manager';
import { Vars, Version, mdtxEnabled } from '../mindustry/core/vars';
const ASSETS = '/assets';

// ─────────────────────────────────────────────────────────────────────────────
// Boot sequence
// ─────────────────────────────────────────────────────────────────────────────

async function loadAtlas(gl: GL): Promise<TextureAtlas> {
  const res = await fetch(`${ASSETS}/sprites/sprites.aatls`);
  if (!res.ok) throw new Error(`Failed to load sprites.aatls: ${res.status}`);
  const data = new Uint8Array(await res.arrayBuffer());
  return TextureAtlas.load(data, {
    baseUrl: `${ASSETS}/sprites/`,
    loadTexture: async (page, url) => {
      const imgRes = await fetch(url);
      if (!imgRes.ok) throw new Error(`Failed to load atlas page ${page.image}`);
      const blob = await imgRes.blob();
      const bmp = await createImageBitmap(blob, { imageOrientation: 'flipY' });
      const tex = Texture.fromImage(gl.raw, bmp, {
        minFilter: page.minFilter,
        magFilter: page.magFilter,
        wrapX: page.wrapX,
        wrapY: page.wrapY,
      });
      bmp.close();
      return tex;
    },
  });
}

/** Maps.collectMsavFiles — recursive .msav listing under the internal maps/ dir. */
async function collectMsavFiles(dir: Fi, out: Fi[]): Promise<void> {
  let children: Fi[];
  try {
    children = await dir.list();
  } catch {
    return;
  }
  for (const child of children) {
    if (await child.isDirectory()) {
      await collectMsavFiles(child, out);
    } else if (child.extEquals('msav')) {
      out.push(child);
    }
  }
}

function sleep(ms = 0): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * R9-9 handoff: page.tsx server-renders a static pre-JS splash
 * (`#prejs-splash`) that covers the blank period while the game bundle
 * downloads/parses. Once the GL canvas has painted its first LoadRenderer
 * frame, hide it — inside the same rAF callback, i.e. before the browser
 * paints, so there is neither a double splash nor a blank gap. Hidden via
 * style.display (not removal) so React's hydrated tree stays consistent;
 * missing element (stale HTML) is a no-op.
 */
function dismissPreJsSplash(): void {
  if (typeof document === 'undefined') return;
  document.getElementById('prejs-splash')?.style.setProperty('display', 'none');
}

/**
 * The loading-screen render loop (ClientLauncher.update's `loader.draw()` branch).
 * Desktop paces asset work with assets.update(1000 / loadingFPS) — 20fps ≈ 50ms
 * of asset work per frame — while drawing the loader at full frame rate; this
 * port's boot tasks are fetch/async-driven and yield between steps instead.
 */
function startLoadingLoop(
  app: WebApplication,
  loader: LoadRenderer,
): () => void {
  let running = true;
  let splashDismissed = false;
  let raf = 0;
  let last = performance.now();
  const frame = (): void => {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    Time.update(dt);
    app.applyResize(); // keep the canvas sized while the app loop is not running
    try {
      loader.draw();
      // R9-9: the canvas now shows the real boot screen — hand over from the
      // static pre-JS splash in this same frame (no flash between the two).
      if (!splashDismissed) {
        splashDismissed = true;
        dismissPreJsSplash();
      }
    } catch (e) {
      Log.err('boot', `loading screen frame failed: ${e instanceof Error ? e.message : e}`);
    }
  };
  raf = requestAnimationFrame(frame);
  return () => {
    running = false;
    cancelAnimationFrame(raf);
  };
}

/**
 * withTimeout — never let a single stalled fetch/await freeze the boot splash
 * forever (dev Fast Refresh mid-boot once left the sequential map loop hung;
 * the splash then covered the finished menu forever).
 */
function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`boot stage timed out after ${ms}ms: ${label}`)), ms);
    p.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); },
    );
  });
}

/**
 * Module refs loaded lazily during the boot stages (W19-A10) and handed back
 * to doBootGame for the post-boot wiring (main-loop listener, debug hook).
 */
interface BootRefs {
  renderer: typeof import('../mindustry/graphics/renderer');
  maps: typeof import('../mindustry/maps/maps');
  research: typeof import('../mindustry/game/research');
}

/**
 * The virtual ClientLauncher.setup() + AssetManager loading phase.
 * Mirrors the desktop asset order so the loading screen behaves identically.
 * Every heavy game module is dynamically imported inside its matching stage —
 * the download time becomes part of that asset's load time, exactly like the
 * desktop AssetManager spends real time on each asset while the loader draws.
 */
async function runBootTasks(
  gl: GL,
  graphics: WebGraphics,
  assets: BootAssets,
  loader: LoadRenderer,
): Promise<BootRefs> {
  // ── pre-frame setup work (Vars.loadSettings: bundles; FileTree audio paths) ──
  await loadBundles();

  const audioManifest = await initAudioManifest().catch(() => null);
  const musicPaths: string[] = audioManifest ? Object.values(audioManifest.music) : [];
  const soundPaths: string[] = audioManifest ? Object.values(audioManifest.sounds) : [];

  // ── ClientLauncher.setup() queue (order matters — it is what the screen shows) ──
  assets.queue('sprites/error.png', 'Texture');
  assets.queue('outline', 'Font');
  assets.queue('tech', 'Font');
  assets.queue('sprites/sprites.aatls', 'TextureAtlas');
  assets.queue('maps', 'Map');
  for (const p of musicPaths) assets.queue(p, 'Music');
  for (const p of soundPaths) assets.queue(p, 'Sound');
  assets.queue('contentcreate', 'Content');
  assets.queue('mods', 'Mods');
  assets.queue('mergeUI', 'PixmapPacker');
  assets.queue('default', 'Font');
  assets.queue('monospace', 'Font');
  assets.queue('icon', 'Font');
  assets.queue('iconLarge', 'Font');
  assets.queue('logic', 'Font');
  assets.queue('schematics', 'Schematics');
  assets.queue('contentinit', 'ContentLoader');
  assets.queue('baseparts', 'BaseRegistry');
  assets.queue('sprites/schematic-background.png', 'Texture');

  // ── AssetManager.update() — assets complete in queue order ──────────────────

  // sprites/error.png — no web equivalent work
  assets.current = 'sprites/error.png';
  assets.complete('sprites/error.png', 'Texture');

  // Fonts.loadDefaultFont(): "outline" + "tech". W19-A10: the UI module (and,
  // through its static graph, the rest of the game code) is dynamically
  // imported HERE — inside the loading screen — instead of up front, so this
  // await is where the game bundle actually downloads while the loader
  // animates. The loader's own tech font (loader.preloadTechFont, 44 KB) is
  // fetched in parallel at boot start, so the text panels appear as soon as
  // the tech face is ready — Java: assets.isLoaded("tech") flips early.
  assets.current = 'outline';
  const ui = await import('../mindustry/ui/ui');
  await ui.loadFonts();
  ui.fontsInitGL(gl);
  assets.complete('outline', 'Font');
  assets.current = 'tech';
  assets.complete('tech', 'Font');

  // sprites/sprites.aatls
  assets.current = 'sprites/sprites.aatls';
  const atlas = await loadAtlas(gl);
  Core.atlas = atlas;
  Log.info('boot', `atlas: ${atlas.regions.length} regions, ${atlas.textures.length} pages`);
  assets.complete('sprites/sprites.aatls', 'TextureAtlas');

  // "maps" loadRun — queues every map preview asset (appended at the queue tail)
  assets.current = 'maps';
  const mapFiles: Fi[] = [];
  await collectMsavFiles(Core.files!.internal('maps'), mapFiles);
  for (const f of mapFiles) assets.queue(f.path(), 'Texture');
  assets.complete('maps', 'Map');

  // Musics.load() / Sounds.load() — desktop loaders are no-ops (lazy audio);
  // the web port only preloads the core UI sounds here.
  for (const p of musicPaths) {
    assets.current = p;
    assets.complete(p, 'Music');
  }
  try {
    await preloadCoreSounds();
  } catch (e) {
    Log.err('boot', `audio manifest failed (continuing silent): ${e}`);
  }
  for (const p of soundPaths) {
    assets.current = p;
    assets.complete(p, 'Sound');
  }

  // contentcreate — createBaseContent + loadColors. W19-A10: dynamic imports;
  // after the ui/ui import above these are usually already in the module
  // cache (menubg pulls the content graph), so this stays a fast CPU stage,
  // but on a fresh graph the download happens here — the Java phase where
  // content is created.
  assets.current = 'contentcreate';
  const [
    { Items }, { StatusEffects }, { Liquids }, { Bullets }, { UnitTypes },
    { Blocks }, { Weathers }, { Planets, SectorPresets },
    { applyBlockBehaviors }, research,
  ] = await Promise.all([
    import('../mindustry/content/items'),
    import('../mindustry/content/statuses'),
    import('../mindustry/content/liquids'),
    import('../mindustry/entities/bullets'),
    import('../mindustry/content/units'),
    import('../mindustry/content/blocks'),
    import('../mindustry/content/weathers'),
    import('../mindustry/content/planets'),
    import('../mindustry/world/blocks/apply'),
    import('../mindustry/game/research'),
  ]);
  Items.load();
  StatusEffects.load();
  Liquids.load();
  Bullets.load();
  UnitTypes.load();
  Blocks.load();
  Weathers.load();
  Planets.load();
  SectorPresets.load();
  applyBlockBehaviors();
  // Tech trees load after all content (Java: content loader runs
  // SerpuloTechTree/ErekirTechTree.load once blocks/items/presets exist).
  research.initTechTree();
  content.logContent();
  assets.complete('contentcreate', 'Content');

  // mods — JSON content packs persisted in IndexedDB (W21-A9b). Java loads
  // mods after base content; the port's 'mods' stage sits after
  // 'contentcreate', so mod content registers right after vanilla.
  assets.current = 'mods';
  await import('../mods/loader').then((m) => m.initMods());
  assets.complete('mods', 'Mods');

  // mergeUI (fonts are pre-merged in this port)
  assets.current = 'mergeUI';
  assets.complete('mergeUI', 'PixmapPacker');

  // module fonts (already built) + UI module assets: Styles/Icon registration
  for (const name of ['default', 'monospace', 'icon', 'iconLarge', 'logic']) {
    assets.current = name;
    assets.complete(name, 'Font');
  }
  assets.current = 'icon';
  await ui.UI.load();

  // schematics (none at boot on web)
  assets.current = 'schematics';
  assets.complete('schematics', 'Schematics');

  // contentinit — renderer shaders. W19-A10: dynamic import (the renderer
  // module brings the g3d/shader stack); the ref is returned for the
  // main-loop listener.
  // W19-A7 emergency fix: keep the module NAMESPACE in BootRefs (the type at
  // `interface BootRefs` and every call site — refs.renderer.renderer.* at
  // L542/562/587 — read it namespace-style). Destructuring the instance here
  // (W19-A10's `const { renderer }`) made refs.renderer the INSTANCE, so
  // refs.renderer.renderer was undefined and listener.render() threw
  // "Cannot read properties of undefined (reading 'draw')" EVERY frame in
  // the playing state — no world ever rendered (MP join and singleplayer
  // alike; verified live 17:12 via stack: chunk L24214 = this file's
  // refs.renderer.renderer.draw()).
  assets.current = 'contentinit';
  const rendererMod = await import('../mindustry/graphics/renderer');
  rendererMod.renderer.initGL(gl);
  rendererMod.renderer.resize(graphics.width, graphics.height);
  assets.complete('contentinit', 'ContentLoader');

  // baseparts
  assets.current = 'baseparts';
  assets.complete('baseparts', 'BaseRegistry');

  // sprites/schematic-background.png
  assets.current = 'sprites/schematic-background.png';
  assets.complete('sprites/schematic-background.png', 'Texture');

  // ── the 114 map preview assets (queued by "maps", loaded last) ──────────────
  // W19-A10: the maps module is dynamically imported here (Java: the "maps"
  // loadRun queues every map preview asset; its loader lives in this phase).
  // Robustness: the whole stage is capped by a timeout — a stalled fetch must
  // never freeze the boot splash forever (game continues with partial maps).
  // W19-A7 emergency fix: same namespace pattern as renderer above —
  // BootRefs.maps is typed/consumed as the module namespace (refs.maps.maps at
  // L589), so keep `mapsMod` and only alias the instance for this boot body.
  const mapsMod = await import('../mindustry/maps/maps');
  const maps = mapsMod.maps;
  const before = maps.all.length;
  const total = mapFiles.length;
  let completed = 0;
  let done = false;
  const loadPromise = withTimeout(
    // W15-P1 (F10b flags): custom maps must RE-load at boot — Java Maps.load()
    // runs loadDefaultMaps() + loadCustomMaps(); the port only called the
    // default pass, so editor-imported maps vanished on refresh. Chained
    // AFTER the default pass so the progress accounting above (114 files)
    // stays correct; per-file errors are caught inside loadCustomMaps.
    maps.loadDefaultMaps().then(() => maps.loadCustomMaps()),
    45_000, 'maps.loadDefaultMaps',
  ).then(
    () => { done = true; },
    (err: unknown) => {
      done = true;
      Log.err('boot', `default map loading failed (continuing): ${err instanceof Error ? err.message : err}`);
    },
  );
  while (!done) {
    const n = Math.min(maps.all.length - before, total);
    while (completed < n) {
      assets.complete(mapFiles[completed]!.path(), 'Texture');
      completed++;
    }
    if (completed < total) assets.current = mapFiles[completed]!.path();
    await sleep(0); // let the loading screen render
  }
  while (completed < total) {
    assets.complete(mapFiles[completed]!.path(), 'Texture');
    completed++;
  }
  await loadPromise;
  Log.info('boot', `maps: ${maps.all.length} default maps`);

  assets.current = 'system';

  return { renderer: rendererMod, maps: mapsMod, research };
}

// ── boot singleton ───────────────────────────────────────────────────────────
// React Fast Refresh remounts the page component mid-boot (effects re-fire,
// canvas may be re-created). Without a guard a second bootGame runs
// concurrently with the first: two loading loops fight over one canvas, and a
// mid-boot module swap strands the first boot's awaits — the splash then
// covers the screen forever (looked like "garbled menu text"). The guard
// reuses the in-flight boot when the canvas matches (Fast Refresh keeps the
// DOM node, so the same GL context keeps rendering), and tears down a stale
// boot bound to a dead canvas before starting fresh.
interface ActiveBoot {
  canvas: HTMLCanvasElement;
  app: WebApplication | null;
  stopLoadingLoop: (() => void) | null;
  promise: Promise<void>;
}
let activeBoot: ActiveBoot | null = null;

export async function bootGame(canvas: HTMLCanvasElement): Promise<void> {
  const prev = activeBoot;
  if (prev != null) {
    if (prev.canvas === canvas && prev.promise) {
      // Same visible canvas: the running boot keeps owning it (Fast Refresh
      // remount) — just await it.
      return prev.promise;
    }
    // Stale boot on a dead canvas: stop its loops so it cannot draw again.
    try { prev.stopLoadingLoop?.(); } catch { /* already stopped */ }
    try { prev.app?.stop(); } catch { /* already stopped */ }
    if (prev.canvas.isConnected === false && prev.canvas !== canvas) {
      // old canvas detached — nothing else to do; GL context dies with it.
    }
    activeBoot = null;
  }

  const bootPromise = doBootGame(canvas);
  activeBoot = { canvas, app: null, stopLoadingLoop: null, promise: bootPromise };
  try {
    await bootPromise;
  } catch (e) {
    if (activeBoot?.promise === bootPromise) activeBoot = null;
    throw e;
  }
}

async function doBootGame(canvas: HTMLCanvasElement): Promise<void> {
  // ── 1. platform (ClientLauncher.setup pre-asset phase) ─────────────────────
  const graphics = new WebGraphics();
  graphics.init(canvas);
  Core.graphics = graphics;

  // Java ClientLauncher.setup() L154 — Fonts.loadSystemCursors(): the
  // arrow/hand/ibeam system cursors become custom sprites right upon startup
  // (sprite fetches resolve async; CSS keyword fallbacks cover the gap).
  // W19-A10: ui/ui is no longer statically imported (lazy boot), so the call
  // rides a dynamic import — the module arrives with the fonts stage anyway,
  // and the CSS keyword fallbacks cover the gap until then, as before.
  attachCursorElement(canvas);
  void import('../mindustry/ui/ui').then((m) => m.Fonts.loadSystemCursors());

  const gl = new GL(graphics.getGL());

  const input = new WebInput();
  input.attach(canvas);
  Core.input = input;

  const files = new WebFiles();
  Core.files = files;
  Core.settings = settings;

  const app = new WebApplication(canvas, graphics);
  Core.app = app;
  app.applyResize(); // size the backing buffer for the loading screen

  // W23-C: window title/favicon — the browser tab is the SDL window's
  // counterpart; DesktopLauncher.java L54/L113 (SdlConfig title + setWindowIcon)
  // exist BEFORE the loading screen, so the MindustryX favicon/title swap
  // runs here at the first JS tick. Vanilla mode is a no-op: the static
  // "Mindustry" <title> + favicon come from app/layout.tsx metadata.
  initTitleManager();

  // batch + shaders exist before any asset loads (Java: setup() creates these)
  const batch = new SpriteBatch(gl as never, new SpriteShader(gl) as never);
  Draw.setBatch(batch);

  // ClientLauncher: Time.setDeltaProvider(clamp(deltaSeconds * 60, 0.0001, maxDeltaClient))
  Time.setDeltaProvider((ds) => {
    const result = ds * 60;
    return Number.isNaN(result) || !Number.isFinite(result) ? 1 : Mathf.clamp(result, 0.0001, 4);
  });

  // audio unlock-on-gesture
  const unlock = () => audio.unlock();
  canvas.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });

  // ── 2. loading screen (ClientLauncher: loader.draw() while assets.update()) ─
  const assets = new BootAssets();
  const loader = new LoadRenderer(gl, assets);
  const beginTime = Time.millis();
  const stopLoadingLoop = startLoadingLoop(app, loader);
  if (activeBoot != null) {
    activeBoot.app = app;
    activeBoot.stopLoadingLoop = stopLoadingLoop;
  }

  // The loader's own "tech" font (44 KB) — ClientLauncher.setup() queues the
  // font assets first, so the loading screen's text panels appear within the
  // first moments of loading, before any other stage, like the original.
  void loader.preloadTechFont().catch((e: unknown) => {
    Log.err('boot', `tech font preload failed: ${e instanceof Error ? e.message : e}`);
  });

  let refs: BootRefs;
  try {
    refs = await runBootTasks(gl, graphics, assets, loader);
  } finally {
    stopLoadingLoop();
    loader.dispose();
  }
  Log.info('boot', `Total time to load: ${Time.timeSinceMillis(beginTime)}ms`);

  // ── 3. modules init (Java: after assets finish, before the first game frame) ─
  // W19-A10: the remaining game modules load here (module cache hits for the
  // ones runBootTasks already pulled in; inputhandler/logic/physics/soundctl
  // come down now — still under the loading screen's final frames, and the
  // FadeInFragment black fade covers the menu reveal either way).
  const [ui, { soundctl }, { control }, logicMod, { physicsBegin, updatePhysics }] = await Promise.all([
    import('../mindustry/ui/ui'),
    import('../mindustry/audio/soundctl'),
    import('../mindustry/input/inputhandler'),
    import('../mindustry/game/logic'),
    import('../mindustry/entities/physics'), // W10-C3: PhysicsProcess port (W27-D2: +physicsBegin)
  ]);
  const scene = new Scene(batch, graphics.width, graphics.height);
  Core.scene = scene;
  input.setProcessor(scene as unknown as import('../arc/input/input').InputProcessor);
  ui.UI.init(scene);
  ui.UI.showMenu();
  soundctl.load();
  control.begin();
  scene.add(new FadeInElement()); // UI.java: new FadeInFragment().build(group)

  // ── 4. main loop ────────────────────────────────────────────────────────────
  const listener: AppListener = {
    init: () => {
      Events.fire(new ClientLoadEvent());
      Vars.clientLoaded = true;
    },
    resize: (w, h) => {
      refs.renderer.renderer.resize(w, h);
      ui.UI.resize(scene, w, h);
    },
    update: () => {
      input.update();
      control.update();
      // W27-D2: Java ClientLauncher L256-262 — asyncCore.begin() BEFORE
      // super.update() (applies last frame's unit pushes + captures the
      // physics snapshot + updateLastPosition), then the frame logic, then
      // asyncCore.end() (the resolution half).
      physicsBegin();
      logicMod.logic.update();
      updatePhysics(); // Java ClientLauncher L261: asyncCore.end() position (self-guards on state.isPlaying)
      // W23-C: MindustryX Hooks.java L80-88 update() → updateTitle() every
      // frame (no-op in vanilla mode — the vanilla launcher has no title code).
      updateTitleFrame();
      soundctl.update();
      // menu-state exit cleanup
      if (state.isMenu) {
        state.teams.updateTeamStats?.();
      }
    },
    render: () => {
      const g = graphics.getGL();
      graphics.applyViewport();
      g.clearColor(0, 0, 0, 1);
      g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT);
      if (!state.isMenu) {
        refs.renderer.renderer.draw();
      }
      ui.UI.update(scene);
      // world-load loading screen (ClientLauncher.update()'s `loader.draw()`
      // position — drawn over everything while a map loads/generates)
      worldLoad.renderFrame();
    },
    pause: () => {
      if (!state.isMenu && !state.isPaused && state.isGame) {
        state.set(State.paused);
      }
    },
    resume: () => {
      if (state.isPaused) {
        state.set(State.playing);
      }
    },
  };

  app.start(listener);

  // W20-A3 (New Req 1): MindustryX client-QoL mod layer — activated ONLY by
  // the ?mdtx=true URL param (vars.ts mdtxEnabled, the ?device= pattern).
  // DYNAMIC import: with the flag absent none of the mod code is fetched or
  // run (zero vanilla impact, no import side effects). Wired AFTER
  // app.start(): the mod registers Events/drawOverlays hooks and builds its
  // HUD tables, all of which need the fully-initialized scene/renderer —
  // the equivalent point of MindustryX Hooks.onClientLoad.
  if (mdtxEnabled) {
    void import('../mods/mdtx').then((m) => m.activate()).catch((e: unknown) => {
      Log.err('mdtx', `MindustryX mod failed to activate: ${e instanceof Error ? e.message : e}`);
    });
  }

  // debug hook (dev). W19-A10: world comes off the module cache (maps.ts
  // imported it during the maps stage). W23-C: core/game added for
  // evaluate-driven startGame/quitToMenu (acceptance flows enter a world
  // without driving the canvas UI). W23-I: net debug surface — bridge port
  // override (setBridgePort → mini-services/mdnet-bridge :3030) plus the
  // join/status probes for evaluate-driven multiplayer acceptance flows.
  const { world } = await import('../mindustry/world/world');
  const gameMod = await import('../mindustry/core/game');
  const netMod = await import('../mindustry/net/net-client');
  const remoteMod = await import('../mindustry/net/remote-registry');
  (globalThis as unknown as Record<string, unknown>).__game = {
    Core, UI: ui.UI, renderer: refs.renderer.renderer, state, scene,
    logic: logicMod.logic, control, batch: Draw.batch,
    maps: refs.maps.maps, world, content,
    loader: assets, research: refs.research.researchApi,
    startGame: gameMod.startGame, quitToMenu: gameMod.quitToMenu,
    net: {
      setBridgePort: netMod.setBridgePort,
      bridgePort: netMod.bridgePort,
      joinNet: netMod.joinNet,
      netActive: netMod.netActive,
      netClientLoaded: netMod.netClientLoaded,
      testProxyConnection: netMod.testProxyConnection,
      // W23-IR: sendChatMessage/disconnectQuietly for evaluate-driven chat +
      // clean-exit acceptance flows on a real server.
      sendChatMessage: netMod.sendChatMessage,
      disconnectQuietly: netMod.disconnectQuietly,
      // W27-B3: dynamic @Remote registry — B5's evaluate-driven integration
      // tests register/invoke virtual mod packets (modCustomFx etc.) and
      // observe routing stats without page reloads.
      remote: {
        register: remoteMod.registerRemoteMethod,
        unregister: remoteMod.unregisterRemoteMethod,
        invoke: remoteMod.invokeRemote,
        sendRaw: remoteMod.sendRemoteRaw,
        route: remoteMod.routeRemotePacket,
        stats: remoteMod.remoteRegistryStats,
      },
    },
  };
}
