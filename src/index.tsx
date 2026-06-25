import { Hono } from 'hono';
import { type AppEnv, organiserEmails } from './config';
import { withDb } from './db';
import { personHmac, normaliseEmail, emailDomainError } from './hmac';
import {
  signMagicToken,
  verifyMagicToken,
  signReplyToken,
  verifyReplyToken,
  startSession,
  endSession,
  requireAuth,
  sessionEmail,
} from './auth';
import { sendMagicLink, sendUnknownLoginNotice, sendOrganiserMessage } from './email';
import {
  memberContext,
  effectiveOffer,
  department,
  groupAggregates,
  fteDistribution,
  offerList,
  emailForHmac,
  upsertOffer,
  isOnRoster,
  visibleRounds,
  clampRound,
  advanceRound,
} from './queries';
import { Login } from './views/login';
import { OfferForm } from './views/offer';
import { Results } from './views/results';
import { ReplyForm } from './views/reply';

const app = new Hono<AppEnv>();
app.use('*', withDb);

const clamp01 = (v: unknown): number | null => {
  const n = typeof v === 'string' ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : null;
};

app.get('/q-and-a', (c) => c.redirect(c.env.QANDA_URL));

app.get('/', async (c) => {
  const email = await sessionEmail(c);
  if (!email) return c.html(<Login domain={c.env.EMAIL_DOMAIN} />);

  const ctx = await memberContext(c.var.sql, email);
  if (!ctx) {
    // logged in but no longer on the roster
    endSession(c);
    return c.html(<Login domain={c.env.EMAIL_DOMAIN} />);
  }
  // offers are closed once we're past the last round — show results instead
  if (ctx.current_round > ctx.last_round) return c.redirect('/results');

  const hmac = await personHmac(c.env.HMAC_SECRET, email);
  const existing = await effectiveOffer(c.var.sql, hmac, ctx.current_round);
  const carriedFromRound =
    existing && existing.round !== ctx.current_round ? existing.round : undefined;

  return c.html(
    <OfferForm
      deptName={ctx.dept_name}
      groupName={ctx.group_name}
      groupPeople={ctx.group_people}
      groupAtRisk={ctx.group_at_risk}
      atRisk={ctx.at_risk}
      groupFteCut={ctx.group_fte_cut}
      round={ctx.current_round}
      lastRound={ctx.last_round}
      offer={existing ?? null}
      carriedFromRound={carriedFromRound}
      saved={c.req.query('saved') === '1'}
      isOrganiser={organiserEmails(c.env).has(email)}
    />,
  );
});

app.post('/auth/request', async (c) => {
  const body = await c.req.parseBody();
  const email = normaliseEmail(String(body['email'] ?? ''));

  if (await isOnRoster(c.var.sql, email)) {
    const token = await signMagicToken(c.env.SESSION_SECRET, email);
    const link = `${c.env.APP_URL}/auth/verify?token=${encodeURIComponent(token)}`;
    await sendMagicLink(c.env, email, link);

  } else {
    // reject anything that isn't a name-based address on the allowed domain
    const formatError = emailDomainError(email, c.env.EMAIL_DOMAIN);
    if (formatError) return c.html(<Login domain={c.env.EMAIL_DOMAIN} error={formatError} email={email} />);

    // valid-looking but not on the roster: tell the first organiser so they
    // can follow up, but don't reveal to the visitor whether they're on the list
    const [firstOrganiser] = organiserEmails(c.env);
    if (firstOrganiser) await sendUnknownLoginNotice(c.env, firstOrganiser, email);
  }
  return c.html(<Login domain={c.env.EMAIL_DOMAIN} sent />);
});

app.get('/auth/verify', async (c) => {
  const token = c.req.query('token') ?? '';
  const email = await verifyMagicToken(c.env.SESSION_SECRET, token);
  if (!email) {
    // already signed in? the bad link doesn't matter — send them to the offer view
    if (await sessionEmail(c)) return c.redirect('/');
    // otherwise show the sign-in screen with the error
    return c.html(<Login domain={c.env.EMAIL_DOMAIN} error="This sign-in link is invalid or has expired." />, 400);
  }
  await startSession(c, email);
  return c.redirect('/');
});

app.post('/auth/logout', (c) => {
  endSession(c);
  return c.redirect('/');
});

