/**
 * Vars + Version + Platform — port of mindustry.Vars, mindustry.core.Version
 * and mindustry.core.Platform, with the web Platform implementation.
 * Version data upgraded to the official v160.8 release (W20-A4).
 *
 * `Vars` mirrors the Java static field subset used by the port: player info,
 * platform flags, directories and version. Values that Java assigns in
 * `Vars.init()` (which runs after app setup) are exposed as lazy getters so
 * they work no matter when this module is imported (tests, SSR, boot).
 */
import { Core } from '@/game/core';
import { Fi, WebFiles } from '@/game/arc/files/fi';
import { settings as sharedSettings, Settings } from '@/game/arc/settings';
import { base64Encode } from '@/game/arc/util/io';
import { Scl } from '@/game/arc/util/math';
import { Color } from '@/game/arc/graphics/color';
import { state } from './state';
import { Team } from './teams';

// ===========================================================================
// Version (mindustry.core.Version) — fixed values for the official v160.8
// release (gradle: versionNumber '8', versionType 'official', versionModifier
// 'release'; build id "160.8" -> build 160, revision 8).
// Java: v160.8 tag 19a0f40 "Fixed #12776" (2026-11-18 release); gradle
// versionNumber/versionModifier/versionType unchanged from v159.7.
// ===========================================================================

export const Version = {
  /** Build type. 'official' for official releases. */
  type: 'official' as string,
  /** Build modifier, e.g. 'alpha' or 'release'. */
  modifier: 'release' as string,
  /** Git commit hash (short). v160.8 release commit. */
  commitHash: '19a0f40d',
  /** Date that this version was built. */
  buildDate: 'unknown',
  /** Full version number string, e.g. '160.8'. */
  number: '160.8',
  /** Major version number (Java Version.number, from gradle versionNumber). */
  major: 8,
  /** Build number, e.g. '43'. set to '-1' for custom builds. */
  build: 160,
  /** Revision number. Used for hotfixes. Does not affect server compatibility. */
  revision: 8,
  /** Whether the Steam version of the game is requested. */
  isSteam: false,
  /** Whether version loading is enabled. */
  enabled: true,

  /** Java reads version.properties at runtime; this port ships the official v160.8 values fixed. */
  init(): void {
    // no-op: values above are the v160.8 release values
  },

  /** @return whether the current game version is greater than the specified version string, e.g. "120.1". */
  isAtLeast(str: string): boolean {
    return Version.isAtLeastBuild(Version.build, Version.revision, str);
  },

  /** @return whether the version numbers are greater than the specified version string, e.g. "120.1". */
  isAtLeastBuild(build: number, revision: number, str: string | null): boolean {
    if (build <= 0 || str === null || str.length === 0) return true;
    const dot = str.indexOf('.');
    if (dot !== -1) {
      const major = parseIntSafe(str.substring(0, dot), 0);
      const minor = parseIntSafe(str.substring(dot + 1), 0);
      return build > major || (build === major && revision >= minor);
    }
    return build >= parseIntSafe(str, 0);
  },

  buildString(): string {
    return Version.build < 0 ? 'custom' : String(Version.build) + (Version.revision === 0 ? '' : '.' + Version.revision);
  },

  /** get menu version without colors */
  combined(): string {
    if (Version.build === -1) {
      return 'custom build';
    }
    return (
      (Version.type === 'official' ? Version.modifier : Version.type) +
      ' build ' +
      Version.build +
      (Version.revision === 0 ? '' : '.' + Version.revision) +
      (Version.commitHash === 'unknown' ? '' : ' (' + Version.commitHash + ')')
    );
  },
};

function parseIntSafe(s: string, def: number): number {
  const n = parseInt(s, 10);
  return Number.isFinite(n) ? n : def;
}

// ===========================================================================
// Player (mindustry.entities.comp.PlayerComp subset)
// ===========================================================================

