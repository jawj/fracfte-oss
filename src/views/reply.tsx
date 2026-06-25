import type { FC } from 'hono/jsx';
import { Layout } from './layout';

const CONFIRM =
  'Send this message to the person who made this offer? This cannot be undone, and you will not be told who receives it.';

export const ReplyForm: FC<{
  token: string;
  round: number;
  fteFrac: number | null;
  notes: string | null;
  sent?: boolean;
}> = ({ token, round, fteFrac, notes, sent }) => (
  <Layout title="Reply to an offer">
    <div class="row">
      <h1>Reply to an offer</h1>
      <a href="/results">Back to results</a>
    </div>

    {sent ? <p class="ok">Message sent.</p> : null}

    <p class="muted">
      Your message is emailed to whoever made the offer below. Their identity is never
      shown to you; they can reply to your message by normal email.
    </p>

    <div class="note">
      Round {round} offer
      <br />
      FTE reduction offered:{' '}
      <strong>{fteFrac != null ? fteFrac.toFixed(2) : '—'}</strong>
      {notes ? (
        <>
          <br />
          <br />
          Notes: <em>{notes}</em>
        </>
      ) : null}
    </div>

    <form method="post" action="/reply" onsubmit={`return confirm(${JSON.stringify(CONFIRM)})`}>
      <input type="hidden" name="token" value={token} />
      <div class="field">
        <label for="message">Your message</label>
        <textarea id="message" name="message" rows={6} required></textarea>
      </div>
      <button type="submit">Send</button>
    </form>
  </Layout>
);
