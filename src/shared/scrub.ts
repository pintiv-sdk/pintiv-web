// Hides secrets and personal data in short texts (page errors, request paths) before they leave the page.
// Every pattern starts only at a run boundary (lookbehind) so a long input is scanned in linear time.

const H = '[hidden]';
const RULES: [RegExp, (m: string, ...g: string[]) => string][] = [
  // "Bearer <token>" / "Basic <token>": keep the word.
  [/\b(Bearer|Basic)(\s+)([\w.~+/=-]{8,})/gi, (m, w = '', s = '', t = '') =>
    /^bearer$/i.test(w) || /[\d+/=]|[a-z][A-Z]/.test(t) ? w + s + H : m],
  // JWTs.
  [/(?<![\w-])eyJ[\w-]{4,}\.[\w-]{4,}\.[\w-]*/g, () => H],
  // Prefixed API keys and tokens.
  [/(?<![\w-])(?:(?:sk|pk|rk|pses|ghp|gho|ghs|ghu|github_pat)_|xox[a-z]-|AKIA|ASIA)[\w-]{8,}/g, () => H],
  // "Authorization: <known scheme> <token>": the token (the key=value rule below hides the rest).
  [/(?<![\w-])(auth(?:orization)?["']?\s*[:=]\s*["']?(?:Bearer|Basic|Digest|Token|Negotiate|NTLM|HOBA|Mutual|ApiKey|Key|OAuth|AWS4-HMAC-SHA256)\s+)[^\s"'&,;<>]+/gi, (m, p = '') => p + H],
  // key=value / "key": "value" where the key names a secret.
  [/(?<![\w-])([\w-]{1,64})(["']?\s*[:=]\s*["']?)([^\s"'&,;<>]+)/g, (m, k = '', s = '', v = '') =>
    /(?:^|[_-])(?:api_?)?key$|^apikey|token|secret|passw|^pwd$|^auth(?:orization)?$|[_-]auth$|session|signature|^sig$|credential/i.test(k) &&
    !/^(?:bearer|basic|\[hidden\])$/i.test(v)
      ? k + s + H
      : m],
  // Emails, also percent-encoded (%40 for @, %2B for +).
  [/(?<![\w.+%-])(?:[\w.+-]|%[0-9A-Fa-f]{2})+(?:@|%40)[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, () => H],
  // Card numbers (13-19 digits, optional spaces or dashes, Luhn-valid).
  [/(?<![\d-])\d(?:[ -]?\d){12,18}(?!\d)/g, (m) => (luhn(m.replace(/\D/g, '')) ? H : m)],
  // Long hex runs.
  [/(?<![0-9a-f])[0-9a-f]{16,}/gi, () => H],
  // Long base64 / base64url runs with a digit and a letter (not lowercase paths made of short words).
  [/(?<![\w+/-])[\w+/-]{24,}={0,2}/g, (m) =>
    /\d/.test(m) && /[A-Za-z]/.test(m) && (/[A-Z]/.test(m) || m.split(/[/_+-]/).some((p) => p.length > 15)) ? H : m],
];

function luhn(d: string): boolean {
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = d.charCodeAt(d.length - 1 - i) - 48;
    if (i % 2) n = n * 2 > 9 ? n * 2 - 9 : n * 2;
    sum += n;
  }
  return sum % 10 === 0;
}

/** Replaces secrets with '[hidden]', then cuts to maxLength. */
export function scrub(text: string, maxLength = 300): string {
  // A value straddling this pre-cut keeps 4 KB of itself, still long enough to be hidden.
  let s = String(text);
  const n = maxLength + 4096;
  // A value cut short here might no longer match a rule, and hiding what's before it could pull
  // it into what's kept. So the last word before the cut becomes H, and each word before it while
  // the word just dropped holds a digit (a card's groups, a token's parts): more hidden, never a
  // piece left. Linear: one split, one pass back.
  if (s.length > n) {
    const w = s.slice(0, n).trimEnd().split(/\s+/);
    while (/\d/.test(w.pop() ?? ''));
    s = [...w, H].join(' ');
  }
  for (const [re, fn] of RULES) s = s.replace(re, fn);
  return s.length > maxLength ? s.slice(0, maxLength - 1) + '…' : s;
}

/** A request's path only (host kept for other origins), without query or fragment, scrubbed. */
export function scrubPath(url: string, base?: string): string {
  let out: string;
  try {
    const b = base ?? location.href;
    const u = new URL(url, b);
    out = (u.origin === new URL(b).origin ? '' : u.host) + u.pathname;
  } catch {
    out = String(url).split(/[?#]/)[0] ?? '';
  }
  return scrub(out, 200);
}
