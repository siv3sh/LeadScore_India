import { randomBytes } from 'node:crypto';
import { leads, users, type UserDoc } from './db.js';

/** Where emails link to, or null until an email service and address are set. */
export function mailSite(): string | null {
  const ready = (process.env.BREVO_API_KEY || process.env.RESEND_API_KEY) && process.env.EMAIL_FROM;
  return (ready && process.env.APP_URL?.replace(/\/+$/, '')) || null;
}

interface Mail {
  to: string;
  subject: string;
  text: string;
  headers?: Record<string, string>;
}

function brevoRequest({ to, subject, text, headers }: Mail): [string, RequestInit] {
  const from = process.env.EMAIL_FROM!;
  const [, name, address] = /^(.*?)\s*<(.+)>$/.exec(from) ?? [null, 'LeadScore', from];
  return ['https://api.brevo.com/v3/smtp/email', {
    headers: { 'api-key': process.env.BREVO_API_KEY!, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ sender: { name: name || 'LeadScore', email: address }, to: [{ email: to }], subject, textContent: text, headers }),
  }];
}

function resendRequest({ to, subject, text, headers }: Mail): [string, RequestInit] {
  return ['https://api.resend.com/emails', {
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to, subject, text, headers }),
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

/** Sample people do not count: nobody should be emailed about them. */
async function countReal(user: UserDoc): Promise<{ due: number; total: number }> {
  const collection = await leads();
  const tomorrow = new Date();
  tomorrow.setHours(24, 0, 0, 0);
  const mine = { userId: user._id, demo: false };
  const [due, ready] = await Promise.all([
    collection.countDocuments({ ...mine, state: 'waiting', followUpAt: { $lt: tomorrow } }),
    collection.countDocuments({ ...mine, state: 'ready' }, { limit: user.dailyGoal }),
  ]);
  return { due, total: Math.max(due, Math.min(user.dailyGoal, due + ready)) };
}

/** Holds counts only. Customers' names stay out of email. */
async function morningMail(user: UserDoc, site: string): Promise<Mail | null> {
  const { due, total } = await countReal(user);
  if (total === 0) return null;
  const mailCode = user.mailCode ?? randomBytes(18).toString('base64url');
  if (!user.mailCode) await (await users()).updateOne({ _id: user._id }, { $set: { mailCode } });
  const people = `${total} ${total === 1 ? 'person' : 'people'}`;
  return {
    to: user.email,
    subject: `${people} to contact today`,
    text: [
      `Good morning, ${user.businessName}.`,
      `You have ${people} to contact today.${due > 0 ? ` ${due} ${due === 1 ? 'is a follow-up' : 'are follow-ups'} you promised.` : ''}`,
      `Open today's list: ${site}/`,
      `Stop these emails: ${site}/stop-emails?code=${mailCode}`,
    ].join('\n\n'),
    headers: {
      'List-Unsubscribe': `<${site}/api/mail/stop?code=${mailCode}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
}

/** Like the notification: nothing before 8, and once a day each, so anyone may call it. */
export async function mailEveryone(now = new Date()): Promise<number> {
  const site = mailSite();
  if (!site || now.getHours() < 8) return 0;
  const today = now.toLocaleDateString('en-CA');
  const collection = await users();
  const waiting = await collection.find({ morningMail: { $ne: false }, mailedOn: { $ne: today } }).toArray();
  let sent = 0;
  for (let i = 0; i < waiting.length; i += 20) {
    await Promise.all(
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

/** Null when there is nobody real to contact, so there is nothing to show. */
export async function mailNow(user: UserDoc): Promise<boolean | null> {
  const site = mailSite();
  const mail = site && (await morningMail(user, site));
  return mail ? sendMail(mail) : null;
}

export async function stopMail(code: string): Promise<void> {
  if (code) await (await users()).updateOne({ mailCode: code }, { $set: { morningMail: false } });
}
