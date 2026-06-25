import type { FC } from 'hono/jsx';
import { Layout } from './layout';
import { VR_OPTIONS } from '../vr';
import type { FteBucket } from '../queries';

export type GroupAgg = {
  group_name: string;
  fte_cut: number;
  approx_salary: number; // average salary estimate for the group
  n_people: number;
  n_at_risk: number;
  n_offers: number;
  n_changed: number;
  sum_fte: number;
  vr_dist: number[]; // counts per VR_OPTIONS bucket
};

// One respondent's effective offer, with a signed token an organiser uses to reply
// (the token resolves to an email only server-side — never shown here).
export type ReplyableOffer = { fteFrac: number | null; notes: string | null; replyToken: string };

// Multiplier on salary to account for employer NI and pension contributions.
const ON_COST = 1.285;

// Estimated annual saving from the FTE reductions a group has offered.
const groupSaving = (p: GroupAgg): number => p.sum_fte * p.approx_salary * ON_COST;

const gbp = (v: number): string => v === 0 ? '—' : '£' + Math.round(v / 1000).toLocaleString('en-GB') + 'K';

// A column heading whose explanatory note appears on hover or tap.
const Hint: FC<{ label: string; tip: string; right?: boolean }> = ({ label, tip, right }) => (
  <span class={`hint${right ? ' right' : ''}`} tabindex={0}>
    {label}
    <span class="tip">{tip}</span>
  </span>
);

