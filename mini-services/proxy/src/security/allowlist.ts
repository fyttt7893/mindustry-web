/**
 * Target allowlist + private/loopback address blocking (SSRF guard).
 *
 * Rules:
 *  - If PROXY_ALLOWLIST is set (comma-separated "host:port" or bare "host"),
 *    ONLY those targets may be dialed (literal hostname match, case
 *    insensitive; IPv6 entries may be written as "[::1]:6567" or "::1").
 *  - Private/loopback ranges are blocked by default:
 *      127.0.0.0/8, 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 169.254.0.0/16,
 *      0.0.0.0/8, ::, ::1, fc00::/7, fe80::/10 and ::ffff:0:0/96 (v4-mapped).
 *    Setting LOCAL_DEV=1 disables this block (for local Mindustry test
 *    servers; the allowlist, if set, still applies).
 *  - DNS names are resolved (node:dns, 3s timeout, 30s cache) and EVERY
 *    resolved address must be public; the TCP socket then dials the resolved
 *    IP directly, which also closes the DNS-rebinding window between check
 *    and connect.
 *  - Target port must be an integer in 1..65535. Any port is otherwise
 *    allowed (Mindustry default is 6567); operators worried about 22/23/25
 *    being used for tunneling should set PROXY_ALLOWLIST.
 */
import { lookup } from 'node:dns/promises';
import { logLine } from '../metrics/stats';

export interface TargetCheck {
  allowed: boolean;
  reason?: string;
  /** Host to actually dial (requested host, or resolved IP for DNS names). */
  connectHost: string;
}

const LOCAL_DEV = process.env.LOCAL_DEV === '1';

interface AllowlistEntry {
  host: string;
  port: number | null;
}

function parseAllowlist(raw: string): AllowlistEntry[] {
  const entries: AllowlistEntry[] = [];
  for (const part of raw.split(',')) {
    let entry = part.trim();
    if (entry.length === 0) continue;
    let host: string;
    let port: number | null = null;
    const bracket = entry.match(/^\[(.+)\](?::(\d+))?$/); // [::1]:6567 / [::1]
    if (bracket) {
      host = bracket[1].toLowerCase();
      if (bracket[2] !== undefined) port = Number(bracket[2]);
    } else {
      const idx = entry.lastIndexOf(':');
      if (idx > 0 && entry.indexOf(':') !== idx) {
        // multiple colons without brackets -> bare IPv6 literal
        host = entry.toLowerCase();
      } else if (idx > 0 && /^\d+$/.test(entry.slice(idx + 1))) {
        host = entry.slice(0, idx).toLowerCase();
        port = Number(entry.slice(idx + 1));
      } else {
        host = entry.toLowerCase();
      }
    }
    if (port !== null && (!Number.isInteger(port) || port < 1 || port > 65535)) {
      logLine('security', `ignoring invalid PROXY_ALLOWLIST entry "${entry}" (bad port)`);
      continue;
    }
    entries.push({ host, port });
  }
  return entries;
}

const allowlist = parseAllowlist((process.env.PROXY_ALLOWLIST ?? '').trim());

export function securitySummary(): { localDev: boolean; allowlistEntries: number } {
  return { localDev: LOCAL_DEV, allowlistEntries: allowlist.length };
}

// ---------------------------------------------------------------- IPv4 helpers

function parseIPv4(host: string): number | null {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    value = value * 256 + n;
  }
  return value >>> 0;
}

function isPrivateIPv4(v: number): boolean {
  const o1 = v >>> 24;
  const o2 = (v >>> 16) & 0xff;
  if (o1 === 0) return true; // 0.0.0.0/8 (incl. 0.0.0.0 "any")
  if (o1 === 10) return true; // 10.0.0.0/8
  if (o1 === 127) return true; // 127.0.0.0/8 loopback
  if (o1 === 172 && o2 >= 16 && o2 <= 31) return true; // 172.16.0.0/12
  if (o1 === 192 && o2 === 168) return true; // 192.168.0.0/16
  if (o1 === 169 && o2 === 254) return true; // 169.254.0.0/16 link-local
  return false;
}

// ---------------------------------------------------------------- IPv6 helpers

function parseIPv6(input: string): bigint | null {
  const split = input.split('::');
  if (split.length > 2) return null;
  const hasEllipsis = split.length === 2;
  const headParts = split[0] === '' ? [] : split[0].split(':');
  const tailParts = hasEllipsis ? (split[1] === '' ? [] : split[1].split(':')) : [];

  const parseSide = (parts: string[]): number[] | null => {
    const groups: number[] = [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (part.includes('.')) {
        // embedded IPv4 (only valid as the last group)
        if (i !== parts.length - 1) return null;
        const v4 = parseIPv4(part);
        if (v4 === null) return null;
        groups.push((v4 >>> 16) & 0xffff, v4 & 0xffff);
      } else if (/^[0-9a-fA-F]{1,4}$/.test(part)) {
        groups.push(parseInt(part, 16));
      } else {
        return null;
      }
    }
    return groups;
  };

  const head = parseSide(headParts);
  if (head === null) return null;
  const tail = parseSide(tailParts);
  if (tail === null) return null;

  const total = head.length + tail.length;
  if (hasEllipsis) {
    if (total > 7) return null; // must leave at least one zero group for "::"
  } else if (total !== 8) {
    return null;
  }

  const groups = hasEllipsis
    ? [...head, ...new Array<number>(8 - total).fill(0), ...tail]
    : head;
  let value = 0n;
  for (const g of groups) value = (value << 16n) | BigInt(g);
  return value;
}