/** Minimal player — the entities wave extends this with unit control. */
export class Player {
  /** Java PlayerComp default is "frog" until loadName()/settings apply. */
  public name = 'frog';
  public team: Team = Team.sharded;
  /** ReadOnly Unit in Java. */
  public unit: unknown | null = null;
  public id = 0;
  public admin = false;
  /** transient NetConnection. */
  public con: unknown | null = null;
  public locale = 'en';
  public color = new Color();
  /** Java PlayerComp.boosting (@SyncLocal) — boost input for canBoost units. */
  public boosting = false;
}

// ===========================================================================
// Platform (mindustry.core.Platform) — web implementation
// ===========================================================================

/** File description for shareFile (Java passes a Fi; the web only needs name+bytes). */
export interface SharedFile {
  name: string;
  bytes: Uint8Array;
}

/** Parameters for showFileChooser (mindustry.ui.FileChooser.FileChooserParams subset). */
export interface FileChooserParams {
  title?: string;
  /** file extensions / mime types to accept, e.g. ['.msav', '.msch'] */
  filters?: string[];
  multiple?: boolean;
  onSelect: (file: File) => void;
}

/** Platform interface subset used by the port (mindustry.core.Platform). */
export interface Platform {
  /** Must be a base64 string 8 bytes in length. */
  getUUID(): string;
  /** Download a file to the user (iOS share menu in Java). */
  shareFile(file: SharedFile): void;
  /** Open a native file picker; the callback receives the picked file. */
  showFileChooser(params: FileChooserParams | ((file: File) => void), filters?: string[]): void;
  /** Update discord RPC. */
  updateRPC(): void;
  /** Hide the app. Android only. */
  hide(): void;
}

