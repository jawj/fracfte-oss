import type { Sql } from 'postgres';
import { personHmac } from './hmac';
import type { OfferData } from './views/offer';
import type { GroupAgg } from './views/results';

export type MemberCtx = {
  group_id: number;
  group_name: string;
  group_fte_cut: number;
  group_people: number;
  group_at_risk: number;
  at_risk: boolean;
  dept_name: string;
  current_round: number;
  last_round: number;
};

/** The logged-in member's group (with headcount + target) and the dept's rounds, or null if not on the roster. */
export const memberContext = async (sql: Sql, email: string): Promise<MemberCtx | null> => {
  const [row] = await sql<MemberCtx[]>`
    select p.group_id, p.at_risk, g.group_name, g.fte_cut as group_fte_cut,
      (select count(*) from people pe where pe.group_id = g.group_id)::int as group_people,
      (select count(*) from people pe where pe.group_id = g.group_id and pe.at_risk)::int as group_at_risk,
      d.dept_name, d.current_round, d.last_round
    from people p
    join groups g on g.group_id = p.group_id
    join depts d on d.dept_id = g.dept_id
    where p.email = ${email}`;
  return row ?? null;
};

export type EffectiveOffer = OfferData & { round: number };

/**
 * A person's effective offer as of `currentRound`: their latest submission at
 * any round <= currentRound (later rounds override earlier ones; earlier ones
 * carry forward). Returns null if they have never offered.
 */
export const effectiveOffer = async (
  sql: Sql,
  hmac: string,
  currentRound: number,
): Promise<EffectiveOffer | null> => {
  const [row] = await sql<EffectiveOffer[]>`
    select fte_frac, vr_prob, notes, round from offers
    where person_hmac = ${hmac} and round <= ${currentRound}
    order by round desc limit 1`;
  return row ?? null;
};

/** The single department row (this app serves one department). */
export const department = async (
  sql: Sql,
): Promise<{ dept_id: number; current_round: number; last_round: number; salary_cut_target: number } | null> => {
  const [row] = await sql<
    { dept_id: number; current_round: number; last_round: number; salary_cut_target: number }[]
  >`
    select dept_id, current_round, last_round, salary_cut_target from depts order by dept_id limit 1`;
  return row ?? null;
};

/**
 * Per-group aggregates for a department as of `round`, with offers carried
 * forward (each person's latest offer at round <= N). VR responses are bucketed
 * into the 5-point scale (index = round(vr_prob * 4)) rather than summed.
 */
export const groupAggregates = async (
  sql: Sql,
  deptId: number,
  round: number,
): Promise<GroupAgg[]> => {
  const rows = await sql<GroupAgg[]>`
    with effective as (
      select distinct on (person_hmac) person_hmac, group_id, fte_frac, vr_prob
      from offers
      where round <= ${round}
      order by person_hmac, round desc
    )
    select g.group_name, g.fte_cut, g.approx_salary,
      (select count(*) from people pe where pe.group_id = g.group_id)::int as n_people,
      (select count(*) from people pe where pe.group_id = g.group_id and pe.at_risk)::int as n_at_risk,
      count(e.person_hmac)::int as n_offers,
      (select count(*) from offers o2 where o2.group_id = g.group_id and o2.round = ${round})::int as n_changed,
      coalesce(sum(e.fte_frac), 0)::float8 as sum_fte,
      jsonb_build_array(
        count(*) filter (where round(e.vr_prob * 4)::int = 0),
        count(*) filter (where round(e.vr_prob * 4)::int = 1),
        count(*) filter (where round(e.vr_prob * 4)::int = 2),
        count(*) filter (where round(e.vr_prob * 4)::int = 3),
        count(*) filter (where round(e.vr_prob * 4)::int = 4)
      ) as vr_dist
    from groups g
    left join effective e on e.group_id = g.group_id
    where g.dept_id = ${deptId}
    group by g.group_id, g.group_name, g.fte_cut, g.approx_salary
    order by g.approx_salary desc`;
  return [...rows];
};

export type FteBucket = { fte_frac: number; count: number };

/**
 * Distribution of positive FTE-reduction offers across the whole department as
 * of `round` (each person's latest offer at round <= N, carried forward).
 * Excludes zero/null offers, and only returns FTE values someone actually chose.
 */
