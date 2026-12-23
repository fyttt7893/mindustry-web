/**
 * PlayerListFragment — 1:1 port of mindustry.ui.fragments.PlayerListFragment
 * (v160.8), plus the net-player registry that stands in for `Groups.player`
 * while the in-world entity sync (W23-I scope) is unported.
 *
 * Java source: mindustry/core/src/mindustry/ui/fragments/PlayerListFragment.java
 * (verified v160.8; every reference below is file+line of THAT file):
 *  - build(parent) L30-74: fill → cont "playerlist", visible flag, update gate
 *    `!(net.active() && state.isGame()) → visible=false` (L36-38), 20-tick
 *    Interval rebuild (L41-47), Tex.buttonTrans pane (L50): count label
 *    `players.single`/`players` (L51), search field `players.search`
 *    maxLength maxNameLength (L54), scroll pane scrollX(false) (L58), bottom
 *    menu `server.bans`/`server.admins` (disabled net.client()) + `close`
 *    (L61-68), pane touchable enabled margin 14 minWidth 360 (L70).
 *  - rebuild() L76-258: h=50 (L81); sort by team then !admin (L87); search
 *    filter Strings.stripColors(name).toLowerCase() contains query (L88-90);
 *    row = iconTable (team-color border, Lines.stroke(Scl.scl(4)) rect, hover
 *    colorMul 1.3 — L104-114) + Image(user.icon()) (L123), name
 *    `"[#" + user.color().toString().toUpperCase() + "]" + user.name()`
 *    outlineLabel wrap (L135), background Tex.underline (L137), Icon.admin
 *    visible user.admin (L139); client votekick hammer — !local && !admin &&
 *    ≥3 players && same team (L240-246) → textInput "@votekick.reason" →
 *    "/votekick #<id> <reason>" (L244-245); row width 470 desktop / 350
 *    mobile, height h+14 (L249); notfound `players.notfound` (L253-255).
 *  - toggle() L260-268: visible flip; hide → keyboardFocus null +
 *    search.clearText.
 *
 * v160.8 has NO ping column in the player list (rows show unit icon/name/
 * admin mark only — ping display existed in v4-era lists and was removed;
 * TraceDialog.java L19-66 shows no ping either). The task text mentions ping:
 * the port keeps ping in the data model (future in-world sync) but does NOT
 * render a fabricated column — 铁律: no invented UI structure.
 *
 * Desktop toggling is Java DesktopInput.java L233-234 (Tab, gated on
 * net.active() + keyboard focus inside the list/minimap only); the mobile HUD
 * pause button swaps to Icon.players in net mode (HudFragment.java L406-420).
 * Both bindings live in hud.ts / mobileui.ts.
 *
 * In-world sync gap (documented): remote players would arrive as
 * EntitySnapshot Player entities; the registry below is seeded from the world
 * stream's local PlayerComp (network-io.ts readNetPlayer) and — for offline UI
 * work — a clearly-marked mock seeder. Packet 88 (Call.playerDisconnect)
 * removes entries. No game code path seeds mocks.
 */
import { Core } from '@/game/core';
import { Group, ClickListener } from '@/game/arc/scene/element';
import { Align } from '@/game/arc/scene/element';
import { Table } from '@/game/arc/scene/table';
import { Label, TextField, ImageButtonStyle, Image } from '@/game/arc/scene/widgets';
import { Dialog } from '@/game/arc/scene/dialog';
import type { Drawable } from '@/game/arc/scene/drawable';
import { TextureRegionDrawable } from '@/game/arc/scene/drawable';
import { Color } from '@/game/arc/graphics/color';
import { TextureRegion } from '@/game/arc/graphics/region';
import { Draw, Lines } from '@/game/arc/graphics/batch';
import { KeyCode } from '@/game/arc/input/input';
import { Scl } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { Team } from '@/game/mindustry/core/teams';
import { netActive } from '@/game/mindustry/net/net-client';
import { Styles, Pal } from './styles';
import { Icon } from './icons';
import { UI, labelStyle } from './ui';
import { bundleGet, bundleFormat } from './dialogs';
// W23-DR — minimapfrag.elem is part of the Tab focus gate (DesktopInput.java
// L233); static import is cycle-safe: dialogs-players' module body only
// constructs PlayerListFragmentImpl (no hud/ui reads at init).
import { minimapfrag } from './hud';

