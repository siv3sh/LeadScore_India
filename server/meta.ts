import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { MongoServerError, type ObjectId } from 'mongodb';
import type { MetaView } from '../src/types/index.js';
import { ensureIndexes, metaLeads, metaPages, users, type MetaPageDoc, type UserDoc } from './db.js';
import { UserError } from './input.js';
import { addEnquiry } from './leads.js';
import { announceEnquiry } from './mail.js';

const VERSION = 'v27.0';
const GRAPH = `https://graph.facebook.com/${VERSION}`;
/** What Meta's lead webhook guide asks for, and pages_manage_ads to see the Page's lead forms. */
const SCOPES = 'leads_retrieval,pages_manage_metadata,pages_show_list,pages_read_engagement,pages_manage_ads';
const DAY_MS = 86400000;
/** Longer than a request may run. */
const CLAIM_MS = 2 * 60_000;

function keys(): { id: string; secret: string } | null {
  const id = process.env.META_APP_ID;
  const secret = process.env.META_APP_SECRET;
  return id && secret ? { id, secret } : null;
}

export const metaReady = () => keys() !== null;

function requireKeys() {
  const found = keys();
  if (!found) throw new UserError('Connecting ads is not set up yet.', 500);
  return found;
}

function sameText(a: string, b: string): boolean {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}

// --- Page tokens are encrypted, so a leaked database does not open anyone's Page ---

const tokenKey = (secret: string) => Buffer.from(hkdfSync('sha256', secret, '', 'leadscore page tokens', 32));

function lock(token: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', tokenKey(secret), iv);
  const data = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

function unlock(locked: string, secret: string): string {
  const bytes = Buffer.from(locked, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', tokenKey(secret), bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return decipher.update(bytes.subarray(28), undefined, 'utf8') + decipher.final('utf8');
}

// --- Meta's API ---

class MetaError extends Error {
  constructor(message: string, readonly temporary: boolean, readonly code = 0) {
    super(message);
  }
}

async function graph<T>(path: string, params: Record<string, string>, method: 'GET' | 'POST' | 'DELETE' = 'GET'): Promise<T> {
  const { secret } = requireKeys();
  const query = new URLSearchParams(params);
  if (params.access_token) {
    query.set('appsecret_proof', createHmac('sha256', secret).update(params.access_token).digest('hex'));
  }
  const response = await fetch(`${GRAPH}/${path}?${query}`, { method, signal: AbortSignal.timeout(10_000) }).catch(() => null);
  const data = await response?.json().catch(() => null);
  if (!response?.ok || !data) {
    // Only Meta's own words are logged: the address holds a token.
    const problem = data?.error;
    throw new MetaError(
      `Meta ${path.split('/').at(-1)}: ${response?.status ?? 'no answer'} ${problem?.message ?? ''}`,
      !response || response.status >= 500 || response.status === 429 || problem?.is_transient === true,
      problem?.code
    );
  }
  return data as T;
}

// --- Connecting ---

export const newState = () => randomBytes(24).toString('base64url');

export function loginUrl(redirectUri: string, state: string): string {
  const { id } = requireKeys();
  const config = process.env.META_CONFIG_ID;
  return `https://www.facebook.com/${VERSION}/dialog/oauth?${new URLSearchParams({
    client_id: id, redirect_uri: redirectUri, state, response_type: 'code',
    // Facebook Login for Business keeps the permissions in a saved configuration.
    ...(config ? { config_id: config } : { scope: SCOPES }),
  })}`;
}

interface FacebookPage {
  id: string;
  name: string;
  access_token?: string;
}

/** The Pages the person ticked, any permission Facebook held back, and who they are to this app. */
async function sharedPages(userToken: string): Promise<{ pages: FacebookPage[]; missing: string[]; facebookUserId: string }> {
  const { id, secret } = requireKeys();
  const [{ data: listed }, { data: granted }] = await Promise.all([
    graph<{ data: FacebookPage[] }>('me/accounts', { fields: 'id,name,access_token', limit: '100', access_token: userToken }),
    graph<{ data: { user_id?: string; scopes?: string[]; granular_scopes?: { target_ids?: string[] }[] } }>('debug_token', {
      input_token: userToken, access_token: `${id}|${secret}`,
    }),
  ]);
  const missing = SCOPES.split(',').filter((scope) => !granted.scopes?.includes(scope));
  const facebookUserId = String(granted.user_id ?? '');
  if (listed.length > 0) return { pages: listed, missing, facebookUserId };
  // Facebook leaves some Pages owned by a business account out of that list, but still names what was ticked.
  const ticked = [...new Set((granted.granular_scopes ?? []).flatMap((scope) => scope.target_ids ?? []))];
  const found = await Promise.allSettled(
    // The ids can also name a business, which simply fails here.
    ticked.slice(0, 100).map((target) => graph<FacebookPage>(target, { fields: 'id,name,access_token', access_token: userToken }))
  );
  return { pages: found.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : [])), missing, facebookUserId };
}

