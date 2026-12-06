/**
 * Traffic metrics + structured console logging for the proxy.
 *
 * Global counters: total/current connections, bytes in/out, middleware errors,
 * uptime. Per-session records are kept in a map (closed records are pruned
 * after 5 minutes so /stats stays bounded).
 *
 * bytesIn  = bytes received from the browser client (client -> server direction)
 * bytesOut = bytes sent to the browser client   (server -> client direction)
 */

export interface SessionRecord {
  sessionId: string;
  target: { host: string; port: number };
  ip: string;
  state: 'connecting' | 'connected' | 'closed';
  bytesIn: number;
  bytesOut: number;
  connectedAt: number;
  closedAt: number | null;
  closeReason: string | null;
}

export interface StatsSnapshot {
  uptimeSec: number;
  connectionsTotal: number;
  connectionsCurrent: number;
  bytesIn: number;
  bytesOut: number;
  middlewareErrors: number;
  sessions: SessionRecord[];
}

/** Timestamped console log line with a [tag] prefix. */
export function logLine(tag: string, ...args: unknown[]): void {
  console.log(new Date().toISOString(), `[${tag}]`, ...args);
}

class Metrics {
  private readonly startedAt = Date.now();
  private totalConnections = 0;
  private totalBytesIn = 0;
  private totalBytesOut = 0;
  private mwErrors = 0;
  private readonly sessions = new Map<string, SessionRecord>();

  sessionCreated(sessionId: string, target: { host: string; port: number }, ip: string): void {
    this.sessions.set(sessionId, {
      sessionId,
      target: { host: target.host, port: target.port },
      ip,
      state: 'connecting',
      bytesIn: 0,
      bytesOut: 0,
      connectedAt: Date.now(),
      closedAt: null,
      closeReason: null,
    });
  }

  sessionEstablished(sessionId: string): void {
    const rec = this.sessions.get(sessionId);
    if (!rec) return;
    rec.state = 'connected';
    this.totalConnections++;
    logLine(
      'stats',
      `connection established session=${sessionId} target=${rec.target.host}:${rec.target.port} ip=${rec.ip}`,
    );
  }

  recordBytes(sessionId: string, bytesIn: number, bytesOut: number): void {
    this.totalBytesIn += bytesIn;
    this.totalBytesOut += bytesOut;
    const rec = this.sessions.get(sessionId);
    if (rec) {
      rec.bytesIn += bytesIn;
      rec.bytesOut += bytesOut;
    }
  }

  sessionClosed(sessionId: string, reason: string, bytesIn: number, bytesOut: number): void {
    const rec = this.sessions.get(sessionId);
    if (!rec) return;
    rec.state = 'closed';
    rec.closedAt = Date.now();
    rec.closeReason = reason;
    logLine(
      'stats',
      `connection closed session=${sessionId} reason="${reason}" bytesIn=${bytesIn} bytesOut=${bytesOut}`,
    );
  }

  noteMiddlewareError(): void {
    this.mwErrors++;
  }

  /** Proxy-level or session-level error log line. */
  logError(sessionId: string | null, message: string): void {
    if (sessionId) logLine(`session:${sessionId}`, `error: ${message}`);
    else logLine('proxy', `error: ${message}`);
  }

  connectionsCurrent(): number {
    let n = 0;
    for (const rec of this.sessions.values()) if (rec.state !== 'closed') n++;
    return n;
  }

  snapshot(): StatsSnapshot {
    return {
      uptimeSec: Math.floor((Date.now() - this.startedAt) / 1000),
      connectionsTotal: this.totalConnections,
      connectionsCurrent: this.connectionsCurrent(),
      bytesIn: this.totalBytesIn,
      bytesOut: this.totalBytesOut,
      middlewareErrors: this.mwErrors,
      sessions: [...this.sessions.values()],
    };
  }

  /** Drops closed session records older than maxAgeMs (called from the tick). */
  pruneClosedSessions(maxAgeMs: number): void {
    const now = Date.now();
    for (const [id, rec] of this.sessions) {
      if (rec.state === 'closed' && rec.closedAt !== null && now - rec.closedAt > maxAgeMs) {
        this.sessions.delete(id);
      }
    }
  }
}

export const stats = new Metrics();