// ---------------------------------------------------------------------------
// The net player registry (Groups.player stand-in)
// ---------------------------------------------------------------------------

/** One Groups.player entry (PlayerComp subset the list renders). */
export interface NetPlayerEntry {
  /** Entity id (player.id()). */
  id: number;
  name: string;
  /** Player color as bare hex (Java color.toString().toUpperCase()). */
  colorHex: string;
  /** Team id (Team.get(byte)). */
  teamId: number;
  admin: boolean;
  /** Unit type content name for the row icon (PlayerComp.icon()). */
  unitName: string;
  /** The local player (player.isLocal()). */
  isLocal: boolean;
  /**
   * Round-trip ping in ms, -1 = unknown. Displayed nowhere in v160.8 (see
   * header) — carried for the in-world sync wave.
   */
  ping: number;
}

const registry: NetPlayerEntry[] = [];
/** Mock mode: offline UI testing (acceptance evidence). No game path sets it. */
let mockNetActive = false;

/** The registry (a fresh copy; PlayerListFragment.players L84-85 copy). */
export function netPlayerList(): readonly NetPlayerEntry[] {
  return registry.slice();
}

/** Java coloredName() markup — PlayerComp.java L454-456. */
export function netPlayerColoredName(entry: NetPlayerEntry): string {
  return `[#${entry.colorHex}]${entry.name}`;
}

/** arc Strings.stripColors: removes all [...] markup tags. */
function stripColors(text: string): string {
  return text.replace(/\[[^\]]*\]/g, '');
}

/** Java Color.toString() → bare "rrggbbaa" hex (uppercase, no '#'). */
export function colorHexOf(color: Color): string {
  const to2 = (v: number) => Math.round(v * 255).toString(16).padStart(2, '0');
  return `${to2(color.r)}${to2(color.g)}${to2(color.b)}${to2(color.a)}`.toUpperCase();
}

/**
 * NetClient.reset() analog for the registry: the join's world stream rewrote
 * Vars.player (readNetPlayer) — re-seed the local row from it. Called by the
 * JoinDialog handlers on world load / disconnect.
 */
export function resetNetPlayers(): void {
  registry.length = 0;
  registry.push({
    id: Vars.player.id,
    name: Vars.player.name,
    colorHex: colorHexOf(Vars.player.color),
    teamId: Vars.player.team.id,
    admin: Vars.player.admin,
    unitName: playerUnitName(),
    isLocal: true,
    ping: -1,
  });
}

/** Local player's unit content name (PlayerComp.icon() → alpha fallback). */
function playerUnitName(): string {
  const unit = Vars.player.unit as { type?: { name?: string }; dead?: boolean } | null;
  if (unit == null || unit.dead === true) return 'alpha';
  return typeof unit.type?.name === 'string' ? unit.type.name : 'alpha';
}

/**
 * Call.playerDisconnect(id) — NetClient.java L516-521 removes the entity.
 * Returns whether an entry was actually removed.
 */
export function removeNetPlayer(id: number): boolean {
  const index = registry.findIndex((p) => p.id === id && !p.isLocal);
  if (index === -1) return false;
  registry.splice(index, 1);
  return true;
}

/** In-world sync hook: add/update a remote player row. */
export function upsertNetPlayer(entry: Omit<NetPlayerEntry, 'isLocal'>): void {
  const index = registry.findIndex((p) => p.id === entry.id && !p.isLocal);
  if (index === -1) {
    registry.push({ ...entry, isLocal: false });
  } else {
    registry[index] = { ...entry, isLocal: false };
  }
}

/**
 * DEV/TEST ONLY — a plausible server roster for offline UI work (the real
 * connection path is W23-I's). Mirrors what EntitySnapshot would populate:
 * mixed teams, an admin, distinct colors. No game code path calls this.
 */