// ── Member ──────────────────────────────────────────────────────────────────
app.post('/offer', requireAuth, async (c) => {
  const email = c.var.email;
  const ctx = await memberContext(c.var.sql, email);
  if (!ctx) return c.text('Not on the roster', 403);

  // offers are closed once we're past the last round
  if (ctx.current_round > ctx.last_round) return c.redirect('/results');

  const body = await c.req.parseBody();
  const notesRaw = String(body['notes'] ?? '').trim();
  const hmac = await personHmac(c.env.HMAC_SECRET, email);

  await upsertOffer(c.var.sql, {
    hmac,
    groupId: ctx.group_id,
    round: ctx.current_round,
    fte: clamp01(body['fte_frac']),
    vr: clamp01(body['vr_prob']),
    notes: notesRaw ? notesRaw.slice(0, 2000) : null,
  });

  return c.redirect('/?saved=1');
});

// ── Dashboard ───────────────────────────────────────────────────────────────
// Open to all members. The organiser sees every round; everyone else sees all
// rounds *except* the current (still-open) one. Free-text notes stay organiser-only.
app.get('/results', requireAuth, async (c) => {
  const isOrganiser = organiserEmails(c.env).has(c.var.email);

  const dept = await department(c.var.sql);
  if (!dept) return c.text('No department configured.', 500);

  const rounds = visibleRounds(dept.current_round, isOrganiser);

  // nothing yet visible (non-organiser while only the first round is open)
  if (rounds.length === 0) {
    return c.html(
      <Results
        round={0}
        rounds={[]}
        groups={[]}
        fteDist={[]}
        offers={[]}
        isOrganiser={isOrganiser}
        currentRound={dept.current_round}
        lastRound={dept.last_round}
        salaryCutTarget={dept.salary_cut_target}
      />,
    );
  }

  // Clamp to an allowed round (prevents members peeking at the current round via ?round=).
  const requested = parseInt(c.req.query('round') ?? '', 10);
  const round = clampRound(requested, rounds, rounds[rounds.length - 1]!);
  const groups = await groupAggregates(c.var.sql, dept.dept_id, round);
  const fteDist = await fteDistribution(c.var.sql, dept.dept_id, round);

  // Organiser-only: a flat, FTE-sorted list of offers, each with a signed token
  // that lets them reply by email without ever seeing the recipient's address.
  const offers = isOrganiser
    ? await Promise.all(
        (await offerList(c.var.sql, dept.dept_id, round)).map(async (o) => ({
          fteFrac: o.fte_frac,
          notes: o.notes,
          replyToken: await signReplyToken(c.env.SESSION_SECRET, o.person_hmac, round),
        })),
      )
    : [];

  return c.html(
    <Results
      round={round}
      rounds={rounds}
      groups={groups}
      fteDist={fteDist}
      offers={offers}
      isOrganiser={isOrganiser}
      currentRound={dept.current_round}
      lastRound={dept.last_round}
      salaryCutTarget={dept.salary_cut_target}
    />,
  );
});

// Organiser-only: close the current round and open the next one.
app.post('/advance-round', requireAuth, async (c) => {
  if (!organiserEmails(c.env).has(c.var.email)) return c.text('Forbidden', 403);

  const dept = await department(c.var.sql);
  if (!dept) return c.text('No department configured.', 500);

  await advanceRound(c.var.sql, dept.dept_id);
  return c.redirect('/results');
});

// Organiser-only: reply to a single offer. The token (signed on the results page)
// carries the respondent's one-way code and round; the email address is resolved
// server-side at send time and never reaches the organiser.
app.get('/reply', requireAuth, async (c) => {
  if (!organiserEmails(c.env).has(c.var.email)) return c.text('Forbidden', 403);

  const token = c.req.query('token') ?? '';
  const verified = await verifyReplyToken(c.env.SESSION_SECRET, token);
  if (!verified) return c.text('This reply link is invalid.', 400);

  const offer = await effectiveOffer(c.var.sql, verified.hmac, verified.round);
  return c.html(
    <ReplyForm
      token={token}
      round={verified.round}
      fteFrac={offer?.fte_frac ?? null}
      notes={offer?.notes ?? null}
      sent={c.req.query('sent') === '1'}
    />,
  );
});

app.post('/reply', requireAuth, async (c) => {
  if (!organiserEmails(c.env).has(c.var.email)) return c.text('Forbidden', 403);

  const body = await c.req.parseBody();
  const token = String(body['token'] ?? '');
  const verified = await verifyReplyToken(c.env.SESSION_SECRET, token);
  if (!verified) return c.text('This reply link is invalid.', 400);

  const message = String(body['message'] ?? '').trim();
  if (!message) return c.redirect(`/reply?token=${encodeURIComponent(token)}`);

  const to = await emailForHmac(c.var.sql, c.env.HMAC_SECRET, verified.hmac);
  if (!to) return c.text('Could not find the recipient for this offer.', 404);

  await sendOrganiserMessage(c.env, to, verified.round, message.slice(0, 5000));
  return c.redirect(`/reply?token=${encodeURIComponent(token)}&sent=1`);
});

export default app;
