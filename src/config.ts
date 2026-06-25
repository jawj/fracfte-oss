import type { Sql } from 'postgres';

/** Worker bindings (set in wrangler.jsonc `vars` and via `wrangler secret put`). */
export type Bindings = {
  // vars
  APP_URL: string;
  EMAIL_DOMAIN: string; // the only address domain allowed to sign in, e.g. "example.edu"
  QANDA_URL: string; // where /q-and-a redirects (your own Q&A doc/page)
  DEV_EMAIL_TO_CONSOLE?: string;
  DB_SSL?: string; // "true" in prod → validate the server cert (verify-full)
  AWS_REGION: string;
  SES_SENDER: string;
  ORGANISER_EMAILS: string; // comma-separated

  // secrets
  DATABASE_URL: string;
  HMAC_SECRET: string;
  SESSION_SECRET: string;
  AWS_ACCESS_KEY_ID: string;
  AWS_SECRET_ACCESS_KEY: string;
};

export type AppEnv = { Bindings: Bindings; Variables: { sql: Sql; email: string } };

export const isDevEmail = (env: Bindings) => env.DEV_EMAIL_TO_CONSOLE === 'true';

export const organiserEmails = (env: Bindings): Set<string> =>
  new Set(
    env.ORGANISER_EMAILS.split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