/** Web implementation of the Platform interface. */
export class WebPlatform implements Platform {
  /** Random 8-byte base64 uuid persisted in settings under 'uuid'. */
  getUUID(): string {
    const s = appSettings();
    let uuid = s.getString('uuid', '');
    if (uuid.length === 0) {
      const result = new Uint8Array(8);
      if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
        crypto.getRandomValues(result);
      } else {
        for (let i = 0; i < 8; i++) result[i] = Math.floor(Math.random() * 256);
      }
      uuid = base64Encode(result);
      s.putString('uuid', uuid);
      return uuid;
    }
    return uuid;
  }

  /** Downloads the file via a Blob URL + anchor click. */
  shareFile(file: SharedFile): void {
    if (typeof document === 'undefined') return;
    const blob = new Blob([file.bytes as unknown as BlobPart], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 1000);
  }

  /** Hidden <input type="file"> chooser. */
  showFileChooser(params: FileChooserParams | ((file: File) => void), filters?: string[]): void {
    if (typeof document === 'undefined') return;
    const p: FileChooserParams = typeof params === 'function' ? { onSelect: params } : params;
    const input = document.createElement('input');
    input.type = 'file';
    input.style.display = 'none';
    const accept = filters ?? p.filters;
    if (accept !== undefined && accept.length > 0) input.accept = accept.join(',');
    if (p.multiple === true) input.multiple = true;
    input.addEventListener('change', () => {
      const file = input.files !== null && input.files.length > 0 ? input.files[0] : null;
      if (file !== null) p.onSelect(file);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  }

  /** Reads a local file picked by the user (web replacement for Fi reads). */
  readFile(cons: (file: File) => void, filters?: string[]): void {
    this.showFileChooser(cons, filters);
  }

  /** Writes bytes to the user's disk as a download (web replacement for Fi writes). */
  writeFile(name: string, bytes: Uint8Array): void {
    this.shareFile({ name, bytes });
  }

  updateRPC(): void {
    // no RPC on web
  }

  hide(): void {
    // cannot hide a web app
  }
}

export const platform: Platform = new WebPlatform();

// ===========================================================================
// Vars (mindustry.Vars subset)
// ===========================================================================

const fallbackFiles = new WebFiles();

function files(): WebFiles {
  return Core.files ?? fallbackFiles;
}

/** Mindustry's Core.settings equivalent — shared localStorage-backed instance until boot mounts Core.settings. */
export function appSettings(): Settings {
  return (Core.settings as Settings | null) ?? sharedSettings;
}

/** Forced device mode (round-7 item 13): the `?device=mobile|desktop` URL query
 *  param. Highest priority — wins over auto-detection. No persistence: the mode
 *  is read ONCE at module load; switching requires a page RELOAD (the whole UI
 *  tree, input handler and styles branch on `Vars.mobile` at construction time).
 *  Web equivalent of Java Vars.testMobile (Vars.java L200-203 "if true, game is
 *  set up in mobile mode, even on desktop. used for debugging"; Vars.java L378
 *  `mobile = Core.app.isMobile() || testMobile`) — a forced param, not a saved
 *  setting, so QA/development can A-B both input schemes. */
export type ForcedDevice = 'mobile' | 'desktop' | null;

function readForcedDevice(): ForcedDevice {
  if (typeof window === 'undefined' || window.location == null) return null;
  try {
    const value = new URLSearchParams(window.location.search).get('device');
    return value === 'mobile' || value === 'desktop' ? value : null;
  } catch {
    return null;
  }
}

/** The forced mode from `?device=` (null = auto-detect). */
export const forcedDevice: ForcedDevice = readForcedDevice();

/**
 * W20-A3 (New Req 1): `?mdtx=true` — enable the MindustryX client-QoL mod
 * layer (src/game/mods/mdtx, ported from TinyLake/MindustryX). Same pattern
 * as `?device=` above: read ONCE at module load (reload-only). The mod is a
 * DYNAMIC import in boot/launcher.ts gated on this flag, so when it is
 * false/absent none of the mod code is fetched, imported or executed — zero
 * behavior difference and zero import side effects for vanilla play.
 * Accepted truthy values: "true", "1", "yes" (case-insensitive).
 */
function readMdtxEnabled(): boolean {
  if (typeof window === 'undefined' || window.location == null) return false;
  try {
    const value = new URLSearchParams(window.location.search).get('mdtx');
    if (value === null) return false;
    const v = value.toLowerCase();
    return v === 'true' || v === '1' || v === 'yes';
  } catch {
    return false;
  }
}

/** Whether the MindustryX mod layer activates for this page load (W20-A3). */
export const mdtxEnabled: boolean = readMdtxEnabled();

/**
 * Auto-detection (used only when `?device=` is absent). Java: `mobile` is a
 * BUILD/platform flag (Core.app.isMobile() — the Android/iOS builds; Vars.java
 * L378). The web equivalent is the device's PRIMARY input + UA:
 *  1. '(pointer: coarse)' — the primary pointer is touch (phones/tablets).
 *  2. Mobile UA strings (Android/iPhone/iPad/…/Mobile).
 *  3. iPadOS 13+ masquerades as desktop Safari: Macintosh UA + multi-touch.
 *  4. Legacy 'ontouchstart' — only when there is NO fine pointer at all
 *     (touchscreen laptops keep a fine primary pointer and stay desktop).
 * Reload-only: like the forced param, the result is fixed for the page load.
 */
function autoDetectMobile(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) {
      return true;
    }
  } catch { /* matchMedia unavailable — fall through */ }
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const ua = nav?.userAgent ?? '';
  if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua)) {
    return true;
  }
  // iPadOS desktop-mode Safari: Macintosh UA with >1 touch points.
  const touchPoints = nav?.maxTouchPoints ?? 0;
  if (/Macintosh/.test(ua) && touchPoints > 1) return true;
  // Legacy touch signal, only without a fine primary pointer.
  if ('ontouchstart' in window) {
    try {
      if (typeof window.matchMedia !== 'function' || !window.matchMedia('(pointer: fine)').matches) {
        return true;
      }
    } catch { return true; }
  }
  return false;
}

