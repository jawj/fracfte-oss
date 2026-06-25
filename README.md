# fracfte

A small, quasi-anonymous web app for collecting voluntary offers of FTE
reductions (and willingness to take voluntary redundancy) among colleagues, to
help reduce the threat of compulsory redundancies.

Offers are stored against `HMAC(secret, email)` — never an email or name — so the
organiser cannot casually or accidentally see who offered what while browsing the
data. It is *quasi*-anonymous: because the organiser holds the secret key and the
roster, deliberate de-anonymisation remains technically possible. This is stated
to users on the sign-in page.

## Stack

- **Hono** on **Cloudflare Workers** (TypeScript, server-rendered JSX, no client build)
- **Neon Postgres** queried directly with **postgres.js**
- Email sign-in links via **AWS SES** (signed with `aws4fetch`)

## Layout

| File | Purpose |
|---|---|
| `schema.sql` | DB schema + example seed data |
| `src/index.tsx` | Hono app + routes |
| `src/db.ts` | per-request postgres.js client connecting directly via `DATABASE_URL` |
| `src/auth.ts` | magic-link tokens, session cookie, `requireAuth`/`requireOrganiser` |
| `src/email.ts` | SES send (logs to console in dev) |
| `src/hmac.ts` | `normaliseEmail` + `personHmac` + `emailDomainError` |
| `src/config.ts` | typed bindings + organiser allowlist |
| `src/views/*.tsx` | login, offer form, organiser dashboard |

## Routes

- `GET /` — sign-in page, or your offer form if logged in
- `POST /auth/request` — email a sign-in link (only if on the roster)
- `GET /auth/verify` — consume link, set session cookie
- `POST /auth/logout`
- `POST /offer` — upsert your offer for the current round
- `GET /results` — aggregate dashboard, shows only previous rounds
- `GET /q-and-a` — redirects to your own Q&A doc (`QANDA_URL`)

## Configuration

Non-secret settings live in `wrangler.jsonc` under `vars`; secrets are set with
`wrangler secret put <NAME>` (and, for local dev, in `.dev.vars`).

| Name | Where | Purpose |
|---|---|---|
| `APP_URL` | var | public base URL, used to build sign-in links |
| `EMAIL_DOMAIN` | var | the only email domain allowed to sign in (e.g. `example.edu`) |
| `QANDA_URL` | var | where `/q-and-a` redirects |
| `ORGANISER_EMAILS` | var | comma-separated organiser addresses |
| `AWS_REGION`, `SES_SENDER` | var | AWS SES region + verified sender |
| `DEV_EMAIL_TO_CONSOLE` | var | `"true"` logs emails instead of sending them |
| `DB_SSL` | var | `"true"` in prod → validate the DB server's TLS cert |
| `DATABASE_URL` | secret | Postgres connection string |
| `HMAC_SECRET` | secret | keys the one-way person code (keep stable, see below) |
| `SESSION_SECRET` | secret | signs magic-link tokens and session cookies |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | secret | SES credentials |

Edit the example values in `wrangler.jsonc` and the seed data in `schema.sql`
(the department, groups and roster) to match your own setup before deploying.

## Local development

You need Node, [pnpm](https://pnpm.io/), and a Postgres database. The quickest
local DB is the bundled Docker Compose one; alternatively point at a Neon dev
branch.

1. `pnpm install`
2. Start a local Postgres and apply the schema. Either:
   - **Docker:** `docker compose up -d` — this starts Postgres and auto-applies
     `schema.sql` (schema + example seed) on first launch; or
   - **Neon dev branch:** create a database and run
     `psql "<neon-connection-string>" -f schema.sql`.
3. `cp .dev.vars.example .dev.vars` and fill in the dev secrets. Set
   `DATABASE_URL` to your local/Neon connection string.
4. Keep `DEV_EMAIL_TO_CONSOLE: "true"` (in `wrangler.jsonc` vars) so sign-in
   links are printed to the console instead of emailed.
5. `pnpm dev`, open <http://localhost:8787>, sign in with a seeded roster email,
   and follow the link printed in the terminal.

Run the tests with `pnpm test` (they need the Docker Compose Postgres running;
they use a separate `fracfte_test` database). Type-check with `pnpm typecheck`.

## Deploy

1. **Create a Neon Postgres database.** Sign up at
   [neon.tech](https://neon.tech), create a project, and copy its connection
   string. Apply the schema:
   `psql "<neon-connection-string>" -f schema.sql`
   (a pooled connection string requiring TLS is recommended for production).
2. **Set up Cloudflare Workers.** Sign up at
   [cloudflare.com](https://dash.cloudflare.com/sign-up), then authenticate
   Wrangler with `npx wrangler login`.
3. **Verify a sender in AWS SES.** Verify a sending domain or address, and create
   an IAM user with `ses:SendEmail` permission for its access keys.
4. **Set the non-secret vars** in `wrangler.jsonc` (`APP_URL`, `EMAIL_DOMAIN`,
   `QANDA_URL`, `AWS_REGION`, `SES_SENDER`, `ORGANISER_EMAILS`,
   `DEV_EMAIL_TO_CONSOLE: "false"`, `DB_SSL: "true"`).
5. **Set the secrets:**
   ```
   wrangler secret put DATABASE_URL        # the Neon connection string
   wrangler secret put HMAC_SECRET
   wrangler secret put SESSION_SECRET
   wrangler secret put AWS_ACCESS_KEY_ID
   wrangler secret put AWS_SECRET_ACCESS_KEY
   ```
6. `pnpm deploy`.

> **Keep `HMAC_SECRET` stable.** Changing it changes every `person_hmac`, orphaning
> all existing offers.

## Data model

`depts` → `groups` (with target `fte_cut`) → `people` (the roster / auth whitelist,
holds email). `offers` holds `person_hmac`, `group_id`, `round`, `fte_frac`,
`vr_prob`, `notes` — and **no email**. One revisable offer per person per round
(`unique (person_hmac, round)`). Rounds advance by bumping `depts.current_round`.

## Licence

MIT — see [LICENSE](LICENSE).
