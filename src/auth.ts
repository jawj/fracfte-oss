import type { MiddlewareHandler } from 'hono';
import { getSignedCookie, setSignedCookie, deleteCookie } from 'hono/cookie';
import { type AppEnv, organiserEmails } from './config';
import { normaliseEmail } from './hmac';

const enc = new TextEncoder();
const SESSION_COOKIE = 'session';
const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 days
const MAGIC_TTL = 60 * 15; // 15 minutes

const b64url = (bytes: ArrayBuffer | Uint8Array): string => {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return btoa(String.fromCharCode(...arr)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64url = (s: string): Uint8Array => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

const hmacKey = (secret: string) =>
  crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ]);

/** Build a tamper-proof, time-limited magic-link token carrying the email. */
export const signMagicToken = async (secret: string, email: string): Promise<string> => {
  const payload = b64url(enc.encode(JSON.stringify({ e: normaliseEmail(email), x: Math.floor(Date.now() / 1000) + MAGIC_TTL })));
  const key = await hmacKey(secret);
  const sig = b64url(await crypto.subtle.sign('HMAC', key, enc.encode(payload)));
  return `${payload}.${sig}`;
};

/** Verify a magic-link token; returns the normalised email or null. */
export const verifyMagicToken = async (secret: string, token: string): Promise<string | null> => {
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const key = await hmacKey(secret);
  const ok = await crypto.subtle.verify('HMAC', key, unb64url(sig), enc.encode(payload));
  if (!ok) return null;
  try {
    const { e, x } = JSON.parse(new TextDecoder().decode(unb64url(payload))) as { e: string; x: number };
    if (typeof e !== 'string' || typeof x !== 'number' || x < Date.now() / 1000) return null;
    return e;
  } catch {
    return null;
  }
};

/**
 * Sign an opaque, tamper-proof reply handle carrying a respondent's person_hmac
 * and the round being replied to. The organiser's browser only ever holds this
 * token, never an email — the address is resolved server-side at send time.
 */
export const signReplyToken = async (secret: string, hmac: string, round: number): Promise<string> => {
  const payload = b64url(enc.encode(JSON.stringify({ h: hmac, r: round })));
  const key = await hmacKey(secret);
  const sig = b64url(await crypto.subtle.sign('HMAC', key, enc.encode(payload)));
  return `${payload}.${sig}`;
};

/** Verify a reply token; returns the person_hmac and round, or null. */
export const verifyReplyToken = async (
  secret: string,
  token: string,
): Promise<{ hmac: string; round: number } | null> => {
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  try {
    const key = await hmacKey(secret);
    const ok = await crypto.subtle.verify('HMAC', key, unb64url(sig), enc.encode(payload));
    if (!ok) return null;
    const { h, r } = JSON.parse(new TextDecoder().decode(unb64url(payload))) as { h: string; r: number };
    if (typeof h !== 'string' || typeof r !== 'number') return null;
    return { hmac: h, round: r };
  } catch {
    return null;
  }
};

export const startSession = (c: Parameters<MiddlewareHandler<AppEnv>>[0], email: string) =>
  setSignedCookie(c, SESSION_COOKIE, normaliseEmail(email), c.env.SESSION_SECRET, {
    httpOnly: true,
    secure: new URL(c.env.APP_URL).protocol === 'https:',
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_MAX_AGE,
  });

export const endSession = (c: Parameters<MiddlewareHandler<AppEnv>>[0]) =>
  deleteCookie(c, SESSION_COOKIE, { path: '/' });

/** Read the session cookie; returns the logged-in email or null. */
const sessionEmail = async (c: Parameters<MiddlewareHandler<AppEnv>>[0]): Promise<string | null> => {
  const v = await getSignedCookie(c, c.env.SESSION_SECRET, SESSION_COOKIE);
  return typeof v === 'string' && v ? v : null;
};

/** Require a logged-in member; sets c.var.email. Redirects browsers to "/". */
export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const email = await sessionEmail(c);
  if (!email) return c.redirect('/');
  c.set('email', email);
  await next();
};

/** Require a logged-in organiser (email in ORGANISER_EMAILS). */
export const requireOrganiser: MiddlewareHandler<AppEnv> = async (c, next) => {
  const email = await sessionEmail(c);
  if (!email) return c.redirect('/');
  if (!organiserEmails(c.env).has(email)) return c.text('Forbidden', 403);
  c.set('email', email);
  await next();
};

export { sessionEmail };