/** Loads (and falls back for) the player name from settings (Control.createPlayer). */
export function loadName(): void {
  const stored = appSettings().getString('name', '');
  Vars.player.name = stored.length > 0 ? stored : 'Player';
}

/**
 * The mobile-only 'keyboard' pref (Java SettingsMenuDialog.java L378-386: on
 * mobile builds, checking "keyboard" swaps in DesktopInput). Boot-time tier
 * per W14-M2b: `?device=` > settings 'keyboard' > UA auto-detect. The port's
 * input mode is boot-fixed (no runtime control.setInput swap), so a saved
 * keyboard=true boots desktop input/UI on a touch device; toggling back =
 * `?device=mobile` or unchecking the pref + reload.
 */
function keyboardPref(): boolean {
  try {
    return appSettings().getBool('keyboard', false);
  } catch {
    return false;
  }
}

export const Vars = {
  /** main application name, capitalized */
  appName: 'Mindustry',
  /** the local player */
  player: new Player(),
  /**
   * Whether the game is running in mobile input/UI mode (Java Vars.mobile,
   * Vars.java L378 `mobile = Core.app.isMobile() || testMobile`). Three-way
   * model (round-7 item 13a): `?device=mobile|desktop` FORCES the mode
   * (highest priority); then a saved mobile 'keyboard' pref boots desktop
   * mode (see keyboardPref); otherwise auto-detected from pointer type + UA
   * (see autoDetectMobile). Reload-only — dynamic changes (e.g. folding a
   * convertible) are NOT tracked; the flag is read once at module load.
   */
  mobile: forcedDevice === 'mobile' ? true : forcedDevice === 'desktop' ? false : !keyboardPref() && autoDetectMobile(),
  /** The `?device=` override behind `mobile` ('mobile' | 'desktop' | null = auto). */
  forcedDevice,
  /** whether the game is running on a headless server */
  headless: false,
  /** whether the graphical game client has loaded */
  clientLoaded: false,
  /** web-port flag: a world is currently being loaded */
  loading: false,
  /** default server port (Java name: port) */
  port: 6567,
  defaultServerPort: 6567,
  /** whether mods are enabled */
  modsEnabled: true,
  /** whether the steam version is enabled */
  steam: false,
  /** web-port flag: discord presence available */
  discord: false,
  /** min game version for all mods */
  minModGameVersion: 136,
  /** min game version for java mods specifically */
  minJavaModGameVersion: 154,
  /** size of tiles in units */
  tilesize: 8,
  /** size of one tile payload (^2) */
  tilePayload: 8 * 8,
  /** maximum size of any block */
  maxBlockSize: 16,
  /** maximum player name length in bytes */
  maxNameLength: 40,
  /** max chat message length */
  maxTextLength: 150,
  /** max ping marker text length */
  maxPingTextLength: 40,
  /** default range for building */
  buildingRange: 220,
  /** range for moving items */
  itemTransferRange: 220,
  /** range for moving items for logic units */
  logicItemTransferRange: 45,
  /** maximum distance between mine and core that supports automatic transferring */
  mineTransferRange: 220,
  /** min armor fraction damage */
  minArmorDamage: 0.1,
  /** map file extension */
  mapExtension: 'msav',
  /** save file extension */
  saveExtension: 'msav',
  /** schematic file extension */
  schematicExtension: 'msch',
  /** list of built-in servers (none in the web port) */
  defaultServers: [] as never[],
  /** the GameState singleton */
  state,
  /** version info */
  Version,

  /** current player name; setter persists to settings. */
  get name(): string {
    return this.player.name;
  },
  set name(value: string) {
    this.player.name = value;
    appSettings().putString('name', value);
  },

  /** random per-install uuid (platform.getUUID()). */
  get uuid(): string {
    return platform.getUUID();
  },

  /** application data directory (Java: settings.getDataDirectory()). */
  get dataDirectory(): Fi {
    return files().dataDirectory;
  },
  /** data subdirectory used for saves */
  get saveDirectory(): Fi {
    return this.dataDirectory.child('saves/');
  },
  /** data subdirectory used for custom maps (Java name: customMapDirectory) */
  get customMapDirectory(): Fi {
    return this.dataDirectory.child('maps/');
  },
  /** alias matching the task contract */
  get mapDirectory(): Fi {
    return this.customMapDirectory;
  },
  /** data subdirectory used for custom map previews */
  get mapPreviewDirectory(): Fi {
    return this.dataDirectory.child('previews/');
  },
  /** data subdirectory used for screenshots */
  get screenshotDirectory(): Fi {
    return this.dataDirectory.child('screenshots/');
  },
  /** tmp subdirectory for map conversion */
  get tmpDirectory(): Fi {
    return this.dataDirectory.child('tmp/');
  },
  /** data subdirectory used for mods */
  get modDirectory(): Fi {
    return this.dataDirectory.child('mods/');
  },
  /** data subdirectory used for schematics */
  get schematicDirectory(): Fi {
    return this.dataDirectory.child('schematics/');
  },
  /** data subdirectory used for bleeding edge build versions */
  get bebuildDirectory(): Fi {
    return this.dataDirectory.child('be_builds/');
  },
  /** directory for extracted assets */
  get assetCacheDirectory(): Fi {
    return this.dataDirectory.child('assetCache');
  },
  /** local cache of server list */
  get serverCacheFile(): Fi {
    return this.dataDirectory.child('server_list.json');
  },
};

