import postgres from 'postgres';
import app from '../src/index';
import type { Bindings } from '../src/config';
import { signMagicToken } from '../src/auth';

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://user:pass@localhost:5432/fracfte_test';

/** Shared client for seeding/inspecting. Closed in test/setup.ts afterAll. */
export const sql = postgres(TEST_DATABASE_URL, { max: 5, fetch_types: false });

export const ORGANISER = 'org.aniser@example.edu';
export const MEMBER = 'mem.ber@example.edu';

export const makeEnv = (overrides: Partial<Bindings> = {}): Bindings => ({
  APP_URL: 'http://localhost',
  EMAIL_DOMAIN: 'example.edu',
  QANDA_URL: 'https://example.edu/q-and-a',
  DEV_EMAIL_TO_CONSOLE: 'true', // sendMagicLink logs instead of calling SES
  DB_SSL: 'false',
  AWS_REGION: 'eu-west-2',
  SES_SENDER: 'no-reply@test.example',
  ORGANISER_EMAILS: ORGANISER,
  DATABASE_URL: TEST_DATABASE_URL,
  HMAC_SECRET: 'test-hmac-secret',
  SESSION_SECRET: 'test-session-secret',
  AWS_ACCESS_KEY_ID: 'x',
  AWS_SECRET_ACCESS_KEY: 'x',
  ...overrides,
});

/** Drive the real Worker via app.fetch with a mock ExecutionContext, awaiting waitUntil tasks. */
export const fetchApp = async (env: Bindings, path: string, init?: RequestInit): Promise<Response> => {
  const tasks: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (p: Promise<unknown>) => void tasks.push(Promise.resolve(p)),
    passThroughOnException: () => {},
  };
  const res = await app.fetch(
    new Request(new URL(path, 'http://localhost'), init),
    env,
    ctx as unknown as ExecutionContext,
  );
  await Promise.allSettled(tasks); // let per-request sql clients close
  return res;
};

/** POST a urlencoded form, optionally with a session cookie. */
export const postForm = (
  env: Bindings,
  path: string,
  fields: Record<string, string>,
  cookie?: string,
): Promise<Response> =>
  fetchApp(env, path, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      ...(cookie ? { cookie } : {}),
    },
    body: new URLSearchParams(fields).toString(),
  });

/** Mint a magic-link token, consume it, and return the `session=…` cookie pair. */
export const login = async (env: Bindings, email: string): Promise<string> => {
  const token = await signMagicToken(env.SESSION_SECRET, email);
  const res = await fetchApp(env, `/auth/verify?token=${encodeURIComponent(token)}`);
  const setCookie = res.headers.get('set-cookie') ?? '';
  return setCookie.split(';')[0] ?? ''; // "session=<signed value>"
};

// ── DB fixtures ───────────────────────────────────────────────────────────────
export const reset = () => sql`truncate offers, people, groups, depts restart identity cascade`;

export const seedDept = async (
  name = 'Test Dept',
  currentRound = 1,
  lastRound = currentRound,
  salaryCutTarget = 100000,
): Promise<number> => {
  const [d] = await sql<{ dept_id: number }[]>`
    insert into depts (dept_name, current_round, last_round, salary_cut_target)
    values (${name}, ${currentRound}, ${lastRound}, ${salaryCutTarget}) returning dept_id`;
  return d!.dept_id;
};

export const seedGroup = async (
  deptId: number,
  name: string,
  fteCut = 0,
  approxSalary = 50000,
): Promise<number> => {
  const [p] = await sql<{ group_id: number }[]>`
    insert into groups (dept_id, group_name, fte_cut, approx_salary)
    values (${deptId}, ${name}, ${fteCut}, ${approxSalary}) returning group_id`;
  return p!.group_id;
};

export const seedPerson = (groupId: number, email: string, atRisk = false) =>
  sql`insert into people (group_id, email, at_risk) values (${groupId}, ${email}, ${atRisk})`;

export const seedOffer = (o: {
  hmac: string;
  groupId: number;
  round: number;
  fte?: number | null;
  vr?: number | null;
  notes?: string | null;
}) =>
  sql`insert into offers (person_hmac, group_id, round, fte_frac, vr_prob, notes)
      values (${o.hmac}, ${o.groupId}, ${o.round}, ${o.fte ?? null}, ${o.vr ?? null}, ${o.notes ?? null})`;
