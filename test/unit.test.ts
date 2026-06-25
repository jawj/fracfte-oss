import { describe, it, expect, vi, afterEach } from 'vitest';
import { normaliseEmail, personHmac, emailDomainError } from '../src/hmac';
import { signMagicToken, verifyMagicToken } from '../src/auth';
import { VR_OPTIONS, closestVrValue } from '../src/vr';
import { fteSentence } from '../src/fte';
import { organiserEmails, isDevEmail, type Bindings } from '../src/config';
import { visibleRounds, clampRound } from '../src/queries';

const DOMAIN = 'example.edu';

describe('normaliseEmail', () => {
  it('trims and lowercases', () => {
    expect(normaliseEmail('  Bilbo.BaGgInS@EXAMPLE.eDu  ')).toBe('bilbo.baggins@example.edu');
  });
});

describe('emailDomainError', () => {
  it('accepts a name-based address on the allowed domain', () => {
    expect(emailDomainError('a.n.other@example.edu', DOMAIN)).toBeNull();
    expect(emailDomainError('  A.N.Other@Example.EDU ', DOMAIN)).toBeNull();
  });

  it('rejects other domains', () => {
    expect(emailDomainError('a.n.other@gmail.com', DOMAIN)).toMatch(/@example\.edu/);
    expect(emailDomainError('a.n.other@notexample.edu', DOMAIN)).toMatch(/@example\.edu/);
  });

  it('rejects numeric login IDs and dotless local parts', () => {
    expect(emailDomainError('ab123@example.edu', DOMAIN)).toMatch(/login ID/);
    expect(emailDomainError('jsmith@example.edu', DOMAIN)).toMatch(/login ID/);
    expect(emailDomainError('j.smith2@example.edu', DOMAIN)).toMatch(/login ID/);
  });
});

describe('personHmac', () => {
  const secret = 'a-secret';

  it('is a 64-char hex string', async () => {
    expect(await personHmac(secret, 'a@b.com')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('is deterministic and stable across email normalisation', async () => {
    const a = await personHmac(secret, 'a@b.com');
    expect(await personHmac(secret, '  A@B.com ')).toBe(a);
  });

  it('differs for different emails and different secrets', async () => {
    const base = await personHmac(secret, 'a@b.com');
    expect(await personHmac(secret, 'c@d.com')).not.toBe(base);
    expect(await personHmac('other-secret', 'a@b.com')).not.toBe(base);
  });
});

describe('magic-link tokens', () => {
  const secret = 'sign-secret';
  afterEach(() => vi.useRealTimers());

  it('round-trips to the normalised email', async () => {
    const token = await signMagicToken(secret, '  A@B.com ');
    expect(await verifyMagicToken(secret, token)).toBe('a@b.com');
  });

  it('rejects a tampered payload', async () => {
    const token = await signMagicToken(secret, 'a@b.com');
    const [, sig] = token.split('.');
    const forged = `${btoa(JSON.stringify({ e: 'evil@x.com', x: 9e9 }))}.${sig}`;
    expect(await verifyMagicToken(secret, forged)).toBeNull();
  });

  it('rejects a wrong signing secret', async () => {
    const token = await signMagicToken(secret, 'a@b.com');
    expect(await verifyMagicToken('different', token)).toBeNull();
  });

  it('rejects an expired token', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const token = await signMagicToken(secret, 'a@b.com');
    vi.setSystemTime(new Date('2026-01-01T00:16:00Z')); // > 15 min TTL
    expect(await verifyMagicToken(secret, token)).toBeNull();
  });
});

describe('VR scale', () => {
  it('has 5 options spanning 0..1', () => {
    expect(VR_OPTIONS.map((o) => o.value)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });

  it('snaps to the closest scale value', () => {
    expect(closestVrValue(0.5)).toBe(0.5); // exact
    expect(closestVrValue(0.2)).toBe(0.25); // legacy 0.2 → nearest
    expect(closestVrValue(0.6)).toBe(0.5); // 0.6 closer to 0.5 than 0.75
    expect(closestVrValue(0.9)).toBe(1);
  });
});

describe('fteSentence', () => {
  it('translates FTE to days per week (×5), rounded', () => {
    expect(fteSentence(0.3)).toBe('I’m willing to reduce my hours by up to <strong>0.3</strong> FTE, or <strong>1.5</strong> days per week');
    expect(fteSentence(0.2)).toBe('I’m willing to reduce my hours by up to <strong>0.2</strong> FTE, or <strong>1</strong> day per week');
  });

  it('has a distinct message for a zero offer', () => {
    expect(fteSentence(0)).toBe('I’m not offering a voluntary reduction in hours');
  });
});

describe('organiserEmails / isDevEmail', () => {
  it('parses, trims, lowercases and drops blanks', () => {
    const set = organiserEmails({ ORGANISER_EMAILS: ' A@x.com , B@Y.com ,' } as Bindings);
    expect([...set].sort()).toEqual(['a@x.com', 'b@y.com']);
  });

  it('isDevEmail only when exactly "true"', () => {
    expect(isDevEmail({ DEV_EMAIL_TO_CONSOLE: 'true' } as Bindings)).toBe(true);
    expect(isDevEmail({ DEV_EMAIL_TO_CONSOLE: 'false' } as Bindings)).toBe(false);
    expect(isDevEmail({} as Bindings)).toBe(false);
  });
});

describe('round visibility', () => {
  it('organiser sees every round; members see all but the current', () => {
    expect(visibleRounds(3, true)).toEqual([1, 2, 3]);
    expect(visibleRounds(3, false)).toEqual([1, 2]);
    expect(visibleRounds(1, false)).toEqual([]); // nothing closed yet
  });

  it('clampRound only allows permitted rounds', () => {
    expect(clampRound(2, [1, 2, 3], 3)).toBe(2);
    expect(clampRound(3, [1, 2], 2)).toBe(2); // current round blocked → fallback
    expect(clampRound(NaN, [1, 2], 2)).toBe(2);
  });
});
