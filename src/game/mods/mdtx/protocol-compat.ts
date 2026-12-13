/**
 * protocol-compat.ts — MindustryX cross-version server compatibility (W22-N4).
 *
 * The mdtx-side half of the forceJoin feature (upstream
 * TinyLake/MindustryX `patches/client/0047-UI-forceJoin.patch`); the state
 * machine it drives lives in the core net layer (`mindustry/net/
 * protocol-map.ts` — LogicExt.mockProtocol + ProtocolMap, installed there
 * because upstream patches core Net.java itself; see that file's header).
 *
 * What upstream does on a version mismatch (JoinDialog.safeConnect, 0047):
 *   1. `LogicExt.mockProtocol = Version.build` — reset on every fresh attempt;
 *   2. mismatch (`version != Version.build`, both non -1) → the forceJoin
 *      Dialog instead of the vanilla info popup:
 *        title   = KickReason.clientOutdated/serverOutdated (localized),
 *        content = bundle `server.versions` (yours {0} / server {1}) +
 *                  `forceJoin.tips` (the MDTX 向下兼容 hint),
 *        buttons = `mdtx.join.forceJoin` (强制加入) → `LogicExt.mockProtocol
 *                  = version; connect(ip, port)`, and `@cancel` → hide;
 *   3. force-joined ConnectPacket then advertises the SERVER's build with a
 *      faked "official" versionType (0047 Packets.java hunk — see
 *      net-client.ts buildConnectPacket), and every packet id on the wire is
 *      remapped by ProtocolMap (0063 Net.java hunks) for that build.
 *
 * The browser cannot run vanilla's pre-connect version source (the UDP host
 * info ping — ArcNetProvider.pingHostImpl L281-296 reads NetworkIO.
 * writeServerData L188-210 from the DiscoverHost reply), so this module also
 * provides `probeServerVersion`: the same probe routed through the bridge
 * (proxy control message `serverping`), with the required degrade — a failed
 * probe (unreachable server / bridge without serverping support) resolves
 * null and the join proceeds on the plain vanilla protocol path exactly
 * like the pre-W22 port (不影响普通模式: the hook is only installed in
 * `?mdtx=true` sessions — see index.ts wiring below).
 *
 * Not ported (documented): MindustryX 0063's contentsCompatibleMode halves
 * that need in-world packet handling (blockSnapshot suppression, EOF
 * tolerance) and the version-branched NetworkIO.loadWorld world parser
 * (v146/152/153-159/160+) — the port's in-world sync layer is unported
 * (net-client.ts header) and loadWorldFromZlib parses the v160 world format
 * only; a force-joined v<v160 server therefore still needs the world-format
 * branches before a full cross-version join works end-to-end (TODO in
 * W22-N4-PROGRESS.md).
 */
import { BaseDialog } from '@/game/arc/scene/dialog';
import { TextButtonStyle } from '@/game/arc/scene/widgets';
import { bundleGet, bundleFormat, setJoinVersionCompatHook } from '@/game/mindustry/ui/dialogs';
import { Styles } from '@/game/mindustry/ui/styles';
import { Version } from '@/game/mindustry/core/vars';
import { bridgeWsUrlCandidates } from '@/game/mindustry/net/net-client';
import { setMockProtocol } from '@/game/mindustry/net/protocol-map';
import { mdt } from './mdtx-bundle';

// ---------------------------------------------------------------------------
// probe — vanilla pingHostImpl through the bridge
// ---------------------------------------------------------------------------

/** Vanilla pingHostImpl: `socket.setSoTimeout(2000)` on the UDP reply. */
const PROBE_REPLY_TIMEOUT_MS = 2000;
/** Total probe budget (WS open + reply; the transport has no arc analog). */
const PROBE_TOTAL_TIMEOUT_MS = 3500;

/**
 * Server info the bridge returns for a `serverping` (NetworkIO.readServerData
 * L212-231 fields subset — everything the card UI could show later).
 */
export interface ServerInfo {
  version: number;
  vertype: string;
  name: string;
  mapname: string;
  players: number;
  wave: number;
  ping: number;
}

/** Parses a NetworkIO.readServerData datagram (proxy serverping payload). */
function readServerInfoJson(msg: Record<string, unknown>): ServerInfo | null {
  const version = msg['version'];
  if (typeof version !== 'number' || !Number.isFinite(version)) return null;
  return {
    version: Math.trunc(version),
    vertype: typeof msg['vertype'] === 'string' ? (msg['vertype'] as string) : '',
    name: typeof msg['name'] === 'string' ? (msg['name'] as string) : '',
    mapname: typeof msg['mapname'] === 'string' ? (msg['mapname'] as string) : '',
    players: typeof msg['players'] === 'number' ? (msg['players'] as number) : 0,
    wave: typeof msg['wave'] === 'number' ? (msg['wave'] as number) : 0,
    ping: typeof msg['ping'] === 'number' ? (msg['ping'] as number) : -1,
  };
}