export const fteDistribution = async (
  sql: Sql,
  deptId: number,
  round: number,
): Promise<FteBucket[]> => {
  const rows = await sql<FteBucket[]>`
    with effective as (
      select distinct on (o.person_hmac) o.fte_frac
      from offers o
      join groups g on g.group_id = o.group_id
      where o.round <= ${round} and g.dept_id = ${deptId}
      order by o.person_hmac, o.round desc
    )
    select fte_frac::float8 as fte_frac, count(*)::int as count
    from effective
    where fte_frac > 0
    group by fte_frac
    order by fte_frac`;
  return [...rows];
};

export type OfferRow = { person_hmac: string; fte_frac: number | null; notes: string | null };

/**
 * Every member's effective offer across the department as of `round` (each
 * person's latest offer at round <= N), as a flat list for organisers to reply
 * to. Ordered by FTE reduction offered (largest first) so the order carries no
 * other identifying signal. Returns the person_hmac so a reply can be addressed
 * server-side without exposing the email.
 */
export const offerList = async (sql: Sql, deptId: number, round: number): Promise<OfferRow[]> => {
  const rows = await sql<OfferRow[]>`
    with effective as (
      select distinct on (o.person_hmac) o.person_hmac, o.fte_frac, o.notes
      from offers o
      join groups g on g.group_id = o.group_id
      where o.round <= ${round} and g.dept_id = ${deptId}
      order by o.person_hmac, o.round desc
    )
    select person_hmac, fte_frac::float8 as fte_frac, notes
    from effective
    order by fte_frac desc nulls last, person_hmac`;
  return [...rows];
};

/**
 * Resolve a person_hmac back to its roster email by hashing each member's
 * address (the HMAC is one-way, so we match forwards). Server-side only — used
 * solely to address an organiser's reply; the email is never returned to a view.
 */
export const emailForHmac = async (sql: Sql, secret: string, hmac: string): Promise<string | null> => {
  const rows = await sql<{ email: string }[]>`select email from people`;
  for (const { email } of rows) {
    if ((await personHmac(secret, email)) === hmac) return email;
  }
  return null;
};

/** Upsert a person's offer for a round (one revisable offer per person per round). */
export const upsertOffer = async (
  sql: Sql,
  o: { hmac: string; groupId: number; round: number; fte: number | null; vr: number | null; notes: string | null },
): Promise<void> => {
  await sql`
    insert into offers (person_hmac, group_id, round, fte_frac, vr_prob, notes, updated_at)
    values (${o.hmac}, ${o.groupId}, ${o.round}, ${o.fte}, ${o.vr}, ${o.notes}, now())
    on conflict (person_hmac, round) do update set
      fte_frac = excluded.fte_frac,
      vr_prob = excluded.vr_prob,
      notes = excluded.notes,
      updated_at = now()`;
};

/**
 * Advance the department to the next round, capped at last_round + 1 (the state
 * in which all planned rounds are complete and offers are closed). Returns the
 * department's new current_round.
 */
export const advanceRound = async (sql: Sql, deptId: number): Promise<number> => {
  const [row] = await sql<{ current_round: number }[]>`
    update depts
    set current_round = least(current_round + 1, last_round + 1)
    where dept_id = ${deptId}
    returning current_round`;
  return row!.current_round;
};

/** Whether an email is on the roster (without revealing it to the caller's response). */
export const isOnRoster = async (sql: Sql, email: string): Promise<boolean> => {
  const [row] = await sql`select 1 from people where email = ${email}`;
  return row !== undefined;
};

/**
 * Rounds a viewer may see: the organiser sees every round up to the current one;
 * everyone else sees all rounds *except* the current (still-open) one.
 */
export const visibleRounds = (currentRound: number, isOrganiser: boolean): number[] => {
  const max = isOrganiser ? currentRound : currentRound - 1;
  return Array.from({ length: Math.max(0, max) }, (_, i) => i + 1);
};

/** Pick a requested round if allowed, else fall back (prevents peeking via ?round=). */
export const clampRound = (requested: number, rounds: number[], fallback: number): number =>
  rounds.includes(requested) ? requested : fallback;
