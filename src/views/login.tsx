import type { FC } from 'hono/jsx';
import { Layout } from './layout';
import { PrivacyNote } from './privacy-note';

export const Login: FC<{ domain: string; sent?: boolean; error?: string; email?: string }> = ({
  domain,
  sent,
  error,
  email,
}) => (
  <Layout title="Voluntary FTE offers — sign in">
    <h1>Voluntary FTE reduction offers</h1>
    <p>
      This site collects voluntary offers of fractional FTE reductions and
      willingness to take voluntary redundancy, to help reduce the risk of compulsory
      redundancies in the department.
    </p>

    {sent ? (
      <p class="ok">
        If your email is on the department list, a sign-in link is on its way. Please check your inbox.
      </p>
    ) : (
      <form method="post" action="/auth/request">
        {error ? <p class="error">{error}</p> : null}
        <label for="email">Your organisation email address (using your name, not your login ID)</label>
        <input id="email" name="email" type="email" required autocomplete="email" placeholder={`a.n.other@${domain}`} value={email ?? ''} />
        <button type="submit">Email me a sign-in link</button>
      </form>
    )}

  {<PrivacyNote />}

  </Layout>
);
