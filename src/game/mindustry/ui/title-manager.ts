/**
 * title-manager.ts — browser window title + favicon (W23-C, Issue 9).
 *
 * The browser tab is the 1:1 counterpart of the desktop SDL window, so the
 * Java rules for `SdlConfig.title` / `setWindowIcon` / `Core.graphics.setTitle`
 * map onto `document.title` / `<link rel="icon">` here.
 *
 * Java reference — vanilla (Anuken/Mindustry, desktop):
 *   - DesktopLauncher.java L54: `title = "Mindustry"` — the window title is
 *     set ONCE in the SdlConfig block at window creation and NEVER updated
 *     afterwards: the vanilla repo contains ZERO `setTitle` calls, so the
 *     title is the constant "Mindustry" in the menu, in-game, in the editor —
 *     everywhere, forever. (The world/map name never enters the title; the
 *     only map-name display is Discord/Steam rich presence,
 *     DesktopLauncher.java L447-508 `updateRPC`, which is not a window title.)
 *   - DesktopLauncher.java L112-114: `setWindowIcon(FileType.internal,
 *     "icons/icon.png")` — core/assets/icons/icon.png (256x256), also fixed
 *     for the whole process lifetime.
 *
 * Java reference — MindustryX (TinyLake/MindustryX):
 *   - Hooks.java L79-89: `update()` — every frame (when !headless) calls
 *     `updateTitle()`.
 *   - Hooks.java L109-119: `updateTitle()` —
 *       `title = VarsX.bundle.windowTitle(VarsX.version,
 *          mod.count(enabled), mod.size,
 *          Core.graphics.getWidth(), Core.graphics.getHeight())`
 *     applied through `Core.graphics.setTitle(title)` ONLY when it changed
 *     (`lastTitle` dedup). The vanilla "Mindustry" title from SdlConfig is
 *     replaced on the FIRST frame and then tracks version/mods/window size.
 *   - Title formats — UiTextBundle.kt L32-33 (zh, upstream default):
 *       "MindustryX | 版本号 $version | mod启用$enabledMods/$totalMods | ${width}x$height"
 *     UiTextBundleEn.kt L26-27 (en):
 *       "MindustryX | Version $version | mods enabled $enabledMods/$totalMods | ${width}x$height"
 *     (A Vietnamese variant exists too, UiTextBundleVi.kt L24; this port's
 *     mdtx string table only splits zh/en — mdt() convention — so vi locales
 *     resolve to English. Documented deviation.)
 *   - `VarsX.version` = "1.0-dev" — read from assets/mod.hjson L5 at init
 *     (VarsX.kt L38-46); the port ships the same value (MDTX_VERSION).
 *   - Mod counts: `Vars.mods.getMods()` = user mods + the two internal mods
 *     MindustryX always registers (InternalMods.java L15-21: "Kotlin" 2.3.20
 *     and "MindustryX" itself). The port counts the persisted user mods
 *     (mods/loader getLoadStates(), recorded during the boot 'mods' stage)
 *     plus the same 2 internal mods.
 *   - Window icon: patch 0003-CS-MindustryX-Version-Icon.patch L171-172
 *     changes `setWindowIcon(..., "icons/icon.png")` → `"icon.png"` — i.e.
 *     MindustryX/assets/icon.png (64x64). Also fixed at window creation.
 *
 * Port wiring:
 *   - vanilla: the static "Mindustry" title comes from the server-rendered
 *     <title> (app/layout.tsx metadata — the SdlConfig equivalent), and the
 *     favicon from its `icons` field; this manager does NOTHING at runtime in
 *     vanilla mode (Java has no title code after window creation either).
 *   - mdtx (`?mdtx=true`): `initTitleManager()` swaps the favicon to the
 *     MindustryX icon (the setWindowIcon patch) and `updateTitleFrame()`
 *     re-runs `updateTitle()` each app frame. MindustryX's `Hooks` is an
 *     ApplicationListener added to the app, but the port's WebApplication
 *     keeps a single listener (launcher.ts's ClientLauncher equivalent), so
 *     the per-frame hook is invoked from there — a no-op outside mdtx mode.
 */
