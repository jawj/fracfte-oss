import { AwsClient } from 'aws4fetch';
import { type Bindings, isDevEmail } from './config';

/**
 * Send a plain-text email via the AWS SES v2 SendEmail HTTP API, signed with
 * SigV4 (aws4fetch — no heavy AWS SDK). In dev mode the message is logged to
 * the console instead of being sent.
 */
const sendEmail = async (
  env: Bindings,
  to: string,
  subject: string,
  text: string,
): Promise<void> => {
  if (isDevEmail(env)) {
    console.log(`[dev email] to=${to}\nsubject=${subject}\n${text}`);
    return;
  }

  const aws = new AwsClient({
    accessKeyId: env.AWS_ACCESS_KEY_ID,
    secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
    region: env.AWS_REGION,
    service: 'ses',
  });

  const res = await aws.fetch(
    `https://email.${env.AWS_REGION}.amazonaws.com/v2/email/outbound-emails`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        FromEmailAddress: env.SES_SENDER,
        Destination: { ToAddresses: [to] },
        Content: {
          Simple: {
            Subject: { Data: subject },
            Body: { Text: { Data: text } },
          },
        },
      }),
    },
  );

  if (!res.ok) {
    throw new Error(`SES send failed: ${res.status} ${await res.text()}`);
  }
};

/** Email a magic sign-in link to a roster member. */
export const sendMagicLink = (env: Bindings, to: string, link: string): Promise<void> =>
  sendEmail(
    env,
    to,
    'Sign-in link for the voluntary hours/FTE reduction survey',
    `Click to sign in:\n\n${link}\n\n` +
      `This link expires in 15 minutes. If you didn't request it, please ignore this email.`,
  );

/**
 * Send an organiser's reply about a respondent's offer. The recipient address is
 * resolved server-side from the offer's one-way code, so the organiser never
 * sees who they're writing to; the recipient can reply normally by email.
 */
export const sendOrganiserMessage = (
  env: Bindings,
  to: string,
  round: number,
  message: string,
): Promise<void> =>
  sendEmail(
    env,
    to,
    `A message about your round ${round} FTE reduction offer`,
    `An organiser has sent you this message about your round ${round} offer (without knowing who you are):\n\n` +
      `${message}\n`,
  );

/**
 * Let an organiser know that a valid-looking name address that *isn't* on the
 * roster tried to sign in, so they can follow up if they recognise it.
 */
export const sendUnknownLoginNotice = (
  env: Bindings,
  to: string,
  attemptedEmail: string,
): Promise<void> =>
  sendEmail(
    env,
    to,
    'Someone not on the list tried to sign in to the FTE offers site',
    `This address tried to sign in but isn't on the department list:\n\n` +
      `  ${attemptedEmail}\n\n` +
      `They've been shown the usual "if your email is on the list…" message. ` +
      `If it's obvious who this is, you may want to follow up with them.`,
  );