export function seedMockNetPlayers(): void {
  mockNetActive = true;
  resetNetPlayers();
  const localId = registry[0].id;
  upsertNetPlayer({
    id: localId + 1, name: 'Pro424', colorHex: 'FDB660FF', teamId: 0,
    admin: true, unitName: 'flare', ping: 42,
  });
  upsertNetPlayer({
    id: localId + 2, name: 'Sh1penok', colorHex: '6BFF63FF', teamId: 0,
    admin: false, unitName: 'dagger', ping: 88,
  });
  upsertNetPlayer({
    id: localId + 3, name: 'BLUEx-K', colorHex: '4AA8FDFF', teamId: 5,
    admin: false, unitName: 'nova', ping: 121,
  });
  upsertNetPlayer({
    id: localId + 4, name: 'Reds6', colorHex: 'FF5C5CFF', teamId: 1,
    admin: false, unitName: 'pulsar', ping: 63,
  });
}

/** Clears the mock flag (a real connection's handlers call this). */
export function clearMockNet(): void {
  mockNetActive = false;
}

/** Java `net.active() && state.isGame()` (L36) — mock-aware for offline tests. */
export function playerListNetActive(): boolean {
  return (netActive() || mockNetActive) && state.isGame;
}

// ---------------------------------------------------------------------------
// The fragment
// ---------------------------------------------------------------------------

/** Tex.buttonTrans (atlas "button-trans"; Tex.java static block). */
let buttonTrans: Drawable | null = null;
function buttonTransDrawable(): Drawable {
  if (buttonTrans == null) {
    const region = Core.atlas?.opt('button-trans') ?? null;
    buttonTrans = region != null ? new TextureRegionDrawable(region) : Styles.black3;
  }
  return buttonTrans;
}

/** arc.util.Interval(20) — Time.time-based 20-tick rebuild cadence. */
class Interval {
  private lastTime = 0;
  constructor() {
    this.lastTime = Time.time;
  }
  get(timeout: number): boolean {
    if (Time.time - this.lastTime >= timeout) {
      this.lastTime = Time.time;
      return true;
    }
    return false;
  }
}

/** contentUiIconRegion ('unit', name) — inlined from hud.ts to avoid a hud cycle. */
function unitIconRegion(name: string): TextureRegion | null {
  const atlas = Core.atlas;
  if (atlas == null) return null;
  const ui = atlas.opt(`unit-${name}-ui`);
  if (ui != null) return ui;
  for (const key of [`unit-${name}-full`, `${name}-full`, name, `unit-${name}`, `${name}1`]) {
    const r = atlas.opt(key);
    if (r != null) return r;
  }
  return null;
}

export class PlayerListFragmentImpl {
  /** Java content table (marginRight/marginLeft 13 — L24). */
  readonly content = new Table();
  private visibleFlag = false;
  private timer = new Interval();
  private search: TextField | null = null;
  private players: NetPlayerEntry[] = [];

  /** Java Group.fill(cont → ...): the fillParent table under the HUD group. */
  private cont: Table | null = null;

  build(parent: Group): void {
    if (this.cont != null) return;
    this.content.marginRight(13);
    this.content.marginLeft(13);
    // Java L31: content.name = "players".
    this.content.name = 'players';

    const cont = new Table();
    cont.setFillParent(true);
    cont.name = 'playerlist';
    parent.addChild(cont);
    this.cont = cont;

    cont.setVisible(() => this.visibleFlag);
    cont.update(() => {
      // Java L35-48: hidden unless net.active() && state.isGame(); while
      // visible, a 20-tick Interval rebuilds the rows.
      if (!playerListNetActive()) {
        this.visibleFlag = false;
        return;
      }
      if (this.visibleFlag && this.timer.get(20)) {
        this.rebuild();
        // Java L43: content.pack() — re-fit the rows' table to its new
        // pref size inside the same-frame layout (arc hack, PlayerListFragment
        // L41-47).
        this.content.pack();
      }
    });

    cont.table(buttonTransDrawable(), (pane) => {
      // Java L51: count label — bundle players.single / players, with
      // Groups.player.size() — the UNFILTERED total (the search filter only
      // affects the rows, never the header count; L88-90 retainAll runs after
      // the label supplier reads the live group).
      pane.label(() => bundleFormat(
        netPlayerList().length === 1 ? 'players.single' : 'players',
        [netPlayerList().length],
      ));
      pane.row();

      // Java L54: search field, rebuild on change, grow + pad(8), message
      // text players.search, maxLength maxNameLength.
      const searchCell = pane.field('', () => {
        this.rebuild();
      }).grow().pad(8).name('search');
      this.search = searchCell.get();
      this.search.setMaxLength(Vars.maxNameLength);
      this.search.setMessageText(bundleGet('players.search'));

      pane.row();
      // Java L58: pane.pane(content).grow().scrollX(false).
      pane.pane(this.content).grow().scrollX(false);
      pane.row();

      // Java L61-68: bans/admins (disabled for clients) + close.
      pane.table((menu) => {
        menu.defaults().growX().height(50).fillY();
        menu.name = 'menu';
        menu.button(bundleGet('server.bans'), () => {
          UI.showInfo(bundleGet('server.bans.none'));
        }).disabled(() => netActive());
        menu.button(bundleGet('server.admins'), () => {
          UI.showInfo(bundleGet('server.admins.none'));
        }).disabled(() => netActive());
        menu.button(bundleGet('close'), () => this.toggle());
      }).margin(0).pad(10).growX();
    }).touchable('enabled').margin(14).minWidth(360);

    this.rebuild();
  }

