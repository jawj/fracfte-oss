import { describe, it, expect, beforeEach } from 'vitest';
import {
  sql,
  reset,
  seedDept,
  seedGroup,
  seedPerson,
  seedOffer,
} from './helpers';
import {
  memberContext,
  effectiveOffer,
  groupAggregates,
  fteDistribution,
  offerList,
  emailForHmac,
  advanceRound,
  department,
} from '../src/queries';
import { personHmac } from '../src/hmac';

beforeEach(reset);

describe('memberContext', () => {
  it('returns the group + dept context for a roster member', async () => {
    const dept = await seedDept('Economics', 2, 4);
    const group = await seedGroup(dept, 'Grade 9 Research', 1.5);
    await seedPerson(group, 'm@x.com', true); // this member is at risk
    await seedPerson(group, 'other@x.com'); // headcount = 2, only 1 at risk

    expect(await memberContext(sql, 'm@x.com')).toEqual({
      group_id: group,
      group_name: 'Grade 9 Research',
      group_fte_cut: 1.5,
      group_people: 2,
      group_at_risk: 1,
      at_risk: true,
      dept_name: 'Economics',
      current_round: 2,
      last_round: 4,
    });
  });

  it('returns null for an unknown email', async () => {
    expect(await memberContext(sql, 'nobody@x.com')).toBeNull();
  });
});

describe('effectiveOffer (carry-forward / override)', () => {
  it('carries an earlier round forward and lets later rounds override', async () => {
    const dept = await seedDept('D', 2);
    const group = await seedGroup(dept, 'P');
    await seedOffer({ hmac: 'h', groupId: group, round: 1, fte: 0.2, vr: 0, notes: 'r1' });

    // As of round 1: the round-1 offer.
    expect(await effectiveOffer(sql, 'h', 1)).toMatchObject({ fte_frac: 0.2, round: 1 });
    // As of round 2 with no round-2 offer: still carries round 1.
    expect(await effectiveOffer(sql, 'h', 2)).toMatchObject({ fte_frac: 0.2, round: 1 });

    await seedOffer({ hmac: 'h', groupId: group, round: 2, fte: 0.6, vr: 0.75, notes: 'r2' });
    expect(await effectiveOffer(sql, 'h', 2)).toMatchObject({ fte_frac: 0.6, round: 2 });
    // Viewing round 1 still shows the round-1 offer.
    expect(await effectiveOffer(sql, 'h', 1)).toMatchObject({ fte_frac: 0.2, round: 1 });
  });

  it('returns null when the person has never offered', async () => {
    expect(await effectiveOffer(sql, 'never', 5)).toBeNull();
  });
});

describe('groupAggregates', () => {
  let dept: number;
  let groupA: number;
  let groupB: number;

  beforeEach(async () => {
    dept = await seedDept('D', 2);
    groupA = await seedGroup(dept, 'Group A', 1.0, 60000);
    groupB = await seedGroup(dept, 'Group B', 0, 40000);
    // headcount is independent of who has offered
    await seedPerson(groupA, 'a1@x.com', true); // 2 of 3 in group A at risk
    await seedPerson(groupA, 'a2@x.com', true);
    await seedPerson(groupA, 'a3@x.com');
    await seedPerson(groupB, 'b1@x.com');

    // Group A offers across rounds
    await seedOffer({ hmac: 'h1', groupId: groupA, round: 1, fte: 0.2, vr: 0 }); // carries to r2
    await seedOffer({ hmac: 'h2', groupId: groupA, round: 1, fte: 0.4, vr: 0.5 });
    await seedOffer({ hmac: 'h2', groupId: groupA, round: 2, fte: 0.6, vr: 0.75 }); // overrides h2
    await seedOffer({ hmac: 'h3', groupId: groupA, round: 2, fte: 0.8, vr: 1, notes: 'leaving' });
  });

  it('aggregates round 1 (no carry-forward / override yet)', async () => {
    const [a, b] = await groupAggregates(sql, dept, 1);
    // round 1: everyone with an offer submitted it this round, so offers === changed
    expect(a).toMatchObject({
      group_name: 'Group A',
      approx_salary: 60000,
      n_people: 3,
      n_at_risk: 2,
      n_offers: 2,
      n_changed: 2,
    });
    expect(a!.sum_fte).toBeCloseTo(0.6, 10);
    expect(a!.vr_dist).toEqual([1, 0, 1, 0, 0]); // h1→0, h2→0.5(bucket2)
    expect(b).toMatchObject({
      group_name: 'Group B',
      n_people: 1,
      n_at_risk: 0,
      n_offers: 0,
      n_changed: 0,
      vr_dist: [0, 0, 0, 0, 0],
    });
  });

  it('aggregates round 2 with offers carried forward and overridden', async () => {
    const [a] = await groupAggregates(sql, dept, 2);
    // 3 effective offers, but only h2 (resubmitted) + h3 (new) changed in round 2
    expect(a).toMatchObject({ group_name: 'Group A', n_people: 3, n_at_risk: 2, n_offers: 3, n_changed: 2 });
    expect(a!.sum_fte).toBeCloseTo(1.6, 10); // h1 0.2 (carried) + h2 0.6 (overridden) + h3 0.8
    expect(a!.vr_dist).toEqual([1, 0, 0, 1, 1]); // 0→b0, 0.75→b3, 1→b4
  });
});

