import './timezone.js';
import { gunzipSync } from 'node:zlib';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { guessColumnMapping, parseCSV, type ColumnMapping } from '../src/lib/csvParser.js';
import { PLANS, type Account, type Outcome } from '../src/types/index.js';
import * as admin from './admin.js';
import * as auth from './auth.js';
import { activateFromPayment, createOrder, handleWebhook } from './billing.js';
import { getCosts, setCost } from './costs.js';
import { users, type UserDoc } from './db.js';
import { describeForm, setForm, submitForm } from './enquiry.js';
import { googlePerson, googleReady, googleUrl } from './google.js';
import { findInviter, getInvite } from './invite.js';
import { email, givenPassword, newPassword, objectId, text, UserError } from './input.js';
import * as people from './leads.js';
import * as mail from './mail.js';
import * as meta from './meta.js';
import { usedThisMonth } from './plan.js';
import * as push from './push.js';
import { connectSheet, downloadSheet, syncSheet } from './sheets.js';

const COOKIE = 'leadscore_session';
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

type App = { Variables: { user: UserDoc } };
type Body = Record<string, unknown>;

export const app = new Hono<App>().basePath('/api');

function toAccount(user: UserDoc): Account {
  return {
    email: user.email,
    businessName: user.businessName,
    isAdmin: user.isAdmin,
    hasPassword: user.passwordHash !== null,
    emailConfirmed: user.emailConfirmed === true,
    morningMail: mail.mailSite() ? user.morningMail !== false : null,
    plan: user.plan,
    planStatus: user.planStatus,
    trialEndsAt: user.trialEndsAt?.toISOString() ?? null,
    periodEndsAt: user.periodEndsAt?.toISOString() ?? null,
    usedThisMonth: usedThisMonth(user),
    dailyGoal: user.dailyGoal,
    language: user.language,
    customMessage: user.customMessage,
    sheet: user.sheet && {
      url: user.sheet.url,
      syncedAt: user.sheet.syncedAt?.toISOString() ?? null,
      error: user.sheet.error,
    },
    formCode: user.formCode ?? null,
    adsReady: meta.metaReady(),
  };
}

async function readBody(c: Context): Promise<Body> {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') throw new UserError('That request could not be read.');
  return body as Body;
}

async function startSession(c: Context, userId: UserDoc['_id']) {
  await openSession(c, userId);
  const user = await (await users()).findOne({ _id: userId });
  if (!user) throw new UserError('That account no longer exists.', 401);
  return c.json(toAccount(user));
}

async function openSession(c: Context, userId: UserDoc['_id']) {
  keepCookie(c, await auth.createSession(userId));
}

function keepCookie(c: Context, token: string) {
  setCookie(c, COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: auth.SESSION_DAYS * 86400,
  });
}

/** The page Google or Facebook sends people back to. Each compares it with the list in its own dashboard. */
function returnTo(c: Context, path: string): string {
  const host = c.req.header('x-forwarded-host') ?? c.req.header('host');
  return `${process.env.NODE_ENV === 'production' ? 'https' : 'http'}://${host}${path}`;
}

const clientIp = (c: Context) => c.req.header('x-real-ip') ?? 'local';

app.onError((err, c) => {
  if (err instanceof UserError) return c.json({ error: err.message }, err.status);
  console.error(c.req.method, c.req.path, err);
  return c.json({ error: 'Something went wrong on our side. Please try again.' }, 500);
});
app.notFound((c) => c.json({ error: 'Not found' }, 404));

app.post('/billing/webhook', async (c) => {
  const { status } = await handleWebhook(await c.req.text(), c.req.header('x-razorpay-signature') ?? '');
  return c.json({}, status);
});

app.get('/meta/webhook', (c) => {
  const challenge = meta.answerChallenge(c.req.query());
  return challenge === null ? c.text('', 403) : c.text(challenge);
});
app.post('/meta/webhook', async (c) => {
  const signature = c.req.header('x-hub-signature-256') ?? '';
  return c.json({}, await meta.handleMetaWebhook(await c.req.text(), signature));
});

app.post('/meta/deauthorize', async (c) => {
  const signed = new URLSearchParams(await c.req.text()).get('signed_request') ?? '';
  return c.json({}, await meta.handleRemovedAccess(signed));
});

// Other websites must not be able to act with a signed-in person's cookie.
app.use(async (c, next) => {
  const origin = c.req.header('origin');
  const host = c.req.header('x-forwarded-host') ?? c.req.header('host');
  if (c.req.method !== 'GET' && origin && !(URL.canParse(origin) && new URL(origin).host === host)) {
    throw new UserError('That request came from another site.', 403);
  }
  c.header('Cache-Control', 'no-store');
  await next();
});

