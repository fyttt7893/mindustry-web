/**
 * Vars + Version + Platform — port of mindustry.Vars, mindustry.core.Version
 * and mindustry.core.Platform (v159.7), with the web Platform implementation.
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
import { Color } from '@/game/arc/graphics/color';
import { state } from './state';
import { Team } from './teams';

// ===========================================================================
// Version (mindustry.core.Version) — fixed values for the official v159.7
// release (gradle: versionNumber '8', versionType 'official', versionModifier
// 'release'; build id "159.7" -> build 159, revision 7).
// ===========================================================================

export const Version = {
  /** Build type. 'official' for official releases. */
  type: 'official' as string,
  /** Build modifier, e.g. 'alpha' or 'release'. */
  modifier: 'release' as string,
  /** Git commit hash (short). */
  commitHash: 'c9686eb5',
  /** Date that this version was built. */
  buildDate: 'unknown',
  /** Full version number string, e.g. '159.7'. */
  number: '159.7',
  /** Major version number (Java Version.number, from gradle versionNumber). */
  major: 8,
  /** Build number, e.g. '43'. set to '-1' for custom builds. */
  build: 159,
  /** Revision number. Used for hotfixes. Does not affect server compatibility. */
  revision: 7,
  /** Whether the Steam version of the game is requested. */
  isSteam: false,
  /** Whether version loading is enabled. */
  enabled: true,

  /** Java reads version.properties at runtime; this port ships the official v159.7 values fixed. */
  init(): void {
    // no-op: values above are the v159.7 release values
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

function detectMobile(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

/** Loads (and falls back for) the player name from settings (Control.createPlayer). */
export function loadName(): void {
  const stored = appSettings().getString('name', '');
  Vars.player.name = stored.length > 0 ? stored : 'Player';
}

export const Vars = {
  /** main application name, capitalized */
  appName: 'Mindustry',
  /** the local player */
  player: new Player(),
  /** whether the game is running on a mobile device (touch/coarse pointer) */
  mobile: detectMobile(),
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

// apply the stored player name at import time (Java: Control.createPlayer)
loadName();
