/**
 * Optional shared-secret authentication.
 *
 * When PROXY_TOKEN is set, every `connect` message must carry
 * options.auth.token === PROXY_TOKEN or the proxy replies
 * {"type":"error","message":"unauthorized"}. When unset, no auth is required.
 *
 * Comparison is length-checked first (length is not secret) and then bytewise
 * XOR-accumulated (timing-safe on equal lengths).
 */

const REQUIRED_TOKEN = (process.env.PROXY_TOKEN ?? '').trim();

export function authEnabled(): boolean {
  return REQUIRED_TOKEN.length > 0;
}

export function checkAuth(options?: { auth?: { token?: string } }): { ok: boolean } {
  if (!authEnabled()) return { ok: true };
  const provided = options?.auth?.token;
  return { ok: typeof provided === 'string' && timingSafeStrEq(provided, REQUIRED_TOKEN) };
}

function timingSafeStrEq(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