export const Results: FC<{
  round: number;
  rounds: number[];
  groups: GroupAgg[];
  fteDist: FteBucket[];
  offers: ReplyableOffer[];
  isOrganiser: boolean;
  currentRound: number;
  lastRound: number;
  salaryCutTarget: number;
}> = ({ round, rounds, groups, fteDist, offers, isOrganiser, currentRound, lastRound, salaryCutTarget }) => {
  const totalSaving = groups.reduce((s, p) => s + groupSaving(p), 0);
  const targetFrac = salaryCutTarget > 0 ? totalSaving / salaryCutTarget : null;
  const fteMax = Math.max(1, ...fteDist.map((b) => b.count));
  return (
  <Layout title="Results">
    <div class="row">
      <h1>Results</h1>
      <a href="/">Back to my offer</a>
    </div>

    {currentRound <= lastRound ? (
      !isOrganiser ? (
        <p class="muted">
          The current round ({currentRound}) is still open: its results are hidden until it closes. When available, the results will include a breakdown of the offered FTE reductions and estimates of the resulting savings (by group), and the distribution of offered FTE reductions (across all of us).
        </p>
      ) : (
        <form
          method="post"
          action="/advance-round"
          onsubmit={`return confirm('Close round ${currentRound} and open round ${currentRound + 1}? This cannot be undone.')`}
        >
          <button type="submit">Advance to round {currentRound + 1}</button>
        </form>
      )
    ) : null}

    {rounds.length === 0 ? (
      <p>Results will be available here once round {currentRound} closes.</p>
    ) : (
      <>
        <form method="get" action="/results">
          <label for="round">Round</label>
          <select id="round" name="round" onchange="this.form.submit()">
            {rounds.map((r) => (
              <option value={String(r)} selected={r === round}>
                Round {r}
              </option>
            ))}
          </select>
        </form>

        <h2>Fractional FTE offers</h2>
        <p class="muted">
          Tap or hover on column headings for details.
        </p>
        <div style="overflow-x: auto">
          <table>
            <thead>
              <tr>
                <th style="min-width: 9rem">Group</th>
                <th class="num">
                  <Hint label="People" tip="The group's headcount" />
                </th>
                <th class="num">
                  <Hint label="At risk" tip="Number of people in this group at risk of redundancy" />
                </th>
                <th class="num">
                  <Hint
                    label="All offers"
                    tip="Number of people submitting offers (including zero offers) as of this round (earlier rounds carry forward)"
                  />
                </th>
                <th class="num">
                  <Hint
                    label="New offers"
                    tip="Number of people (re-)submitting offers (including zero offers) in this round"
                  />
                </th>
                <th class="num">Target FTE cut</th>
                <th class="num">
                  <Hint label="Total FTE offered" tip="Sum of the fractional reductions offered" />
                </th>
                <th class="num">
                  <Hint label="vs target" tip="FTE offered minus target cut in this group" right />
                </th>
                <th class="num">
                  <Hint
                    label="Avg salary"
                    tip="Assumed average salary for the group, used for estimating savings"
                    right
                  />
                </th>
                <th class="num">
                  <Hint
                    label="Est. saving"
                    tip={`FTE offered × group average salary × ${ON_COST} (to allow for employer NI, pension, apprenticeship levy)`}
                    right
                  />
                </th>
              </tr>
            </thead>
            <tbody>
              {groups.map((p) => {
                const meets = p.sum_fte >= p.fte_cut;
                const delta = p.sum_fte - p.fte_cut;
                return (
                  <tr>
                    <td>{p.group_name}</td>
                    <td class="num">{p.n_people}</td>
                    <td class="num">{p.n_at_risk}</td>
                    <td class="num">{p.n_offers}</td>
                    <td class="num">{p.n_changed}</td>
                    <td class="num">{p.fte_cut.toFixed(2)}</td>
                    <td class="num">{p.sum_fte.toFixed(2)}</td>
                    <td class={`num ${meets ? 'ok' : 'short'}`}>
                      {(delta >= 0 ? '+' : '') + delta.toFixed(2)}
                    </td>
                    <td class="num">{gbp(p.approx_salary)}</td>
                    <td class="num">{gbp(groupSaving(p))}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <th colspan={9} style="text-align: right">
                  Estimated total saving
                  {targetFrac !== null
                    ? ` (${(targetFrac * 100).toFixed(0)}% of ${gbp(salaryCutTarget)} target)`
                    : null}
                </th>
                <td class="num"><strong>{gbp(totalSaving)}</strong></td>
              </tr>
            </tfoot>
          </table>
        </div>

        {fteDist.length > 0 ? (
          <>
            <h3>Distribution of offers</h3>
            <p class="muted">
              Positive reductions offered across the department as of round {round}.
            </p>
            <div class="fte-dist">
              {fteDist.map((b) => (
                <div class="fte-row">
                  <div class="fte-label">{b.fte_frac.toFixed(2)} FTE</div>
                  <div class="fte-track">
                    <div class="fte-bar" style={`width: ${(b.count / fteMax) * 100}%`}></div>
                  </div>
                  <div class="fte-count">{b.count}</div>
                </div>
              ))}
            </div>
          </>
        ) : null}

        <h2>Voluntary redundancy</h2>
        <p class="muted">
          Distribution of responses by group as of round {round}. These do not contribute to the estimated savings above.
        </p>
        <div style="overflow-x: auto">
          <table>
            <thead>
              <tr>
                <th style="min-width: 9rem">Group</th>
                {VR_OPTIONS.map((o) => (
                  <th class="num vr-h">{o.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map((p) => (
                <tr>
                  <td>{p.group_name}</td>
                  {VR_OPTIONS.map((_, i) => (
                    <td class="num">{p.vr_dist[i] ?? 0}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {isOrganiser && offers.length > 0 ? (
          <>
            <h2>Offers</h2>
            <p class="muted">
              Visible to organisers only. Largest FTE reduction first; no identities are
              shown. Use <strong>Reply</strong> to email a response — the recipient is
              addressed for you, so you never learn who it is.
            </p>
            <ul class="offers">
              {offers.map((o) => (
                <li>
                  <span class="offer-fte">
                    {o.fteFrac != null ? `${o.fteFrac.toFixed(2)} FTE` : '—'}
                  </span>
                  {o.notes ? <span class="offer-note"> {o.notes}</span> : null}{' '}
                  — <a href={`/reply?token=${encodeURIComponent(o.replyToken)}`}>Reply</a>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </>
    )}
  </Layout>
  );
};