/** How many lead forms can be used in ads now, or null if Facebook would not say. Never stops a Page from connecting. */
async function countForms(pageId: string, readToken: () => string): Promise<number | null> {
  try {
    const { data, paging } = await graph<{ data: { status?: string }[]; paging?: { next?: string } }>(
      `${pageId}/leadgen_forms`, { fields: 'id,status', limit: '100', access_token: readToken() }
    );
    const active = data.filter(({ status }) => status === 'ACTIVE').length;
    // None on this page of results, but there are more to look through.
    return active === 0 && paging?.next ? null : active;
  } catch (err) {
    console.error('Lead forms not read:', String(err));
    return null;
  }
}

export type ConnectResult = 'connected' | 'none' | 'permissions' | 'refused';

/** Connects every Page the person ticked in Facebook's own window. */
export async function connectPages(user: UserDoc, code: string, redirectUri: string): Promise<ConnectResult> {
  const { id, secret } = requireKeys();
  await ensureIndexes();
  const app = { client_id: id, client_secret: secret };
  const short = await graph<{ access_token: string }>('oauth/access_token', { ...app, redirect_uri: redirectUri, code });
  // Page tokens made from a long-lived token do not run out after an hour.
  const long = await graph<{ access_token: string }>('oauth/access_token', {
    ...app, grant_type: 'fb_exchange_token', fb_exchange_token: short.access_token,
  });
  const { pages, missing, facebookUserId } = await sharedPages(long.access_token);
  const usable = pages.filter((page) => /^\d+$/.test(page.id) && page.access_token);
  const results = await Promise.allSettled(
    usable.map(async (page) => {
      const token = page.access_token!;
      await graph(`${page.id}/subscribed_apps`, { subscribed_fields: 'leadgen', access_token: token }, 'POST');
      const forms = await countForms(page.id, () => token);
      // Facebook has just confirmed they run this Page, so it moves here from any earlier account.
      const collection = await metaPages();
      const before = await collection.findOne({ _id: page.id, userId: user._id });
      await collection.updateOne(
        { _id: page.id },
        {
          $set: {
            userId: user._id, name: page.name.slice(0, 120), token: lock(token, secret), forms,
            facebookUserId, connectedAt: new Date(), error: null, lastLeadAt: before?.lastLeadAt ?? null,
          },
        },
        { upsert: true }
      );
    })
  );
  for (const result of results) if (result.status === 'rejected') console.error('Page not connected:', String(result.reason));
  if (results.some((result) => result.status === 'fulfilled')) return 'connected';
  console.error(`No Page connected. Shared: ${pages.length}, usable: ${usable.length}, permissions missing: ${missing.join(', ') || 'none'}`);
  if (missing.length > 0) return 'permissions';
  return usable.length > 0 ? 'refused' : 'none';
}

export async function getMeta(user: UserDoc): Promise<MetaView> {
  const pages = await (await metaPages()).find({ userId: user._id }).sort({ name: 1 }).toArray();
  return {
    available: metaReady(),
    pages: pages.map(({ _id, name, error, forms, lastLeadAt }) => ({
      id: _id, name, error, forms: forms ?? null, lastLeadAt: lastLeadAt?.toISOString() ?? null,
    })),
  };
}

/** Looks again when no lead form was found, so the warning goes once the owner has made one. */
export async function recheckForms(userId: ObjectId): Promise<void> {
  const secret = keys()?.secret;
  if (!secret) return;
  const collection = await metaPages();
  const pages = await collection.find({ userId, error: null, forms: { $not: { $gt: 0 } } }).toArray();
  await Promise.all(pages.map(async ({ _id, token }) => {
    const forms = await countForms(_id, () => unlock(token, secret));
    if (forms !== null) await collection.updateOne({ _id, token }, { $set: { forms } });
  }));
}