// --- Without signing in ---

app.post('/auth/signup', async (c) => {
  const body = await readBody(c);
  const businessName = text(body.businessName, 80);
  if (!businessName) throw new UserError('Enter your business name.');
  const address = email(body.email);
  const password = newPassword(body.password, address);
  await auth.limitAttempts(`signup:${clientIp(c)}`, 20, 60);
  const inviter = await findInviter(text(body.invite, 20));
  const id = await auth.signUp(address, password, businessName, inviter?._id);
  const user = await (await users()).findOne({ _id: id });
  // The account works without it, so trouble with email must not stop anyone joining.
  if (user) await mail.askToConfirm(user).catch((err) => console.error('Confirmation not sent', err));
  return startSession(c, id);
});

app.post('/auth/login', async (c) => {
  const body = await readBody(c);
  const address = email(body.email);
  await auth.limitAttempts(`login:${address}`, 10, 15);
  await auth.limitAttempts(`login-ip:${clientIp(c)}`, 50, 15);
  return startSession(c, await auth.signIn(address, givenPassword(body.password)));
});

const GOOGLE_STATE = 'leadscore_google_state';
const GOOGLE_RETURN = '/api/auth/google/callback';

app.get('/auth/options', (c) => c.json({ google: googleReady(), meta: meta.metaReady() }));

app.get('/auth/google', (c) => {
  const state = meta.newState();
  const url = googleUrl(returnTo(c, GOOGLE_RETURN), state);
  // The invite code waits here while they are at Google.
  setCookie(c, GOOGLE_STATE, `${state}.${text(c.req.query('invite'), 20)}`, {
    path: '/api/auth/google', httpOnly: true, sameSite: 'Lax', secure: process.env.NODE_ENV === 'production', maxAge: 600,
  });
  return c.redirect(url);
});

app.get('/auth/google/callback', async (c) => {
  const [expected, invite = ''] = (getCookie(c, GOOGLE_STATE) ?? '').split('.');
  deleteCookie(c, GOOGLE_STATE, { path: '/api/auth/google' });
  const code = c.req.query('code');
  if (!expected || c.req.query('state') !== expected || !code) return c.redirect('/login?google=failed');
  try {
    const person = await googlePerson(code, returnTo(c, GOOGLE_RETURN));
    if (!person) return c.redirect('/login?google=failed');
    await openSession(c, await auth.signInWithGoogle(person, (await findInviter(invite))?._id));
    return c.redirect('/');
  } catch (err) {
    if (err instanceof UserError && err.status === 403) return c.redirect('/login?google=paused');
    console.error('Google sign-in failed:', String(err));
    return c.redirect('/login?google=failed');
  }
});

app.post('/mail/stop', async (c) => {
  await mail.stopMail(text(c.req.query('code'), 40));
  return c.json({});
});

app.post('/mail/confirm', async (c) => {
  if (!(await mail.confirmEmail(text(c.req.query('code'), 40)))) {
    throw new UserError('This link is incomplete. Open it from the email again.', 404);
  }
  return c.json({});
});

app.post('/auth/logout', async (c) => {
  await auth.endSession(getCookie(c, COOKIE));
  deleteCookie(c, COOKIE, { path: '/' });
  return c.json({});
});

app.post('/auth/forgot', async (c) => {
  const address = email((await readBody(c)).email);
  await auth.limitAttempts(`forgot:${address}`, 5, 60);
  await auth.limitAttempts(`forgot-ip:${clientIp(c)}`, 20, 60);
  await auth.requestReset(address);
  return c.json({});
});

app.post('/auth/reset', async (c) => {
  const body = await readBody(c);
  return startSession(c, await auth.resetPassword(text(body.token, 100), newPassword(body.password)));
});

app.get('/form/:code', async (c) => c.json(await describeForm(c.req.param('code'))));

app.post('/form/:code', async (c) => {
  const body = await readBody(c);
  // A box people cannot see: filled in means a program did it.
  if (text(body.website, 10)) return c.json({});
  await submitForm(c.req.param('code'), clientIp(c), {
    name: text(body.name, 120), phone: text(body.phone, 30), note: text(body.note, 500), source: text(body.source, 20),
  });
  return c.json({});
});

app.get('/invite/:code', async (c) => {
  const inviter = await findInviter(c.req.param('code'));
  return c.json(inviter && { businessName: inviter.businessName });
});