/**
 * The server-version probe: opens the bridge WebSocket (the same candidate
 * chain as joinNet — gateway URL first, direct :3001 second) and sends the
 * `serverping` control message; the bridge performs vanilla's UDP
 * DiscoverHost exchange on our behalf. Resolves the server build or null on
 * ANY failure (探测失败): unreachable server, timeout, or a bridge without
 * serverping support — the caller degrades to the vanilla connect path.
 */
export function probeServerVersion(ip: string, port: number): Promise<number | null> {
  return new Promise((resolve) => {
    const candidates = bridgeWsUrlCandidates();
    let index = 0;
    let settled = false;
    const timer = setTimeout(() => finish(null), PROBE_TOTAL_TIMEOUT_MS);
    const sockets: WebSocket[] = [];

    const finish = (result: number | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      for (const s of sockets) {
        try { s.close(); } catch { /* already closed */ }
      }
      resolve(result);
    };

    /** Advances to the next bridge candidate, detaching the current socket. */
    const advance = (): void => {
      if (settled) return;
      index++;
      attempt();
    };

    const attempt = (): void => {
      if (settled) return;
      if (index >= candidates.length) {
        finish(null);
        return;
      }
      let socket: WebSocket;
      try {
        socket = new WebSocket(candidates[index]);
      } catch {
        advance();
        return;
      }
      sockets.push(socket);
      let opened = false;
      socket.onopen = () => {
        opened = true;
        // The proxy runs vanilla's pingHostImpl: UDP probe {-2, 1} + 2000ms
        // read timeout, reply parsed via NetworkIO.readServerData.
        socket.send(JSON.stringify({ type: 'serverping', target: { host: ip, port } }));
      };
      socket.onmessage = (ev: MessageEvent) => {
        if (typeof ev.data !== 'string') return;
        try {
          const msg = JSON.parse(ev.data) as { type?: string };
          if (msg.type === 'serverinfo') {
            const info = readServerInfoJson(msg as unknown as Record<string, unknown>);
            finish(info === null ? null : info.version);
          } else if (msg.type === 'error') {
            // genuine probe failure (target denied / unreachable / unknown
            // control type on an older bridge) — try the next candidate.
            advance();
          }
        } catch {
          advance();
        }
      };
      socket.onerror = () => {
        if (settled) return;
        if (!opened) {
          advance();
        }
      };
      socket.onclose = () => {
        if (settled) return;
        advance();
      };
    };

    attempt();
  });
}

// ---------------------------------------------------------------------------
// forceJoin dialog (JoinDialog.safeConnect 0047 patch)
// ---------------------------------------------------------------------------

/**
 * The forceJoin Dialog — MindustryX 0047, verbatim layout:
 *   title   KickReason.clientOutdated/serverOutdated (server > build → the
 *           server is NEWER than us → clientOutdated; else serverOutdated),
 *   content `server.versions` + `forceJoin.tips`,
 *   buttons `mdtx.join.forceJoin` (强制加入) and `@cancel` (取消).
 * 强制加入 → `setMockProtocol(version)` + connect — from here on the join
 * advertises the server's build (ConnectPacket version field + ProtocolMap
 * packet-id remapping; see protocol-map.ts + net-client.ts).
 */
export function showForceJoinDialog(ip: string, port: number, version: number, connect: (ip: string, port: number) => void): void {
  // (version > Version.build ? clientOutdated : serverOutdated).toString()
  const reason = version > Version.build ? 'server.kicked.clientOutdated' : 'server.kicked.serverOutdated';
  const dialog = new BaseDialog(bundleGet(reason));
  dialog.cont.add(bundleFormat('server.versions', [Version.build, version])).row();
  dialog.cont.row();
  dialog.cont.add(mdt('forceJoin.tips')).row();

  dialog.buttons.defaults().size(200, 54).pad(2);
  // 强制加入 — Core.bundle.get("mdtx.join.forceJoin")
  dialog.buttons.button(mdt('mdtx.join.forceJoin'), Styles.defaultt as TextButtonStyle, () => {
    dialog.hide();
    // LogicExt.mockProtocol = version; connect(ip, port)
    setMockProtocol(version);
    connect(ip, port);
  });
  // @cancel
  dialog.buttons.button(bundleGet('cancel'), Styles.defaultt as TextButtonStyle, () => dialog.hide());
  dialog.show();
}

// ---------------------------------------------------------------------------
// activation — the JoinDialog safeConnect hook (installed only in mdtx mode)
// ---------------------------------------------------------------------------

/** Installs the compat hook (mdtx activate(); see index.ts). */
export function initProtocolCompat(): void {
  setJoinVersionCompatHook({
    probeServerVersion,
    showForceJoinDialog,
  });
}

/** Removes the hook (session teardown / tests). */
export function disableProtocolCompat(): void {
  setJoinVersionCompatHook(null);
}
