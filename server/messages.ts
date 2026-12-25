import { leads, type UserDoc } from './db.js';

/** The wording and design every notification and email share. */

export interface Message {
  title: string;
  body: string;
}

export interface TodayCount {
  due: number;
  total: number;
}

/** Sample people do not count: nobody should be reminded about them. */
export async function countToday(user: UserDoc): Promise<TodayCount> {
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

export function todayMessage({ due, total }: TodayCount): Message {
  if (total === 0) return { title: 'Nobody to contact right now', body: 'New enquiries will show up here.' };
  return {
    title: `${total} ${total === 1 ? 'person' : 'people'} to contact today`,
    body: due > 0 ? `${due} ${due === 1 ? 'is a follow-up' : 'are follow-ups'} you promised.` : 'Start with the likeliest one.',
  };
}

/** The name is left out of emails, which pass through other companies. */
export function enquiryMessage(name?: string): Message {
  return {
    title: name ? `New enquiry from ${name}` : 'You have a new enquiry',
    body: 'Reply now, while they are still thinking about it.',
  };
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

interface EmailContent {
  title: string;
  lines: string[];
  button: { label: string; url: string };
  /** Why they got it, and how to stop it. */
  footer: string;
  stopUrl?: string;
}

/** Tables and inline styles, because that is all Outlook and Gmail reliably show. */
export function emailContent({ title, lines, button, footer, stopUrl }: EmailContent): { text: string; html: string } {
  const paragraphs = lines.map((line) => `<p style="margin:0 0 14px">${escapeHtml(line)}</p>`).join('');
  const stop = stopUrl ? ` <a href="${escapeHtml(stopUrl)}" style="color:#475569">Stop these emails</a>` : '';
  return {
    text: [title, ...lines, `${button.label}: ${button.url}`, footer, ...(stopUrl ? [`Stop these emails: ${stopUrl}`] : [])].join('\n\n'),
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f1f4f9">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f4f9"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;font-family:Arial,Helvetica,sans-serif;font-size:17px;line-height:1.5;color:#14213d">
<tr><td style="padding:0 4px 16px;font-size:20px;font-weight:bold">Lead<span style="color:#2563eb">Score</span></td></tr>
<tr><td style="background:#ffffff;border:1px solid #d3dbe7;border-radius:12px;padding:24px">
<h1 style="margin:0 0 14px;font-size:24px;line-height:1.25">${escapeHtml(title)}</h1>${paragraphs}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:8px"><tr><td style="background:#2563eb;border-radius:8px">
<a href="${escapeHtml(button.url)}" style="display:inline-block;padding:13px 22px;color:#ffffff;font-weight:bold;text-decoration:none">${escapeHtml(button.label)}</a>
</td></tr></table></td></tr>
<tr><td style="padding:16px 4px;font-size:14px;color:#475569">${escapeHtml(footer)}${stop}</td></tr>
</table></td></tr></table></body></html>`,
  };
}