app.get('/cron/remind', async (c) => {
  const results = await Promise.allSettled([push.remindEveryone(), mail.mailEveryone(), meta.checkPages()]);
  for (const result of results) if (result.status === 'rejected') console.error('Morning job failed', result.reason);
  return c.json({});
});

// Null rather than an error: visitors ask this on every page load.
app.get('/me', async (c) => {
  const token = getCookie(c, COOKIE);
  const user = await auth.userForSession(token);
  if (!user) return c.json(null);
  if (await auth.extendSession(token!)) keepCookie(c, token!);
  const seenOn = new Date().toLocaleDateString('en-CA');
  if (user.seenOn !== seenOn) await (await users()).updateOne({ _id: user._id }, { $set: { seenOn } });
  return c.json(toAccount(user));
});

// --- Signed in ---

app.use(async (c, next) => {
  const user = await auth.userForSession(getCookie(c, COOKIE));
  if (!user) throw new UserError('Please sign in again.', 401);
  c.set('user', user);
  await next();
});

app.patch('/me', async (c) => {
  const body = await readBody(c);
  const changes: Partial<UserDoc> = {};
  if ('businessName' in body) {
    changes.businessName = text(body.businessName, 80);
    if (!changes.businessName) throw new UserError('Enter your business name.');
  }
  if ('dailyGoal' in body) {
    const goal = Number(body.dailyGoal);
    if (!Number.isInteger(goal) || goal < 5 || goal > 100) throw new UserError('Choose between 5 and 100 people a day.');
    changes.dailyGoal = goal;
  }
  if (body.language === 'en' || body.language === 'hi' || body.language === 'ml') changes.language = body.language;
  if (typeof body.morningMail === 'boolean') changes.morningMail = body.morningMail;
  if ('customMessage' in body) changes.customMessage = text(body.customMessage, 500) || null;
  if (Object.keys(changes).length > 0) {
    await (await users()).updateOne({ _id: c.var.user._id }, { $set: changes });
  }
  return c.json(toAccount({ ...c.var.user, ...changes }));
});

app.post('/me/password', async (c) => {
  const body = await readBody(c);
  await auth.limitAttempts(`password:${c.var.user._id.toHexString()}`, 10, 15);
  await auth.changePassword(c.var.user, givenPassword(body.current), newPassword(body.next, c.var.user.email));
  return startSession(c, c.var.user._id);
});

app.post('/me/delete', async (c) => {
  const body = await readBody(c);
  await auth.limitAttempts(`password:${c.var.user._id.toHexString()}`, 10, 15);
  await auth.deleteAccount(c.var.user, givenPassword(body.password));
  await meta.disconnectPages(c.var.user._id);
  deleteCookie(c, COOKIE, { path: '/' });
  return c.json({});
});

app.get('/today', async (c) => {
  const extra = Math.min(5000, Math.max(0, Math.trunc(Number(c.req.query('extra'))) || 0));
  const [today, ads] = await Promise.all([people.getToday(c.var.user, extra), meta.getMeta(c.var.user)]);
  return c.json({ ...today, adsProblem: ads.pages.find((page) => page.error)?.error ?? null });
});

app.put('/form', async (c) => c.json({ formCode: await setForm(c.var.user, (await readBody(c)).on === true) }));

app.post('/invite', async (c) => c.json(await getInvite(c.var.user)));

app.get('/push/key', async (c) => c.json({ key: await push.publicKey() }));
app.get('/push/message', async (c) => c.json(await push.currentMessage(c.var.user)));
app.post('/push', async (c) => {
  await push.addDevice(c.var.user, text((await readBody(c)).endpoint, 1000));
  return c.json({});
});
app.delete('/push', async (c) => {
  await push.removeDevice(c.var.user, text((await readBody(c)).endpoint, 1000));
  return c.json({});
});
app.post('/push/test', async (c) => {
  await auth.limitAttempts(`push-test:${c.var.user._id.toHexString()}`, 10, 15);
  if ((await push.notify(c.var.user._id)) === 0) {
    throw new UserError('It could not be sent. Turn notifications off and on again.', 502);
  }
  return c.json({});
});

app.post('/mail/test', async (c) => {
  await auth.limitAttempts(`mail-test:${c.var.user._id.toHexString()}`, 3, 60);
  if (!mail.mailSite()) throw new UserError('Emails are not set up yet.', 500);
  if (!c.var.user.emailConfirmed) {
    if (!(await mail.askToConfirm(c.var.user))) throw new UserError('The email could not be sent. Please try again.', 502);
    return c.json({});
  }
  const sent = await mail.mailNow(c.var.user);
  if (sent === null) throw new UserError('There is nobody to contact today, so there is nothing to email. Add people first.');
  if (!sent) throw new UserError('The email could not be sent. Please try again.', 502);
  return c.json({});
});

