/** Email normalisation + the quasi-anonymous person identifier. */

export const normaliseEmail = (email: string): string => email.trim().toLowerCase();

/**
 * Check a submitted address looks like a *name-based* email on the allowed
 * domain (a.n.other@example.edu), not a numeric login ID (ab123@example.edu).
 * `domain` is the only address domain permitted to sign in (e.g. "example.edu").
 * Returns a human-readable error message, or null if it looks fine.
 */
export const emailDomainError = (email: string, domain: string): string | null => {
  const norm = normaliseEmail(email);
  const at = norm.lastIndexOf('@');
  const local = at === -1 ? norm : norm.slice(0, at);
  if (!norm.endsWith(`@${domain}`)) {
    return `Please use your organisation email address, ending in @${domain}.`;
  }
  if (/[0-9]/.test(local) || !local.includes('.')) {
    return `Please sign in with your name-based email address (like a.n.other@${domain}), not your login ID.`;
  }
  return null;
};

const enc = new TextEncoder();

const importHmacKey = (secret: string): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);

const toHex = (buf: ArrayBuffer): string =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** hex HMAC-SHA256(secret, normalisedEmail) — stable across logins, never reversible casually. */
export const personHmac = async (secret: string, email: string): Promise<string> => {
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(normaliseEmail(email)));
  return toHex(sig);
};
