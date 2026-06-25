import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import {
  sql,
  reset,
  seedDept,
  seedGroup,
  seedPerson,
  makeEnv,
  fetchApp,
  postForm,
  login,
  ORGANISER,
  MEMBER,
} from './helpers';
import { personHmac } from '../src/hmac';
import { fteSentence } from '../src/fte';

const env = makeEnv();

let groupId: number;
beforeEach(async () => {
  await reset();
  const dept = await seedDept('Economics', 1, 3); // current round 1 of 3
  groupId = await seedGroup(dept, 'Grade 9 Research', 1.0);
  await seedPerson(groupId, MEMBER);
  await seedPerson(groupId, ORGANISER);
});
afterEach(() => vi.restoreAllMocks());

describe('auth', () => {
  it('shows the sign-in page when logged out', async () => {
    const res = await fetchApp(env, '/');
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Email me a sign-in link');
  });

  it('emails a link for a roster address but reveals nothing either way', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    const onRoster = await postForm(env, '/auth/request', { email: MEMBER });
    expect(onRoster.status).toBe(200);
    expect(await onRoster.text()).toContain('on its way');
    expect(log).toHaveBeenCalledWith(expect.stringContaining(MEMBER));

    // valid address on the allowed domain, not on the roster: same reply, but notify the organiser
    log.mockClear();
    const offRoster = await postForm(env, '/auth/request', { email: 'not.here@example.edu' });
    expect(await offRoster.text()).toContain('on its way'); // identical response
    expect(log).toHaveBeenCalledWith(expect.stringContaining(ORGANISER)); // organiser told
    expect(log).toHaveBeenCalledWith(expect.stringContaining('not.here@example.edu'));
  });

  it('rejects off-domain / login-ID addresses before sending anything', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    const bad = await postForm(env, '/auth/request', { email: 'stranger@nowhere.com' });
    expect(bad.status).toBe(200);
    const html = await bad.text();
    expect(html).toContain('@example.edu'); // shows the error, not the "on its way" message
    expect(html).not.toContain('on its way');
    expect(log).not.toHaveBeenCalled(); // nothing emailed
  });

  it('rejects an invalid magic-link token', async () => {
    const res = await fetchApp(env, '/auth/verify?token=not-a-real-token');
    expect(res.status).toBe(400);
  });

  it('logs in via a valid token and shows the offer form', async () => {
    const cookie = await login(env, MEMBER);
    expect(cookie).toMatch(/^session=/);
    const html = await (await fetchApp(env, '/', { headers: { cookie } })).text();
    expect(html).toContain('Grade 9 Research');
    expect(html).toContain('Round: <strong>1 / 3</strong>'); // round X / N
    expect(html).toContain('2 people'); // group headcount (MEMBER + ORGANISER)
    expect(html).toContain('Reductions planned across this group: <strong>1 FTE</strong>');
    // Server-rendered initial FTE text (member has no offer yet → f=0), using the
    // single source of truth, plus the same fteSentence shipped to the client (unescaped).
    expect(html).toContain(fteSentence(0));
    expect(html).toContain('addEventListener');
    expect(html).toContain('=>'); // arrow function source not HTML-escaped
  });
});

describe('offer submission + anonymity', () => {
  it('requires authentication', async () => {
    const res = await postForm(env, '/offer', { fte_frac: '0.5', vr_prob: '0.5' });
    expect(res.status).toBe(302); // requireAuth redirects to /
    expect(res.headers.get('location')).toBe('/');
  });

  it('stores the offer under an HMAC, never the email', async () => {
    const cookie = await login(env, MEMBER);
    const res = await postForm(
      env,
      '/offer',
      { fte_frac: '0.4', vr_prob: '0.75', notes: 'one day less' },
      cookie,
    );
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/?saved=1');

    const expectedHmac = await personHmac(env.HMAC_SECRET, MEMBER);
    const rows = await sql`select * from offers`;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.person_hmac).toBe(expectedHmac);
    expect(rows[0]!.fte_frac).toBe(0.4);
    expect(rows[0]!.vr_prob).toBe(0.75);

    // No column holds the email, and no value equals it.
    expect(Object.keys(rows[0]!)).not.toContain('email');
    expect(Object.values(rows[0]!)).not.toContain(MEMBER);
  });

  it('upserts (one revisable offer per person per round)', async () => {
    const cookie = await login(env, MEMBER);
    await postForm(env, '/offer', { fte_frac: '0.2', vr_prob: '0' }, cookie);
    await postForm(env, '/offer', { fte_frac: '0.6', vr_prob: '1' }, cookie);

    const rows = await sql`select fte_frac, vr_prob from offers`;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ fte_frac: 0.6, vr_prob: 1 });
  });

  it('pre-fills and flags an offer carried over from a previous round', async () => {
    const cookie = await login(env, MEMBER);
    await postForm(env, '/offer', { fte_frac: '0.4', vr_prob: '0.5' }, cookie); // round 1
    await sql`update depts set current_round = 2`;

    const html = await (await fetchApp(env, '/', { headers: { cookie } })).text();
    expect(html).toContain('Pre-filled from your round 1 offer');
    expect(html).toContain(fteSentence(0.4)); // prefilled FTE message, via the shared builder
  });
});