export async function disconnectPages(userId: ObjectId): Promise<void> {
  const collection = await metaPages();
  const secret = keys()?.secret;
  for (const page of await collection.find({ userId }).toArray()) {
    // Even if Facebook cannot be told, forgetting the Page means its leads are ignored.
    if (secret) {
      await (async () => graph(`${page._id}/subscribed_apps`, { access_token: unlock(page.token, secret) }, 'DELETE'))().catch(
        (err) => console.error('Page not unsubscribed:', String(err))
      );
    }
    await collection.deleteOne({ _id: page._id, userId });
  }
}

const CHECKS_AT_ONCE = 10;

/**
 * Facebook does not always say when access ends, such as after a password change.
 * Without this the owner would think no one is enquiring.
 */
export async function checkPages(): Promise<void> {
  const app = keys();
  if (!app) return;
  const collection = await metaPages();
  // The daily job can be opened by anyone, so a Page is asked about once a day at most.
  const due = await collection
    .find({ error: null, $or: [{ checkedAt: { $exists: false } }, { checkedAt: { $lt: new Date(Date.now() - DAY_MS * 0.8) } }] })
    .sort({ checkedAt: 1 })
    .limit(300)
    .toArray();
  for (let i = 0; i < due.length; i += CHECKS_AT_ONCE) {
    await Promise.all(due.slice(i, i + CHECKS_AT_ONCE).map(async (page) => {
      const works = await stillConnected(page, app);
      const forms = works ? await countForms(page._id, () => unlock(page.token, app.secret)) : null;
      await collection.updateOne(
        // Left alone if they connected again in the meantime.
        { _id: page._id, token: page.token },
        { $set: { checkedAt: new Date(), ...(forms !== null && { forms }), ...(!works && { error: 'Facebook stopped sending leads from this Page. Connect again to get them.' }) } }
      );
    }));
  }
}

async function stillConnected(page: MetaPageDoc, app: { id: string; secret: string }): Promise<boolean> {
  try {
    const { data } = await graph<{ data: { id: string }[] }>(`${page._id}/subscribed_apps`, { access_token: unlock(page.token, app.secret) });
    return data.some(({ id }) => id === app.id);
  } catch (err) {
    console.error('Page not checked:', String(err));
    // Only an ended login or a missing permission. Anything else may be Facebook's own trouble.
    return !(err instanceof MetaError && (err.code === 190 || err.code === 10 || (err.code >= 200 && err.code < 300)));
  }
}

/** Facebook calls this when someone removes LeadScore in their own Facebook settings. */
export async function handleRemovedAccess(signedRequest: string): Promise<200 | 400> {
  const secret = keys()?.secret;
  const [signature = '', payload = ''] = signedRequest.split('.');
  if (!secret || !sameText(signature.replace(/=+$/, ''), createHmac('sha256', secret).update(payload).digest('base64url'))) return 400;
  const { user_id, issued_at } = JSON.parse(Buffer.from(payload, 'base64url').toString()) as { user_id?: string; issued_at?: number };
  if (!user_id) return 400;
  await (await metaPages()).updateMany(
    {
      facebookUserId: String(user_id),
      // This can arrive after they have already connected again. Facebook gives whole seconds.
      ...(issued_at && { connectedAt: { $lt: new Date((issued_at + 1) * 1000) } }),
    },
    { $set: { token: '', error: 'LeadScore was removed on Facebook, so new leads have stopped. Connect again to get them.' } }
  );
  return 200;
}

// --- Leads arriving ---

/** Meta asks this once, when the webhook address is saved in its dashboard. */
export function answerChallenge(query: Record<string, string>): string | null {
  const expected = process.env.META_VERIFY_TOKEN;
  const valid = expected && query['hub.mode'] === 'subscribe' && sameText(query['hub.verify_token'] ?? '', expected);
  return valid ? query['hub.challenge'] ?? '' : null;
}

interface MetaLead {
  platform?: string;
  field_data?: { name: string; values?: string[] }[];
}

/** Forms ask whatever the business wants, so other answers become the note. */
export function readLead(lead: MetaLead) {
  const answers = (lead.field_data ?? []).map(({ name, values }) => ({ key: name.toLowerCase(), value: (values ?? []).join(', ').trim() }));
  const take = (key: string) => answers.find((answer) => answer.key === key)?.value ?? '';
  const used = ['full_name', 'first_name', 'last_name', 'phone_number', 'email', 'work_email'];
  return {
    name: (take('full_name') || `${take('first_name')} ${take('last_name')}`.trim()).slice(0, 120),
    phone: take('phone_number').slice(0, 30),
    note: answers
      .filter(({ key, value }) => value && !used.includes(key))
      .map(({ key, value }) => `${key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())}${key.endsWith('?') ? '' : ':'} ${value}`)
      .join('\n')
      .slice(0, 500),
    source: lead.platform === 'ig' ? 'ig' : 'fb',
  };
}

