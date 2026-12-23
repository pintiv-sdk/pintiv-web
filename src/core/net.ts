// Where the API is, the install ID (localStorage, one per API host, as the mobile SDKs keep one per
// host), and the headers every call carries.

export const API_HOSTS: Record<string, string> = {
  production: 'https://api.pintiv.com',
  staging: 'https://staging.api.pintiv.com',
};

const LOOPBACK = /^(127\.0\.0\.1|localhost|\[::1\])$/;

/** The API base for `apiHost`: 'production', 'staging', or a loopback http(s) URL; else null. */
export function resolveApiBase(apiHost: string | undefined): string | null {
  const named = API_HOSTS[apiHost ?? 'production'];
  if (named) return named;
  try {
    const url = new URL(apiHost ?? '');
    if ((url.protocol === 'http:' || url.protocol === 'https:') && LOOPBACK.test(url.hostname) && url.pathname === '/' && !url.search && !url.username) {
      return url.origin;
    }
  } catch {
    // not a URL
  }
  return null;
}

/** `X-Pintiv-Build`: `debug` on a page served from this computer, else `store`. */
export const buildKind = (hostname: string): 'debug' | 'store' =>
  // The server's rule for a web call's build: localhost, a name under .localhost, or 127.0.0.1.
  hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.localhost') ? 'debug' : 'store';

/**
 * Whether an identity token claims `tester: true` (read, not verified: the server verifies it and
 * decides; this only says which features to offer, as the Android SDK does).
 */
export function tokenSaysTester(token: string | null): boolean {
  try {
    const part = token?.split('.')[1];
    if (!part || part.length > 8192) return false;
    // atob's forgiving base64 takes the token's part without its padding.
    const claims = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as { tester?: unknown } | null;
    return claims?.tester === true;
  } catch {
    return false;
  }
}

const ID_RE = /^[A-Za-z0-9_.-]{1,128}$/;
const memory = new Map<string, string>();

function newId(): string {
  const c = globalThis.crypto;
  if (typeof c.randomUUID === 'function') return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16));
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

const idKey = (apiBase: string): string =>
  apiBase === API_HOSTS.production ? 'pintiv.installId' : `pintiv.installId.${new URL(apiBase).host}`;

/** The install ID for this API base, made on first use. Kept in memory when storage is blocked. */
export function installId(apiBase: string): string {
  const key = idKey(apiBase);
  const known = memory.get(key);
  if (known) return known;
  let id: string | null = null;
  try {
    id = localStorage.getItem(key);
  } catch {
    // storage blocked
  }
  if (!id || !ID_RE.test(id)) {
    id = newId();
    try {
      localStorage.setItem(key, id);
    } catch {
      // storage blocked or full: this page keeps it in memory
    }
  }
  memory.set(key, id);
  return id;
}

/** Replaces this API base's install ID with a new one (reset), so the next user can't be linked. */
export function renewInstallId(apiBase: string): string {
  const key = idKey(apiBase);
  memory.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {
    // storage blocked
  }
  return installId(apiBase);
}