describe('dashboard visibility', () => {
  it('lets a member see closed rounds but not the open one', async () => {
    await sql`update depts set current_round = 2`;
    const cookie = await login(env, MEMBER);

    const ok = await fetchApp(env, '/results', { headers: { cookie } });
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain('Grade 9 Research'); // round 1 visible

    // Requesting the still-open current round falls back to a permitted round.
    const peek = await fetchApp(env, '/results?round=2', { headers: { cookie } });
    const html = await peek.text();
    expect(html).toContain('Round 1');
    expect(html).not.toContain('<option value="2"');
  });

  it('hides everything from a member while only the first round is open', async () => {
    const cookie = await login(env, MEMBER); // current_round = 1
    const html = await (await fetchApp(env, '/results', { headers: { cookie } })).text();
    expect(html).toContain('still open');
    expect(html).not.toContain('<table>');
  });

  it('shows the organiser the current round and the offers list with reply links', async () => {
    const cookie = await login(env, ORGANISER);
    const memberHmac = await personHmac(env.HMAC_SECRET, MEMBER);
    await sql`insert into offers (person_hmac, group_id, round, fte_frac, vr_prob, notes)
              values (${memberHmac}, ${groupId}, 1, 0.5, 0.5, 'a private note')`;

    const html = await (await fetchApp(env, '/results', { headers: { cookie } })).text();
    expect(html).toContain('<table>');
    expect(html).toContain('a private note'); // notes visible to organiser
    expect(html).toContain('0.50 FTE'); // offer listed by FTE reduction
    expect(html).toContain('/reply?token='); // each offer has a reply link
  });
});

describe('reply to an offer', () => {
  // Drive the results page to harvest a signed reply token (organiser never sees the email).
  const replyToken = async (cookie: string): Promise<string> => {
    const memberHmac = await personHmac(env.HMAC_SECRET, MEMBER);
    await sql`insert into offers (person_hmac, group_id, round, fte_frac, vr_prob, notes)
              values (${memberHmac}, ${groupId}, 1, 0.4, 0.5, 'note')`;
    const html = await (await fetchApp(env, '/results', { headers: { cookie } })).text();
    return decodeURIComponent(html.match(/\/reply\?token=([^"&]+)/)![1]!);
  };

  it('emails the organiser message to the resolved recipient without exposing it', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const cookie = await login(env, ORGANISER);
    const token = await replyToken(cookie);

    const res = await postForm(env, '/reply', { token, message: 'thanks for your offer' }, cookie);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(`/reply?token=${encodeURIComponent(token)}&sent=1`);
    // Dev email logs the resolved recipient + body; the organiser flow never returned the address.
    expect(log).toHaveBeenCalledWith(expect.stringContaining(`to=${MEMBER}`));
    expect(log).toHaveBeenCalledWith(expect.stringContaining('thanks for your offer'));
  });

  it('rejects a tampered or invalid token', async () => {
    const cookie = await login(env, ORGANISER);
    const res = await postForm(env, '/reply', { token: 'not.a.token', message: 'hi' }, cookie);
    expect(res.status).toBe(400);
  });

  it('forbids a non-organiser from replying', async () => {
    const orgCookie = await login(env, ORGANISER);
    const token = await replyToken(orgCookie);
    const memberCookie = await login(env, MEMBER);

    expect((await fetchApp(env, `/reply?token=${encodeURIComponent(token)}`, { headers: { cookie: memberCookie } })).status).toBe(403);
    expect((await postForm(env, '/reply', { token, message: 'hi' }, memberCookie)).status).toBe(403);
  });
});

describe('advance-round', () => {
  it('lets the organiser close the current round and open the next', async () => {
    const cookie = await login(env, ORGANISER);
    const res = await postForm(env, '/advance-round', {}, cookie);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/results');

    const [dept] = await sql`select current_round from depts`;
    expect(dept!.current_round).toBe(2); // started at 1
  });

  it('forbids a non-organiser from advancing the round', async () => {
    const cookie = await login(env, MEMBER);
    const res = await postForm(env, '/advance-round', {}, cookie);
    expect(res.status).toBe(403);

    const [dept] = await sql`select current_round from depts`;
    expect(dept!.current_round).toBe(1); // unchanged
  });

  it('requires authentication', async () => {
    const res = await postForm(env, '/advance-round', {});
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/');
  });
});

describe('offers closed after the last round', () => {
  it('redirects the offer form to results once past the last round', async () => {
    await sql`update depts set current_round = 4`; // last_round = 3
    const cookie = await login(env, MEMBER);

    const res = await fetchApp(env, '/', { headers: { cookie } });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/results');
  });

  it('rejects a new offer submission once past the last round', async () => {
    await sql`update depts set current_round = 4`; // last_round = 3
    const cookie = await login(env, MEMBER);

    const res = await postForm(env, '/offer', { fte_frac: '0.5', vr_prob: '0.5' }, cookie);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/results');
    expect(await sql`select * from offers`).toHaveLength(0); // nothing stored
  });
});