async function receiveLead(pageId: string, leadId: string, secret: string): Promise<void> {
  const pages = await metaPages();
  const page = await pages.findOne({ _id: pageId });
  if (!page) return;
  const user = await (await users()).findOne({ _id: page.userId });
  if (!user || !(await claimLead(leadId))) return;
  let saved = false;
  try {
    saved = await saveLead(page, user, leadId, secret);
  } finally {
    // Otherwise Meta's next try, or a later one after connecting again, would be taken for a repeat.
    if (!saved) await (await metaLeads()).deleteOne({ _id: leadId, saving: true });
  }
}

/** Meta can send one lead twice at the same moment. False when it is already on the list. */
async function claimLead(leadId: string): Promise<boolean> {
  const collection = await metaLeads();
  const claim = { saving: true, expiresAt: new Date(Date.now() + CLAIM_MS) };
  // Left over from a try that stopped halfway.
  const { modifiedCount } = await collection.updateOne({ _id: leadId, saving: true, expiresAt: { $lte: new Date() } }, { $set: claim });
  if (modifiedCount === 1) return true;
  try {
    await collection.insertOne({ _id: leadId, ...claim });
    return true;
  } catch (err) {
    if (!(err instanceof MongoServerError) || err.code !== 11000) throw err;
  }
  // The other try may still fail, so Meta is asked to send this again.
  if ((await collection.findOne({ _id: leadId }))?.saving) throw new Error('This lead is being saved by another request');
  return false;
}

/** True once they are on the list. */
async function saveLead(page: MetaPageDoc, user: UserDoc, leadId: string, secret: string): Promise<boolean> {
  const pages = await metaPages();
  const pageId = page._id;

  const update = (changes: Partial<MetaPageDoc>) => pages.updateOne({ _id: pageId, userId: user._id }, { $set: changes });
  let lead: MetaLead;
  try {
    lead = await graph<MetaLead>(leadId, { fields: 'field_data,platform', access_token: unlock(page.token, secret) });
  } catch (err) {
    if (err instanceof MetaError && err.temporary) throw err;
    console.error('Lead not read:', String(err));
    await update({ error: 'Facebook stopped sharing leads from this Page. Connect again, then download any missed leads from Meta and add the file.' });
    return false;
  }
  let worthTelling: boolean;
  try {
    worthTelling = await addEnquiry(user, readLead(lead));
  } catch (err) {
    if (!(err instanceof UserError)) throw err;
    await update({
      error: err.status === 402
        ? `A lead is waiting in Meta. ${err.message} Then download it from Meta and add the file.`
        : 'A lead came without a usable phone number. Make sure your ad’s form asks for the phone number.',
    });
    return false;
  }
  // Remembered only once saved: Meta sends a lead again if this stops halfway.
  await (await metaLeads()).updateOne(
    { _id: leadId }, { $set: { expiresAt: new Date(Date.now() + 30 * DAY_MS) }, $unset: { saving: '' } }, { upsert: true }
  );
  await update({ error: null, lastLeadAt: new Date() });
  if (worthTelling) await announceEnquiry(user).catch((err) => console.error('Enquiry not announced', err));
  return true;
}

export async function handleMetaWebhook(rawBody: string, signature: string): Promise<200 | 401 | 500> {
  const secret = keys()?.secret;
  if (!secret || !sameText(signature, `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`)) return 401;
  const body = JSON.parse(rawBody) as {
    object?: string;
    entry?: { changes?: { field?: string; value?: { leadgen_id?: unknown; page_id?: unknown } }[] }[];
  };
  if (body.object !== 'page') return 200;
  const found = (body.entry ?? [])
    .flatMap((entry) => entry.changes ?? [])
    .filter((change) => change.field === 'leadgen')
    .map(({ value }) => ({ page: String(value?.page_id ?? ''), lead: String(value?.leadgen_id ?? '') }))
    .filter(({ page, lead }) => /^\d+$/.test(page) && /^\d+$/.test(lead));
  const results = await Promise.allSettled(found.map(({ page, lead }) => receiveLead(page, lead, secret)));
  const failed = results.filter((result) => result.status === 'rejected');
  for (const { reason } of failed) console.error('Lead not saved:', String(reason));
  // Anything but 200 makes Meta send it again later.
  return failed.length > 0 ? 500 : 200;
}
