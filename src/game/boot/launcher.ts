/**
 * WebLauncher — the boot sequence and main loop of Mindustry Web.
 * Mirrors ClientLauncher/ApplicationCore wiring: platform → assets → content → UI → loop.
 */
import Core, { AppListener } from '../core';
import { WebApplication } from '../platform/webapp';
import { WebGraphics } from '../platform/graphics';
import { WebInput } from '../arc/input/input';
import { WebFiles } from '../arc/files/fi';
import { settings } from '../arc/settings';
import { TextureAtlas } from '../arc/graphics/region';
import { Texture } from '../arc/graphics/texture';
import { GL } from '../arc/graphics/gl';
import { SpriteBatch } from '../arc/graphics/batch';
import { SpriteShader } from '../arc/graphics/shaders';
import { Draw } from '../arc/graphics/batch';
import { Time } from '../arc/util/time';
import { Log } from '../arc/util/struct';
import { audio, initAudioManifest, preloadCoreSounds } from '../arc/audio/audio';

import { content } from '../mindustry/core/content';
import { Items } from '../mindustry/content/items';
import { StatusEffects } from '../mindustry/content/statuses';
import { Liquids } from '../mindustry/content/liquids';
import { Bullets } from '../mindustry/entities/bullets';
import { UnitTypes } from '../mindustry/content/units';
import { Blocks } from '../mindustry/content/blocks';
import { applyBlockBehaviors } from '../mindustry/world/blocks/apply';
import { Weathers } from '../mindustry/content/weathers';
import { Planets } from '../mindustry/content/planets';

import { loadBundles } from '../mindustry/core/bundles';
import { UI, loadFonts, fontsInitGL } from '../mindustry/ui/ui';
import { renderer } from '../mindustry/graphics/renderer';
import { logic } from '../mindustry/game/logic';
import { control } from '../mindustry/input/inputhandler';
import { soundctl } from '../mindustry/audio/soundctl';
import { maps } from '../mindustry/maps/maps';
import { state, State } from '../mindustry/core/state';
import { Scene } from '../arc/scene/scene';
import { Events, ClientLoadEvent } from '../mindustry/core/events';
import { Vars } from '../mindustry/core/vars';

const ASSETS = '/assets';

export interface BootProgress {
  (msg: string, frac: number): void;
}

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

export async function bootGame(canvas: HTMLCanvasElement, onProgress?: BootProgress): Promise<void> {
  const progress = onProgress ?? (() => {});

  // ── 1. platform ──────────────────────────────────────────────────────────
  progress('Initializing graphics', 0.02);
  const graphics = new WebGraphics();
  graphics.init(canvas);
  Core.graphics = graphics;
  const gl = new GL(graphics.getGL());

  const input = new WebInput();
  input.attach(canvas);
  Core.input = input;

  const files = new WebFiles();
  Core.files = files;
  Core.settings = settings;

  const app = new WebApplication(canvas, graphics);
  Core.app = app;

  // audio manifest + unlock-on-gesture
  progress('Loading audio manifest', 0.05);
  try {
    await initAudioManifest();
    await preloadCoreSounds();
  } catch (e) {
    Log.err('boot', `audio manifest failed (continuing silent): ${e}`);
  }
  const unlock = () => audio.unlock();
  canvas.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });

  // ── 2. atlas + bundles ───────────────────────────────────────────────────
  progress('Loading sprite atlas', 0.08);
  const atlas = await loadAtlas(gl);
  Core.atlas = atlas;
  Log.info('boot', `atlas: ${atlas.regions.length} regions, ${atlas.textures.length} pages`);

  progress('Loading bundles', 0.2);
  await loadBundles();

  // ── 3. content ───────────────────────────────────────────────────────────
  progress('Loading game content', 0.3);
  Items.load();
  StatusEffects.load();
  Liquids.load();
  Bullets.load();
  UnitTypes.load();
  Blocks.load();
  Weathers.load();
  Planets.load();
  applyBlockBehaviors();
  content.logContent();

  // ── 4. fonts + batch + renderer ──────────────────────────────────────────
  progress('Loading fonts', 0.45);
  const batch = new SpriteBatch(gl as never, new SpriteShader(gl) as never);
  Draw.setBatch(batch);
  await loadFonts();
  fontsInitGL(gl);

  progress('Initializing renderer', 0.55);
  renderer.initGL(gl);
  renderer.resize(graphics.width, graphics.height);

  // ── 5. scene + UI ────────────────────────────────────────────────────────
  progress('Building interface', 0.65);
  const scene = new Scene(batch, graphics.width, graphics.height);
  Core.scene = scene;
  input.setProcessor(scene as unknown as import('../arc/input/input').InputProcessor);
  await UI.load();
  UI.init(scene);
  UI.showMenu();

  // maps registry (custom game dialog previews) — non-fatal
  progress('Loading maps', 0.8);
  try {
    await maps.loadDefaultMaps();
    Log.info('boot', `maps: ${maps.all.length} default maps`);
  } catch (e) {
    Log.err('boot', `default maps failed: ${e}`);
  }

  // ── 6. sound control + logic + control ───────────────────────────────────
  progress('Starting systems', 0.9);
  soundctl.load();
  control.begin();

  // ── 7. main loop ─────────────────────────────────────────────────────────
  const listener: AppListener = {
    init: () => {
      Events.fire(new ClientLoadEvent());
      Vars.clientLoaded = true;
    },
    resize: (w, h) => {
      renderer.resize(w, h);
      UI.resize(scene, w, h);
    },
    update: () => {
      input.update();
      control.update();
      logic.update();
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
        renderer.draw();
      }
      UI.update(scene);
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

  progress('Done', 1);
  app.start(listener);

  // debug hook (dev)
  (globalThis as unknown as Record<string, unknown>).__game = { Core, UI, renderer, state, scene, logic, control, batch: Draw.batch };
}