describe('offerList', () => {
  it('returns one effective offer per person, FTE-descending, with notes', async () => {
    const dept = await seedDept('D', 2);
    const groupA = await seedGroup(dept, 'Group A');
    const groupB = await seedGroup(dept, 'Group B');

    await seedOffer({ hmac: 'h1', groupId: groupA, round: 1, fte: 0.2, notes: 'r1' }); // carries to r2
    await seedOffer({ hmac: 'h2', groupId: groupA, round: 1, fte: 0.4 });
    await seedOffer({ hmac: 'h2', groupId: groupA, round: 2, fte: 0.6, notes: 'updated' }); // overrides h2
    await seedOffer({ hmac: 'h3', groupId: groupB, round: 2, fte: 0.8, notes: 'leaving' });
    await seedOffer({ hmac: 'h4', groupId: groupB, round: 2, fte: null }); // null sorts last

    expect(await offerList(sql, dept, 2)).toEqual([
      { person_hmac: 'h3', fte_frac: 0.8, notes: 'leaving' },
      { person_hmac: 'h2', fte_frac: 0.6, notes: 'updated' },
      { person_hmac: 'h1', fte_frac: 0.2, notes: 'r1' },
      { person_hmac: 'h4', fte_frac: null, notes: null },
    ]);
  });

  it('respects the round cap (only offers at round <= N)', async () => {
    const dept = await seedDept('D', 2);
    const group = await seedGroup(dept, 'G');
    await seedOffer({ hmac: 'h1', groupId: group, round: 1, fte: 0.3 });
    await seedOffer({ hmac: 'h2', groupId: group, round: 2, fte: 0.9 });

    expect(await offerList(sql, dept, 1)).toEqual([
      { person_hmac: 'h1', fte_frac: 0.3, notes: null },
    ]);
  });
});

describe('emailForHmac', () => {
  it('resolves a person_hmac back to the roster email, or null if none matches', async () => {
    const secret = 'test-secret';
    const dept = await seedDept('D', 1);
    const group = await seedGroup(dept, 'G');
    await seedPerson(group, 'a.member@example.edu');
    await seedPerson(group, 'b.other@example.edu');

    const hmac = await personHmac(secret, 'b.other@example.edu');
    expect(await emailForHmac(sql, secret, hmac)).toBe('b.other@example.edu');
    expect(await emailForHmac(sql, secret, 'no-such-hmac')).toBeNull();
  });
});

describe('fteDistribution', () => {
  it('buckets positive offers department-wide, carrying earlier rounds forward', async () => {
    const dept = await seedDept('D', 2);
    const groupA = await seedGroup(dept, 'Group A');
    const groupB = await seedGroup(dept, 'Group B');

    // two people at 0.2 (one carried from round 1), one at 0.6, one zero, one null
    await seedOffer({ hmac: 'h1', groupId: groupA, round: 1, fte: 0.2 }); // carries to r2
    await seedOffer({ hmac: 'h2', groupId: groupB, round: 2, fte: 0.2 });
    await seedOffer({ hmac: 'h3', groupId: groupA, round: 2, fte: 0.6 });
    await seedOffer({ hmac: 'h4', groupId: groupB, round: 2, fte: 0 }); // excluded (not > 0)
    await seedOffer({ hmac: 'h5', groupId: groupA, round: 2, fte: null }); // excluded

    expect(await fteDistribution(sql, dept, 2)).toEqual([
      { fte_frac: 0.2, count: 2 },
      { fte_frac: 0.6, count: 1 },
    ]);
  });

  it('respects override and the round cap', async () => {
    const dept = await seedDept('D', 3);
    const group = await seedGroup(dept, 'G');
    await seedOffer({ hmac: 'h1', groupId: group, round: 1, fte: 0.2 });
    await seedOffer({ hmac: 'h1', groupId: group, round: 2, fte: 0.8 }); // overrides

    // as of round 1, only the 0.2 offer exists
    expect(await fteDistribution(sql, dept, 1)).toEqual([{ fte_frac: 0.2, count: 1 }]);
    // as of round 2, the override wins
    expect(await fteDistribution(sql, dept, 2)).toEqual([{ fte_frac: 0.8, count: 1 }]);
  });
});

describe('advanceRound', () => {
  it('advances one round at a time, capped at last_round + 1', async () => {
    const dept = await seedDept('D', 1, 2); // current 1, last 2

    expect(await advanceRound(sql, dept)).toBe(2);
    expect(await advanceRound(sql, dept)).toBe(3); // last_round + 1 — offers now closed
    expect(await advanceRound(sql, dept)).toBe(3); // capped; cannot go further
  });
});

describe('department', () => {
  it('returns the single department row', async () => {
    const id = await seedDept('Only Dept', 3, 3, 250000);
    expect(await department(sql)).toEqual({
      dept_id: id,
      current_round: 3,
      last_round: 3,
      salary_cut_target: 250000,
    });
  });
});
