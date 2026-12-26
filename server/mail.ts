import { randomBytes } from 'node:crypto';
import { users, type UserDoc } from './db.js';
import { countToday, emailContent, enquiryMessage, todayMessage } from './messages.js';
import { notify } from './push.js';

/** Where emails link to, or null until an email service and address are set. */
export function mailSite(): string | null {
  const ready = (process.env.BREVO_API_KEY || process.env.RESEND_API_KEY) && process.env.EMAIL_FROM;
  return (ready && process.env.APP_URL?.replace(/\/+$/, '')) || null;
}

interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
  headers?: Record<string, string>;
}

function brevoRequest({ to, subject, text, html, headers }: Mail): [string, RequestInit] {
  const from = process.env.EMAIL_FROM!;
  const [, name, address] = /^(.*?)\s*<(.+)>$/.exec(from) ?? [null, 'LeadScore', from];
  return ['https://api.brevo.com/v3/smtp/email', {
    headers: { 'api-key': process.env.BREVO_API_KEY!, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ sender: { name: name || 'LeadScore', email: address }, to: [{ email: to }], subject, textContent: text, htmlContent: html, headers }),
  }];
}

function resendRequest({ to, subject, text, html, headers }: Mail): [string, RequestInit] {
  return ['https://api.resend.com/emails', {
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to, subject, text, html, headers }),
  }];
}

/** Uses Brevo when its key is set. Returns whether the email was accepted. */
export async function sendMail(mail: Mail): Promise<boolean> {
  // Test accounts. Mail to addresses that cannot exist harms the sender's reputation.
  if (mail.to.endsWith('@example.com')) return true;
  const [url, init] = process.env.BREVO_API_KEY ? brevoRequest(mail) : resendRequest(mail);
  const response = await fetch(url, { ...init, method: 'POST', signal: AbortSignal.timeout(15_000) }).catch(
    (err: unknown) => new Response(String(err), { status: 502 })
  );
  if (!response.ok) console.error('Email failed', response.status, await response.text());
  return response.ok;
}

// --- The morning email -------------------------------------------------------

async function codeFor(user: UserDoc): Promise<string> {
  let { mailCode } = user;
  if (!mailCode) {
    // Two emails at once must agree on one code, or the first one's link would not work.
    const collection = await users();
    await collection.updateOne({ _id: user._id, mailCode: { $exists: false } }, { $set: { mailCode: randomBytes(18).toString('base64url') } });
    mailCode = (await collection.findOne({ _id: user._id }))?.mailCode;
  }
  return mailCode ?? '';
}

async function stopLinks(user: UserDoc, site: string) {
  const mailCode = await codeFor(user);
  return {
    stopUrl: `${site}/stop-emails?code=${mailCode}`,
    headers: {
      'List-Unsubscribe': `<${site}/api/mail/stop?code=${mailCode}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
}

/** Holds counts only. Customers' names stay out of email. */
async function morningMail(user: UserDoc, site: string): Promise<Mail | null> {
  const count = await countToday(user);
  if (count.total === 0) return null;
  const { title, body } = todayMessage(count);
  const { stopUrl, headers } = await stopLinks(user, site);
  return {
    to: user.email, subject: title, headers,
    ...emailContent({
      title, lines: [`Good morning, ${user.businessName}.`, body],
      button: { label: 'Open today’s list', url: `${site}/` },
      footer: 'Sent on mornings when you have someone to contact.', stopUrl,
    }),
  };
}

const HOUR_MS = 3600000;

/** Tells the business about an enquiry: on their phone, or by email when no phone could be reached. */
export async function announceEnquiry(user: UserDoc): Promise<void> {
  if (user.pausedAt) return;
  if ((await notify(user._id)) > 0) return;
  const site = mailSite();
  if (!site || !user.emailConfirmed || user.morningMail === false) return;
  // At most one an hour, so a busy form does not fill their inbox.
  const { modifiedCount } = await (await users()).updateOne(
    { _id: user._id, enquiryMailedAt: { $not: { $gt: new Date(Date.now() - HOUR_MS) } } },
    { $set: { enquiryMailedAt: new Date() } }
  );
  if (modifiedCount === 0) return;
  const { title, body } = enquiryMessage();
  const { stopUrl, headers } = await stopLinks(user, site);
  await sendMail({
    to: user.email, subject: title, headers,
    ...emailContent({
      title, lines: [body],
      button: { label: 'See who it is', url: `${site}/` },
      footer: 'Sent because no phone of yours has LeadScore notifications on. At most one an hour.', stopUrl,
    }),
  });
}

/** Mail nobody opens gets a sender marked as spam, for every customer. */
const QUIET_DAYS = 14;

/** Like the notification: nothing before 8, and once a day each, so anyone may call it. */
export async function mailEveryone(now = new Date()): Promise<number> {
  const site = mailSite();
  if (!site || now.getHours() < 8) return 0;
  const today = now.toLocaleDateString('en-CA');
  const collection = await users();
  const quietSince = new Date(now.getTime() - QUIET_DAYS * 24 * HOUR_MS);
  const waiting = await collection
    .find({
      emailConfirmed: true, morningMail: { $ne: false }, mailedOn: { $ne: today }, pausedAt: { $exists: false },
      $or: [{ seenOn: { $gte: quietSince.toLocaleDateString('en-CA') } }, { seenOn: { $exists: false }, createdAt: { $gte: quietSince } }],
    })
    .toArray();
  let sent = 0;
  for (let i = 0; i < waiting.length; i += 20) {
    // One account's trouble must not cost everyone after it their email.
    await Promise.allSettled(
      waiting.slice(i, i + 20).map(async (user) => {
        const { modifiedCount } = await collection.updateOne(
          { _id: user._id, mailedOn: { $ne: today } }, { $set: { mailedOn: today } }
        );
        const mail = modifiedCount === 1 ? await morningMail(user, site) : null;
        if (mail && (await sendMail(mail))) sent++;
      })
    );
  }
  return sent;
}

/** A mistyped address must not get a stranger this business's emails. */
export async function askToConfirm(user: UserDoc): Promise<boolean> {
  const site = mailSite();
  if (!site) return false;
  return sendMail({
    to: user.email, subject: 'Confirm your email for LeadScore',
    ...emailContent({
      title: 'Is this your email address?',
      lines: ['Confirm it to get your morning list and new-enquiry alerts here.'],
      button: { label: 'Yes, this is mine', url: `${site}/confirm-email?code=${await codeFor(user)}` },
      footer: 'If you did not sign up for LeadScore, ignore this email. You will not get another.',
    }),
  });
}

export async function confirmEmail(code: string): Promise<boolean> {
  if (!code) return false;
  return (await (await users()).updateOne({ mailCode: code }, { $set: { emailConfirmed: true } })).matchedCount === 1;
}

/** Null when there is nobody real to contact, so there is nothing to show. */
export async function mailNow(user: UserDoc): Promise<boolean | null> {
  const site = mailSite();
  const mail = site && (await morningMail(user, site));
  return mail ? sendMail(mail) : null;
}

export async function stopMail(code: string): Promise<void> {
  if (code) await (await users()).updateOne({ mailCode: code }, { $set: { morningMail: false } });
}
