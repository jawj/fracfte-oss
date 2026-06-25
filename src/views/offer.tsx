import type { FC } from 'hono/jsx';
import { Layout } from './layout';
import { VR_OPTIONS, closestVrValue } from '../vr';
import { fteSentence } from '../fte';
import { PrivacyNote } from './privacy-note';

// Reuse the very same function in the browser to keep #fte_msg in sync with the slider.
const fteSliderScript = `
  const fteSentence = ${fteSentence.toString()};
  (function () {
    var input = document.getElementById('fte_frac');
    var msg = document.getElementById('fte_msg');
    input.addEventListener('input', function () { msg.innerHTML = fteSentence(+input.value); });
  })();
`;

export type OfferData = { fte_frac: number | null; vr_prob: number | null; notes: string | null };

export const OfferForm: FC<{
  deptName: string;
  groupName: string;
  groupPeople: number;
  groupAtRisk: number;
  atRisk: boolean;
  groupFteCut: number;
  round: number;
  lastRound: number;
  offer: OfferData | null;
  carriedFromRound?: number;
  saved?: boolean;
  isOrganiser?: boolean;
}> = ({
  deptName,
  groupName,
  groupPeople,
  groupAtRisk,
  atRisk,
  groupFteCut,
  round,
  lastRound,
  offer,
  carriedFromRound,
  saved,
  isOrganiser,
}) => {
  const fte = offer?.fte_frac ?? 0;
  const vrSelected = closestVrValue(offer?.vr_prob ?? 0);
  return (
    <Layout title="Your voluntary offer">
      <p class="muted">
        Unit: <strong>{deptName}</strong>
        {' '}· Round: <strong>{round} / {lastRound}</strong>
        {' '}· <a href="/results">Results</a>
      </p>

      <div class="row">
        <h1>Your voluntary offer</h1>
        <form method="post" action="/auth/logout">
          <button type="submit">Sign out</button>
        </form>
      </div>

      {saved ? <p class="ok">Saved. You can revise these responses any time while this round remains open.</p> : null}

      {carriedFromRound !== undefined ? (
        <p class="muted">
          Pre-filled from your round {carriedFromRound} offer — review and save to confirm your
          round {round} offer.
        </p>
      ) : null}

      <p><span class="highlight">
        Please <a target="_blank" href="/q-and-a">read the Q&amp;A</a> before submitting your response.
      </span></p>

      <div class="note">
        Your group: <strong>{groupName}</strong>
        <br />
        In this group: <strong>{groupPeople} {groupPeople === 1 ? 'person' : 'people'}, {groupAtRisk} at risk</strong>
        <br />
        Reductions planned across this group: <strong>{groupFteCut} FTE</strong>
        <br /><br />
        <span class="muted">
          If these details are wrong, please let the
          {' '}<a href="mailto:organiser@example.edu">organisers</a> know.
          <br />
          Groups are <strong>not</strong> redundancy pools.
        </span>
      </div>

      <form method="post" action="/offer">
        <div class="field">
          <label for="fte_frac">What’s the largest reduction in FTE you wish to offer?</label>
          <input
            id="fte_frac"
            name="fte_frac"
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={String(fte)}
          />
          <div class="slider-legend">
            <span>No change<br />from present</span>
            <span>Maximum<br />reduction</span>
          </div>
          <p id="fte_msg" dangerouslySetInnerHTML={{ __html: fteSentence(fte) }}></p>
        </div>

        <div class="field">
          <p class="q">Do you think you might take voluntary redundancy?</p>
          <div class="choices">
            {VR_OPTIONS.map((o) => (
              <label>
                <input type="radio" name="vr_prob" value={String(o.value)} checked={o.value === vrSelected} />{' '}
                {o.label}
              </label>
            ))}
          </div>
        </div>

        <div class="field">
          <label for="notes">Notes or conditions (optional)</label>
          <textarea id="notes" name="notes" rows={4}>
            {offer?.notes ?? ''}
          </textarea>
          <p class="muted">Only the organiser sees these. Avoid anything that identifies you.</p>
        </div>

        <button type="submit">Save my offer</button>
      </form>

      <PrivacyNote />

      <script dangerouslySetInnerHTML={{ __html: fteSliderScript }} />
    </Layout>
  );
};