  /** Whether the list is currently shown. */
  shown(): boolean {
    return this.visibleFlag;
  }

  /** PlayerListFragment.toggle() L260-268. */
  toggle(): void {
    this.visibleFlag = !this.visibleFlag;
    if (this.visibleFlag) {
      this.rebuild();
    } else {
      Core.scene?.setKeyboardFocus(null);
      this.search?.setText('');
    }
  }

  /** Force-open (dev/test API for the acceptance evidence). */
  show(): void {
    if (!this.visibleFlag) this.toggle();
  }

  /** PlayerListFragment.rebuild() L76-258. */
  rebuild(): void {
    const content = this.content;
    content.clearChildren();

    const h = 50;
    let found = false;

    // L84-87: copy + sort by team, then !admin (comps: comparing team,
    // comparingBool(p -> !p.admin)).
    this.players = netPlayerList().slice();
    this.players.sort((a, b) => {
      if (a.teamId !== b.teamId) return a.teamId - b.teamId;
      if (a.admin !== b.admin) return a.admin ? -1 : 1;
      return 0;
    });

    // L88-90: search filter (stripColors lowercase contains).
    const query = (this.search?.getText() ?? '').toLowerCase();
    if (query.length > 0) {
      this.players = this.players.filter((p) => stripColors(p.name.toLowerCase()).includes(query));
    }

    for (const user of this.players) {
      found = true;

      const button = new Table();
      button.left();
      button.margin(5).marginBottom(10);

      // L104-114: iconTable — team-color border (Lines.stroke(Scl.scl(4)) +
      // Lines.rect), hover brightens 1.3x via the ClickListener. (L127-132
      // tapped → spectate needs the remote player's live unit — in-world sync
      // is unported, documented gap.)
      // L116: clickable = !(fog && pvp && other team); L118-121: the listener
      // (and HandCursor) go on the iconTable itself.
      const clickable = !(state.rules.fog && state.rules.pvp && user.teamId !== Vars.player.team.id);
      const listener = new ClickListener();

      const iconTable = new Table();
      iconTable.margin(8);
      const region = unitIconRegion(user.unitName);
      // Java: new Image(user.icon()).setScaling(Scaling.bounded).grow().
      // arc Scaling.bounded ≡ the port's 'fit' for uniform unit icons.
      iconTable.add(new Image(region != null ? new TextureRegionDrawable(region) : null, 'fit')).grow();
      iconTable.name = user.name;
      iconTable.touchable = 'enabled';
      if (clickable) iconTable.addListener(listener);
      const overFlag = { value: false };
      iconTable.update(() => {
        // over flag for the border tint (Draw.colorMul 1.3 on hover).
        overFlag.value = listener.isOver();
      });
      iconTable.rect((batch, x, y, w, hgt) => {
        const teamColor = Team.get(user.teamId).color;
        Draw.colorMul(teamColor, overFlag.value ? 1.3 : 1);
        Draw.alpha(1);
        Lines.stroke(Scl.sclx(4)); // Java: Lines.stroke(Scl.scl(4f))
        Lines.rect(x, y, w, hgt);
        Draw.reset();
      });

      button.add(iconTable).size(h);

      // L135: "[#color]name" outline label, growX + wrap + pad(10).
      labelStyle(button.add(netPlayerColoredName(user)).growX().wrap(true).pad(10), Styles.outlineLabel);

      // L137: row background Tex.underline.
      button.background(Styles.underline);

      // L139: admin mark (visible user.admin; the net.server() local-admin
      // exception cannot occur on a client).
      const adminCell = button.image(Icon.admin ?? null);
      adminCell.padRight(5).get().setVisible(() => user.admin);

      // L141-147: ustyle for the icon buttons (flat, accent on press).
      const ustyle = Object.assign(new ImageButtonStyle(), {
        down: Styles.none,
        up: Styles.none,
        imageDownColor: Pal.accent.cpy(),
        imageUpColor: Color.white.cpy(),
        imageOverColor: Color.lightGray.cpy(),
      });

      // L240-246: client votekick hammer — !local && !admin && ≥3 players &&
      // same team as the local player.
      const local = this.players.find((p) => p.isLocal);
      const isClient = netActive() || mockNetActive;
      if (!user.isLocal && !user.admin && isClient && this.players.length >= 3
        && local != null && local.teamId === user.teamId) {
        button.add().growY();
        button.button(Icon.hammer ?? null, ustyle, () => {
          this.showVotekickReason(user);
        }).size(h);
      }

      content.add(button).width(Vars.mobile ? 350 : 470).height(h + 14);
      content.row();
    }

    // L253-255: no players found.
    if (!found) {
      content.add(bundleGet('players.notfound')).padBottom(6).width(350).maxHeight(h + 14);
    }

    content.marginBottom(5);
  }