app.get('/results', async (c) => c.json(await people.getResults(c.var.user)));

app.get('/costs', async (c) => c.json(await getCosts(c.var.user, text(c.req.query('month'), 7))));
app.put('/costs', async (c) => {
  const body = await readBody(c);
  // Number('') and Number(null) are 0, which would remove the entry.
  const amount = typeof body.amount === 'number' ? body.amount : NaN;
  return c.json(await setCost(c.var.user, text(body.month, 7), text(body.source, 60), amount));
});

app.get('/people', async (c) => {
  const filter = c.req.query('filter') ?? 'all';
  if (!people.isLeadFilter(filter)) throw new UserError('That filter does not exist.');
  const page = Math.min(2000, Math.max(0, Math.trunc(Number(c.req.query('page'))) || 0));
  return c.json(await people.listLeads(c.var.user, filter, text(c.req.query('q'), 60), page));
});

function personFields(body: Body) {
  return {
    name: text(body.name, 120),
    phone: text(body.phone, 30),
    city: text(body.city, 80),
    note: text(body.note, 1000),
  };
}

function daysAhead(value: unknown): number {
  const days = Number(value);
  if (!Number.isInteger(days) || days < 1 || days > 365) throw new UserError('Choose when to follow up.');
  return days;
}

app.post('/people', async (c) => {
  const body = await readBody(c);
  const days = body.days ? daysAhead(body.days) : 0;
  return c.json(await people.addLead(c.var.user, { ...personFields(body), source: text(body.source, 60) }, { days }));
});

app.get('/people/export', (c) => {
  const chunks = people.exportCsv(c.var.user);
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async pull(controller) {
      const { value, done } = await chunks.next();
      if (done) controller.close();
      else controller.enqueue(encoder.encode(value));
    },
  });
  return c.body(stream, 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': 'attachment; filename="leadscore-people.csv"',
  });
});

app.post('/people/sample', async (c) => {
  await people.addDemoLeads(c.var.user);
  return c.json({});
});

app.delete('/people/sample', async (c) => {
  await people.removeDemoLeads(c.var.user);
  return c.json({});
});

app.patch('/people/:id', async (c) =>
  c.json(await people.editLead(c.var.user, objectId(c.req.param('id')), personFields(await readBody(c))))
);

app.delete('/people/:id', async (c) => {
  await people.deleteLead(c.var.user, objectId(c.req.param('id')));
  return c.json({});
});

app.post('/people/:id/contact', async (c) => {
  const via = (await readBody(c)).via === 'call' ? 'call' : 'whatsapp';
  return c.json(await people.recordContact(c.var.user, objectId(c.req.param('id')), via));
});

app.post('/people/:id/outcome', async (c) =>
  c.json(await people.recordOutcome(c.var.user, objectId(c.req.param('id')), readOutcome(await readBody(c))))
);

app.post('/people/:id/undo', async (c) =>
  c.json(await people.undoLast(c.var.user, objectId(c.req.param('id'))))
);

function readOutcome(body: Body): Outcome {
  switch (body.type) {
    case 'bought': {
      if (body.amount === null || body.amount === undefined) return { type: 'bought', amount: null };
      const amount = Number(body.amount);
      if (!Number.isFinite(amount) || amount < 0 || amount > 1e9) throw new UserError('Enter the amount in rupees.');
      return { type: 'bought', amount: Math.round(amount * 100) / 100 };
    }
    case 'later': {
      return { type: 'later', days: daysAhead(body.days), note: text(body.note, 300) };
    }
    case 'not_interested':
    case 'junk':
    case 'no_answer':
    case 'reopen':
      return { type: body.type };
    default:
      throw new UserError('Choose what happened.');
  }
}

function readMapping(value: unknown): ColumnMapping {
  const given = (value && typeof value === 'object' ? value : {}) as Body;
  const column = (key: string) => (typeof given[key] === 'string' ? (given[key] as string).slice(0, 200) : '');
  const mapping = {
    name: column('name'),
    phone: column('phone'),
    city: column('city'),
    source: column('source'),
    created_at: column('created_at'),
    status: column('status'),
    note: column('note'),
    order_value: column('order_value'),
    num_orders: '',
  };
  if (!mapping.phone) throw new UserError('Choose which column holds the phone number.');
  return mapping;
}