// W14-M2b wiring patch: apply the mobile UI scale EARLY — graphics/renderer.ts
// evaluates `export const renderer = new RendererImpl()` at module load and
// reads Scl (targetscale), before ui/mobileui.ts's applyMobileScl() runs.
// arc Scl.java L20-34 mobile branch (addition=0, product=1 per Vars.java L516):
// max(round((density/1.5)/0.5)*0.5, 1). Desktop keeps Scl=1 (byte-identical).
// W15-P2 (W15-R3b CRITICAL #1): Java's density multiplies LOGICAL sizes in the
// PHYSICAL-pixel space (AndroidGraphics.getWidth() = surface px); this port's
// UI/scene space is CSS px (= physical/dpr, webapp.ts graphics.setSize), so the
// Java formula must be divided by dpr to land on the same on-screen fractions
// (dpr 1 → Scl 1, desktop unchanged; dpr 2.625 → 0.762; dpr 3 → 0.667).
if (Vars.mobile && typeof window !== 'undefined' && typeof window.devicePixelRatio === 'number') {
  const dpr = window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
  Scl.set(Math.max(Math.round((dpr / 1.5) / 0.5) * 0.5, 1) / dpr); // /dpr: CSS-px space ≡ Java physical/dpr
}

// Boot global for arc-layer consumers (arc/scene tooltip offset) that must not
// import mindustry/vars (strict arc→mindustry import boundary; same pattern as
// __mindustryBundle).
(globalThis as unknown as { __mindustryMobile__?: boolean }).__mindustryMobile__ = Vars.mobile;

// apply the stored player name at import time (Java: Control.createPlayer)
loadName();

// Java Control.loadSync L370: player.color.set(Core.settings.getInt("color-0"))
// — the setting's default is playerColors[8].rgba() = 0xffa108ff (Control.java
// L336, Vars.java L145-161 playerColors). Without this the ConnectPacket color
// (dialogs.ts joinNet packet) is the module-default black 000000ff: the
// server's chat echo "[#000000FF]<name>" and the player-list row render black
// (W24-4 fix — real-server evidence: server.log echo carried #000000FF).
Vars.player.color.rgba8888(appSettings().getInt('color-0', 0xffa108ff));