function isPrivateIPv6(v: bigint): boolean {
  if (v === 0n) return true; // :: unspecified
  if (v === 1n) return true; // ::1 loopback
  // IPv4-compatible ::a.b.c.d (covers ::127.0.0.1 etc.)
  if (v < 0x1_0000_0000n) return isPrivateIPv4(Number(v));
  // IPv4-mapped ::ffff:a.b.c.d
  if (v >> 96n === 0xffffn) return isPrivateIPv4(Number(v & 0xffff_ffffn));
  const top8 = v >> 120n;
  if (top8 === 0xfcn || top8 === 0xfdn) return true; // fc00::/7 ULA
  if (v >> 118n === 0x3fan) return true; // fe80::/10 link-local
  return false;
}

// ---------------------------------------------------------------- DNS resolve

interface DnsCacheEntry {
  ips: string[];
  expires: number;
}

const dnsCache = new Map<string, DnsCacheEntry>();
const DNS_TIMEOUT_MS = 3000;
const DNS_CACHE_MS = 30_000;

function resolveHost(host: string): Promise<{ ips: string[] } | { error: string }> {
  const cached = dnsCache.get(host);
  const now = Date.now();
  if (cached && cached.expires > now) return Promise.resolve({ ips: cached.ips });

  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ error: `dns lookup timed out after ${DNS_TIMEOUT_MS}ms` }), DNS_TIMEOUT_MS);
    lookup(host, { all: true })
      .then((addresses) => {
        clearTimeout(timer);
        const ips = addresses.map((a) => a.address);
        if (ips.length === 0) {
          resolve({ error: 'dns lookup returned no addresses' });
          return;
        }
        dnsCache.set(host, { ips, expires: Date.now() + DNS_CACHE_MS });
        resolve({ ips });
      })
      .catch((err: unknown) => {
        clearTimeout(timer);
        resolve({ error: err instanceof Error ? err.message : String(err) });
      });
  });
}

function ipIsPrivate(ip: string): boolean {
  const v4 = parseIPv4(ip);
  if (v4 !== null) return isPrivateIPv4(v4);
  const v6 = parseIPv6(ip);
  if (v6 !== null) return isPrivateIPv6(v6);
  return true; // unparseable "IP" -> treat as private (deny)
}

// ---------------------------------------------------------------- main check

function normalizeHost(host: string): string {
  let h = host.trim().toLowerCase();
  if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1);
  return h;
}

function isValidHostname(h: string): boolean {
  if (h.length === 0 || h.length > 253) return false;
  if (!/^[a-z0-9._\-:]+$/.test(h)) return false;
  return /[a-z0-9]/.test(h);
}

function deny(reason: string): TargetCheck {
  return { allowed: false, reason, connectHost: '' };
}

/**
 * Validates a connect target. Async because DNS names must be resolved.
 * On success connectHost is the address to dial (resolved IP for names).
 */
export async function checkTarget(host: string, port: number): Promise<TargetCheck> {
  const norm = normalizeHost(host);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return deny(`port must be an integer between 1 and 65535 (got ${port})`);
  }
  if (!isValidHostname(norm)) {
    return deny(`invalid host "${host}"`);
  }

  // 1. Allowlist (always enforced when set, even with LOCAL_DEV=1)
  if (allowlist.length > 0) {
    const listed = allowlist.some((e) => e.host === norm && (e.port === null || e.port === port));
    if (!listed) {
      return deny(`${norm}:${port} is not in PROXY_ALLOWLIST`);
    }
  }

  // 2. Private / loopback block (disabled by LOCAL_DEV=1)
  if (!LOCAL_DEV) {
    const asIPv4 = parseIPv4(norm);
    if (asIPv4 !== null) {
      if (isPrivateIPv4(asIPv4)) {
        return deny(
          `${norm} is a private/loopback address - blocked by default (set LOCAL_DEV=1 to allow local test servers)`,
        );
      }
      return { allowed: true, connectHost: norm };
    }
    const asIPv6 = parseIPv6(norm);
    if (asIPv6 !== null) {
      if (isPrivateIPv6(asIPv6)) {
        return deny(
          `${norm} is a private/loopback address - blocked by default (set LOCAL_DEV=1 to allow local test servers)`,
        );
      }
      return { allowed: true, connectHost: norm };
    }
    // DNS name: resolve and require every address to be public.
    const result = await resolveHost(norm);
    if ('error' in result) {
      return deny(`dns lookup failed for ${norm}: ${result.error}`);
    }
    for (const ip of result.ips) {
      if (ipIsPrivate(ip)) {
        return deny(`${norm} resolves to private address ${ip} - blocked by default (set LOCAL_DEV=1)`);
      }
    }
    // Dial the resolved IP to close the DNS-rebinding window.
    return { allowed: true, connectHost: result.ips[0] };
  }

  return { allowed: true, connectHost: norm };
}