  /**
   * Java votekick flow (L244-246): ui.showTextInput("@votekick.reason",
   * bundleFormat("votekick.reason.message", name), "",
   * reason -> Call.sendChatMessage("/votekick #" + user.id + " " + reason)).
   * The port has no UI.showTextInput yet — a minimal title/field/OK dialog
   * with the same bundle keys (documented).
   */
  private showVotekickReason(user: NetPlayerEntry): void {
    const dialog = new Dialog(bundleGet('votekick.reason'));
    const field = new TextField('');
    field.setMaxLength(Vars.maxTextLength);
    dialog.cont.margin(15);
    const cell = dialog.cont.add(bundleFormat('votekick.reason.message', [user.name])).width(420).wrap();
    (cell.get() as Label).setAlignment(Align.center, Align.center);
    dialog.cont.row();
    dialog.cont.add(field).width(420).padTop(10);
    const send = (): void => {
      const reason = field.getText().trim();
      if (reason.length === 0) return;
      // "/votekick #id reason" goes through the SAME chat send path.
      void import('@/game/mindustry/ui/hud').then(({ sendPlayerChat }) => {
        sendPlayerChat(`/votekick #${user.id} ${reason}`);
      });
    };
    dialog.buttons.defaults().size(130, 54).pad(4);
    dialog.buttons.button(bundleGet('cancel'), () => dialog.hide());
    dialog.buttons.button(bundleGet('ok'), () => {
      dialog.hide();
      send();
    });
    dialog.keyDown(KeyCode.enter, () => {
      dialog.hide();
      send();
    });
    dialog.closeOnBack();
    dialog.show();
  }
}

// ---------------------------------------------------------------------------
// singletons + wiring helpers
// ---------------------------------------------------------------------------

export const playerlist = new PlayerListFragmentImpl();

/**
 * DesktopInput.java L233-234 Tab gate: focus null, or inside the list's own
 * content / the fullscreen minimap element (so typing in the search field or
 * minimap does not re-toggle).
 */
export function playerListToggleAllowed(): boolean {
  const scene = Core.scene;
  if (scene == null) return true;
  const focus = scene.getKeyboardFocus();
  if (focus == null) return true;
  return focus.isDescendantOf(playerlist.content)
    || (minimapfrag.elem != null && focus.isDescendantOf(minimapfrag.elem));
}

// [W23 acceptance] Offline UI acceptance hook: seeds mock players + opens the
// real PlayerListFragment so the fragment rendering can be verified without a
// live server (live-server evidence: W23-IR-01-joined.png + bridge byte log).
(globalThis as unknown as { __seedMockPlayers?: () => void }).__seedMockPlayers =
  () => { seedMockNetPlayers(); };