/** Lists arrive gzipped, which keeps a big one within the host's request limit. */
app.post('/import', async (c) => {
  const packed = Buffer.from(await c.req.arrayBuffer());
  let body: Body;
  try {
    const json = c.req.header('x-packed') ? gunzipSync(packed, { maxOutputLength: MAX_UPLOAD_BYTES * 2 }) : packed;
    body = JSON.parse(json.toString('utf8'));
  } catch {
    throw new UserError('That list could not be read. It may be larger than 10 MB.', 413);
  }
  if (typeof body?.csv !== 'string') throw new UserError('No list was received.');
  return c.json(await people.importLeads(c.var.user, body.csv, readMapping(body.mapping)));
});

app.post('/sheet/preview', async (c) => {
  const { headers, rows } = parseCSV(await downloadSheet(text((await readBody(c)).url, 500)));
  return c.json({ headers, rows: rows.slice(0, 200), total: rows.length, mapping: guessColumnMapping(headers, rows) });
});

app.put('/sheet', async (c) => {
  const body = await readBody(c);
  return c.json(await connectSheet(c.var.user, text(body.url, 500), readMapping(body.mapping)));
});

app.post('/sheet/sync', async (c) => c.json(await syncSheet(c.var.user)));

app.delete('/sheet', async (c) => {
  await (await users()).updateOne({ _id: c.var.user._id }, { $set: { sheet: null } });
  return c.json({});
});

const META_STATE = 'leadscore_meta_state';

const META_RETURN = '/api/meta/callback';

app.get('/meta', async (c) => {
  await meta.recheckForms(c.var.user._id);
  return c.json(await meta.getMeta(c.var.user));
});
app.delete('/meta', async (c) => {
  await meta.disconnectPages(c.var.user._id);
  return c.json(await meta.getMeta(c.var.user));
});
app.get('/meta/connect', (c) => {
  const state = meta.newState();
  const url = meta.loginUrl(returnTo(c, META_RETURN), state);
  setCookie(c, META_STATE, state, {
    path: '/api/meta', httpOnly: true, sameSite: 'Lax', secure: process.env.NODE_ENV === 'production', maxAge: 600,
  });
  return c.redirect(url);
});
app.get('/meta/callback', async (c) => {
  const expected = getCookie(c, META_STATE);
  deleteCookie(c, META_STATE, { path: '/api/meta' });
  const finish = (result: string) => c.redirect(`/settings?meta=${result}#ads`);
  // Without this check, someone could be tricked into connecting another person's Page.
  if (!expected || c.req.query('state') !== expected) return finish('failed');
  const code = c.req.query('code');
  if (!code) return finish('cancelled');
  try {
    return finish(await meta.connectPages(c.var.user, code, returnTo(c, META_RETURN)));
  } catch (err) {
    console.error('Meta not connected:', String(err));
    return finish('failed');
  }
});

app.post('/billing/order', async (c) => {
  const body = await readBody(c);
  return c.json(await createOrder(c.var.user, text(body.plan, 20), body.period === 'year' ? 'year' : 'month'));
});

app.post('/billing/verify', async (c) => {
  await activateFromPayment(text((await readBody(c)).paymentId, 60), c.var.user);
  const user = await (await users()).findOne({ _id: c.var.user._id });
  return c.json(toAccount(user!));
});

// --- Admin ---

app.use('/admin/*', async (c, next) => {
  if (!c.var.user.isAdmin) throw new UserError('Not found', 404);
  await next();
});

app.get('/admin/accounts', async (c) => c.json(await admin.listAccounts()));
app.get('/admin/payments', async (c) => c.json(await admin.listPayments()));
app.get('/admin/actions', async (c) => c.json(await admin.listActions()));
app.post('/admin/accounts/:id/plan', async (c) => {
  const body = await readBody(c);
  const plan = PLANS.find((p) => p.id === body.plan)?.id;
  if (!plan) throw new UserError('Choose a plan.');
  await admin.changePlan(c.var.user, objectId(c.req.param('id')), {
    plan, durationDays: Number(body.durationDays), note: text(body.note, 500),
  });
  return c.json({});
});
app.post('/admin/accounts/:id/pause', async (c) => {
  const body = await readBody(c);
  await admin.setPaused(c.var.user, objectId(c.req.param('id')), body.paused === true, text(body.note, 500));
  return c.json({});
});
app.post('/admin/accounts/:id/password', async (c) => {
  await admin.sendPasswordLink(c.var.user, objectId(c.req.param('id')));
  return c.json({});
});
app.post('/admin/accounts/:id/delete', async (c) => {
  const body = await readBody(c);
  await admin.removeAccount(c.var.user, objectId(c.req.param('id')), text(body.email, 254));
  return c.json({});
});