import Core from '@/game/core';
import { mdtxEnabled } from '@/game/mindustry/core/vars';
import { mdt, MDTX_VERSION } from '@/game/mods/mdtx/mdtx-bundle';

/** InternalMods.java L15-21 — "Kotlin" + "MindustryX", always present. */
const INTERNAL_MODS = 2;

/** User mods recorded during the boot 'mods' stage (getLoadStates()), plus the
 * internal mods. Baseline = the internal pair only (fresh install → "2/2",
 * matching a fresh MindustryX desktop). */
let modCounts = { enabled: INTERNAL_MODS, total: INTERNAL_MODS };

/** Hooks.java L109 `private static String lastTitle;` */
let lastTitle: string | null = null;

/** windowTitle() — count(enabled)/size from `Vars.mods.getMods()` (Hooks.java
 * L113-114). Fetched once at init: Java's mod list only changes on a mods
 * reload, and the port's mod import path also requires a page reload
 * (mods-dialog.ts "reload required") — per-frame re-querying is pointless. */
function loadModCounts(): void {
  void import('@/game/mods/loader')
    .then(({ getLoadStates }) => {
      let enabled = 0;
      let total = 0;
      for (const mod of getLoadStates().values()) {
        total++;
        if (mod.enabled) enabled++;
      }
      modCounts = { enabled: enabled + INTERNAL_MODS, total: total + INTERNAL_MODS };
    })
    .catch(() => {
      // mod store unavailable → initMods() already logged it; an empty mods
      // list is the honest count (Java: no mod directory → 2/2 too).
    });
}

/** Hooks.java L111-119 updateTitle() — mdtx mode only. */
function updateTitle(): void {
  // Hooks.java L112: if(Core.graphics == null) return;
  const graphics = Core.graphics;
  if (graphics == null) return;

  // windowTitle(version, enabledMods, totalMods, width, height) — UiTextBundle
  // .kt L32-33 / UiTextBundleEn.kt L26-27, via the port's mdtx string table.
  const title = mdt(
    'mdtx.windowTitle',
    MDTX_VERSION,
    modCounts.enabled,
    modCounts.total,
    graphics.width,
    graphics.height,
  );

  if (title !== lastTitle) {
    lastTitle = title;
    // Core.graphics.setTitle — WebGraphics.setTitle (platform/graphics.ts
    // L82-83) is the port's `document.title` write.
    graphics.setTitle(title);
  }
}

/**
 * setWindowIcon — DesktopLauncher.java L112-114 (vanilla "icons/icon.png",
 * patch 0003 L171-172 for MindustryX "icon.png"). Vanilla gets its favicon
 * from the server-rendered metadata link (present before any JS, exactly like
 * the SDL window icon exists before the loading screen); mdtx mode swaps it
 * at the first JS tick (the URL param is only knowable client-side — SSR
 * cannot see ?mdtx=, so the vanilla icon paints for the pre-boot instant;
 * documented deviation from "from process start").
 */
function applyFavicon(href: string): void {
  if (typeof document === 'undefined') return;
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (link == null) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.appendChild(link);
  }
  if (!link.href.endsWith(href)) link.href = href;
}

/**
 * Called once from bootGame() before the asset queue starts — the earliest
 * client-side point that corresponds to "window creation" (the title/icon
 * exist before the Java loading screen paints).
 *
 * Vanilla: no-op for the title (the static "Mindustry" <title> and favicon
 * already come from app/layout.tsx metadata — DesktopLauncher.java L54/L113).
 * mdtx: swap the favicon to the MindustryX icon and compute the first title.
 */
export function initTitleManager(): void {
  if (!mdtxEnabled) return;
  applyFavicon('/favicon-mdtx.png');
  loadModCounts();
  updateTitle(); // first-frame value immediately (Hooks.update's first run)
}

/**
 * Per-frame hook — MindustryX Hooks.java L79-88 `update() → updateTitle()`.
 * Invoked from the port's single app listener (boot/launcher.ts update());
 * no-op in vanilla mode, mirroring the vanilla launcher having no per-frame
 * title code at all.
 */
export function updateTitleFrame(): void {
  if (!mdtxEnabled) return;
  updateTitle();
}
