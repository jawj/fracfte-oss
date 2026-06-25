-- fracfte schema. Apply with: psql "$DEV_DATABASE_URL" -f schema.sql
-- Quasi-anonymous: offers are keyed by HMAC(secret, normalised email), never email.

begin;

create table if not exists depts (
  dept_id       serial primary key,
  dept_name     text    not null,
  current_round integer not null default 1,
  last_round    integer not null default 1,   -- total number of offer rounds planned
  salary_cut_target integer not null
);

-- migrate already-created databases
alter table depts add column if not exists last_round integer not null default 1;
alter table depts add column if not exists salary_cut_target integer not null default 0;

create table if not exists groups (
  group_id   serial primary key,
  dept_id    integer not null references depts,
  group_name text    not null,
  fte_cut    float   not null default 0,   -- target FTE reduction for this group
  approx_salary integer not null -- average salary estimate
);

alter table groups add column if not exists approx_salary integer not null default 0;

-- The roster / auth whitelist. Holds email; holds no offer data.
create table if not exists people (
  person_id serial primary key,
  group_id  integer not null references groups,
  email     text    not null unique,      -- store normalised (trimmed, lowercased)
  at_risk   boolean not null default false
);

-- Offers. Hold person_hmac; hold no email/identifier.
create table if not exists offers (
  offer_id    serial primary key,
  person_hmac text        not null,      -- hex HMAC-SHA256(secret, normalised email)
  group_id    integer     not null references groups,
  round       integer     not null,
  fte_frac    float,                     -- fraction of FTE offered up (0..1)
  vr_prob     float,                     -- self-assessed P(accept voluntary redundancy) (0..1)
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (person_hmac, round)            -- one revisable offer per person per round
);

create index if not exists offers_group_round_idx on offers (group_id, round);

-- ---------------------------------------------------------------------------
-- Example seed data. Replace the department, groups and roster below with your
-- own. Emails must be on the EMAIL_DOMAIN configured in wrangler.jsonc
-- (here: example.edu). Uses dept_id = 1 (serial starts at 1).
-- ---------------------------------------------------------------------------
insert into depts (dept_name, salary_cut_target, last_round) values ('Example Department', 623000, 3)
  on conflict do nothing returning *;  -- 1

insert into groups (dept_id, group_name, fte_cut, approx_salary) values
  (1, 'Grade 7 / Asst Prof A', 0.0, 45000),
  (1, 'Grade 8 / Asst Prof B', 1.0, 55000),
  (1, 'Grade 9 / Assoc Prof', 2.0, 65000),
  (1, 'Grade 10 / Prof', 3.0, 100000)
  on conflict do nothing returning *;

-- Grade 10
insert into people (group_id, email, at_risk) values (4, 'a.archer@example.edu', true) on conflict (email) do nothing;
insert into people (group_id, email, at_risk) values (4, 'b.bell@example.edu', true) on conflict (email) do nothing;
insert into people (group_id, email, at_risk) values (4, 'c.chen@example.edu', false) on conflict (email) do nothing;
insert into people (group_id, email, at_risk) values (4, 'd.diaz@example.edu', false) on conflict (email) do nothing;

-- Grade 9
insert into people (group_id, email, at_risk) values (3, 'e.evans@example.edu', true) on conflict (email) do nothing;
insert into people (group_id, email, at_risk) values (3, 'f.ford@example.edu', true) on conflict (email) do nothing;
insert into people (group_id, email, at_risk) values (3, 'g.gray@example.edu', false) on conflict (email) do nothing;
insert into people (group_id, email, at_risk) values (3, 'h.hughes@example.edu', false) on conflict (email) do nothing;

-- Grade 8
insert into people (group_id, email, at_risk) values (2, 'i.iqbal@example.edu', false) on conflict (email) do nothing;
insert into people (group_id, email, at_risk) values (2, 'j.jones@example.edu', true) on conflict (email) do nothing;
insert into people (group_id, email, at_risk) values (2, 'k.khan@example.edu', false) on conflict (email) do nothing;

-- Grade 7
insert into people (group_id, email, at_risk) values (1, 'l.lopez@example.edu', false) on conflict (email) do nothing;
insert into people (group_id, email, at_risk) values (1, 'm.murphy@example.edu', false) on conflict (email) do nothing;

commit;
