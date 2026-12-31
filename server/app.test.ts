// Runs against a real MongoDB: TEST_MONGODB_URI=mongodb://localhost:27017 npm test
import { createHmac, createPublicKey, verify } from 'node:crypto';
import { MongoClient, ObjectId } from 'mongodb';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account, CostsView, ImportSummary, LeadView, MetaView, ResultsView, TodayView } from '../src/types/index.js';

const uri = process.env.TEST_MONGODB_URI;
const DB = 'leadscore_test';

describe.skipIf(!uri)('API', () => {
  let app: typeof import('./app.js').app;
  let client: MongoClient;
  const db = () => client.db(DB);

  beforeAll(async () => {
    process.env.MONGODB_URI = uri;
    process.env.MONGODB_DB = DB;
    client = await new MongoClient(uri!).connect();
    ({ app } = await import('./app.js'));
  });
  beforeEach(async () => {
    vi.unstubAllGlobals();
    // Otherwise every later sign-up would try to send a real email.
    for (const key of ['BREVO_API_KEY', 'RESEND_API_KEY', 'EMAIL_FROM', 'APP_URL']) delete process.env[key];
    for (const { name } of await db().listCollections().toArray()) await db().collection(name).deleteMany({});
  });
  afterAll(() => client.close());

  type Client = <T>(method: string, path: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; data: T }>;

  /** One browser: keeps its own cookie. */
  function browser(): Client {
    let cookie = '';
    return async (method, path, body, headers = {}) => {
      const res = await app.request(`/api${path}`, {
        method,
        headers: { cookie, host: 'localhost', ...headers },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const raw = await res.text();
      let data;
      try { data = JSON.parse(raw); } catch { data = raw; }
      return { status: res.status, data };
    };
  }
  async function signedUp(email = 'a@shop.in') {
    const call = browser();
    const { status } = await call('POST', '/auth/signup', { email, password: 'long-enough-1', businessName: 'Shop' });
    expect(status).toBe(200);
    return call;
  }
  const MAPPING = { name: 'name', phone: 'phone', source: 'source', created_at: 'date', status: 'status' };
  const phone = (i: number) => `98${String(10000000 + i)}`;
  const csv = (rows: string[]) => ['name,phone,source,date,status', ...rows].join('\n');
  const importCsv = (call: Client, rows: string[]) =>
    call<ImportSummary>('POST', '/import', { csv: csv(rows), mapping: MAPPING });
  const day = (ago: number) => new Date(Date.now() - ago * 864e5).toLocaleDateString('en-GB');
  const today = async (call: Client) => (await call<TodayView>('GET', '/today')).data;

  describe('accounts', () => {
    it('signs up, out and in, and refuses a wrong password', async () => {
      const call = await signedUp();
      expect((await call<Account>('GET', '/me')).data.businessName).toBe('Shop');
      await call('POST', '/auth/logout');
      expect((await call('GET', '/me')).data).toBeNull();
      expect((await call('GET', '/today')).status).toBe(401);
      expect((await call('POST', '/auth/login', { email: 'a@shop.in', password: 'wrong-one' })).status).toBe(401);
      expect((await call('POST', '/auth/login', { email: ' A@Shop.in ', password: 'long-enough-1' })).status).toBe(200);
    });
    it('allows one account per email, even at the same moment', async () => {
      const results = await Promise.all([1, 2, 3].map(() =>
        browser()('POST', '/auth/signup', { email: 'x@y.in', password: 'long-enough-1', businessName: 'S' })));
      expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    });
    it('does not accept query objects as credentials', async () => {
      await signedUp();
      const { status } = await browser()('POST', '/auth/login', { email: { $ne: null }, password: { $ne: null } });
      expect(status).toBe(400);
    });
    it('stops guessing after ten tries', async () => {
      await signedUp();
      const call = browser();
      let last = 0;
      for (let i = 0; i < 11; i++) last = (await call('POST', '/auth/login', { email: 'a@shop.in', password: 'nope-nope' })).status;
      expect(last).toBe(429);
    });
    it('resets a password once by email and signs out other devices', async () => {
      const other = await signedUp();
      Object.assign(process.env, { RESEND_API_KEY: 'k', EMAIL_FROM: 'a@b.c', APP_URL: 'https://x.in' });
      const mail = vi.fn<typeof fetch>(async () => new Response('{}'));
      vi.stubGlobal('fetch', mail);
      await browser()('POST', '/auth/forgot', { email: 'a@shop.in' });
      const token = /token=([\w-]+)/.exec(JSON.parse(mail.mock.calls[0][1]!.body as string).text)![1];
      expect((await browser()('POST', '/auth/reset', { token, password: 'brand-new-1' })).status).toBe(200);
      expect((await other('GET', '/today')).status).toBe(401);
      expect((await browser()('POST', '/auth/reset', { token, password: 'brand-new-2' })).status).toBe(410);
      // Unknown addresses look the same and send nothing.
      expect((await browser()('POST', '/auth/forgot', { email: 'no@one.in' })).status).toBe(200);
      expect(mail).toHaveBeenCalledTimes(1);
    });
    it('refuses changes sent from another website', async () => {
      const call = await signedUp();
      expect((await call('PATCH', '/me', { dailyGoal: 30 }, { origin: 'https://evil.example' })).status).toBe(403);
      expect((await call('PATCH', '/me', { dailyGoal: 30 }, { origin: 'http://localhost' })).status).toBe(200);
    });
    it('deletes the account and its people', async () => {
      const call = await signedUp();
      await importCsv(call, [`Asha,${phone(1)},fb,${day(1)},new`]);
      expect((await call('POST', '/me/delete', { password: 'wrong' })).status).toBe(400);
      expect((await call('POST', '/me/delete', { password: 'long-enough-1' })).status).toBe(200);
      expect(await db().collection('leads').countDocuments()).toBe(0);
      expect(await db().collection('users').countDocuments()).toBe(0);
    });
  });

  describe('awkward and hostile input', () => {
    it('refuses weak passwords everywhere one can be chosen', async () => {
      const call = await signedUp();
      for (const password of ['short1', 'password123', '12345678', 'onlyletters', null, { $ne: 1 }]) {
        expect((await browser()('POST', '/auth/signup', { email: 'n@shop.in', password, businessName: 'S' })).status).toBe(400);
        expect((await call('POST', '/me/password', { current: 'long-enough-1', next: password })).status).toBe(400);
      }
    });
    it('changes a password that starts or ends with a space', async () => {
      const call = browser();
      await call('POST', '/auth/signup', { email: 'n@shop.in', password: ' blue sofa 42 ', businessName: 'S' });
      expect((await call('POST', '/me/password', { current: ' blue sofa 42 ', next: 'red sofa 43' })).status).toBe(200);
    });
    it('cancels emailed links once the password changes, and survives email trouble', async () => {
      const call = await signedUp();
      Object.assign(process.env, { RESEND_API_KEY: 'k', EMAIL_FROM: 'a@b.c', APP_URL: 'https://x.in/' });
      const mail = vi.fn<typeof fetch>(async () => new Response('{}'));
      vi.stubGlobal('fetch', mail);
      await browser()('POST', '/auth/forgot', { email: 'a@shop.in' });
      const { text } = JSON.parse(mail.mock.calls[0][1]!.body as string);
      expect(text).toContain('https://x.in/reset?token=');
      await call('POST', '/me/password', { current: 'long-enough-1', next: 'red sofa 43' });
      const token = /token=([\w-]+)/.exec(text)![1];
      expect((await browser()('POST', '/auth/reset', { token, password: 'green sofa 44' })).status).toBe(410);
      vi.stubGlobal('fetch', async () => { throw new Error('no network'); });
      expect((await browser()('POST', '/auth/forgot', { email: 'a@shop.in' })).status).toBe(502);
    });
    it('never answers a bad request with a crash', async () => {
      const call = await signedUp();
      await importCsv(call, [`Asha,${phone(1)},fb,${day(1)},new`]);
      const { id } = (await today(call)).people[0];
      const junk = [undefined, '', '{', 'null', '[]', '5', '{"a":1}', { csv: '' }, { csv: '  \n', mapping: MAPPING }, { csv: {}, mapping: [] },
        { csv: 'a,b\n1,2', mapping: { phone: 'constructor' } }, { name: { $gt: '' }, phone: [], via: {}, type: '__proto__', url: 'file:///etc/passwd' }];
      const paths = ['/auth/signup', '/auth/login', '/auth/reset', '/auth/forgot', '/people', '/import', '/sheet/preview', '/sheet/sync', '/billing/order',
        '/billing/verify', '/me/password', '/me/delete', `/people/${id}/outcome`, '/people/zzz/contact', `/people/${'0'.repeat(24)}/undo`];
      const crashes: string[] = [];
      for (const path of paths) for (const body of junk) {
        const { status } = await call('POST', path, body, { origin: 'http://localhost' });
        if (status === 500 && !['/auth/forgot', '/billing/order', '/billing/verify'].includes(path)) crashes.push(`${path} ${JSON.stringify(body)}`);
      }
      for (const query of ['q=%5B(%2A', 'q=%00', 'page=-1', 'page=1e99', 'filter=constructor', 'filter=__proto__']) {
        if ((await call('GET', `/people?${query}`)).status === 500) crashes.push(query);
      }
      expect(crashes).toEqual([]);
      expect((await call('POST', '/auth/logout', {}, { origin: 'null' })).status).toBe(403);
    });
    it('counts a double tap once', async () => {
      const call = await signedUp();
      const taps = await Promise.all([1, 2, 3].map(() => call('POST', '/people', { name: 'Asha', phone: phone(1) })));
      expect(taps.map((t) => t.status).sort()).toEqual([200, 409, 409]);
      expect((await call<Account>('GET', '/me')).data.usedThisMonth).toBe(1);
      const { id } = (await today(call)).people[0];
      await Promise.all([1, 2, 3].map(() => call('POST', `/people/${id}/contact`, { via: 'call' })));
      const lead = await db().collection('leads').findOne({});
      expect(lead!.state).toBe('waiting');
    });
    it('does not bring deleted people or old names back from a Sheet', async () => {
      const call = await signedUp();
      const rows = csv([`Asha,${phone(1)},fb,${day(1)},new`, `Biju,${phone(2)},fb,${day(1)},new`]);
      vi.stubGlobal('fetch', async () => new Response(rows));
      const url = 'https://docs.google.com/spreadsheets/d/ABC/edit';
      expect((await call<ImportSummary>('PUT', '/sheet', { url, mapping: MAPPING })).data.added).toBe(2);
      const people = (await today(call)).people;
      const [asha, biju] = ['Asha', 'Biju'].map((name) => people.find((p) => p.name === name)!);
      await call('DELETE', `/people/${asha.id}`);
      await call('PATCH', `/people/${biju.id}`, { name: 'Biju Menon', phone: biju.phone, city: '', note: '' });
      expect((await call<ImportSummary>('POST', '/sheet/sync')).data.added).toBe(0);
      expect((await today(call)).people.map((p) => p.name)).toEqual(['Biju Menon']);
      // Adding the list by hand means wanting them.
      expect((await importCsv(call, [`Asha,${phone(1)},fb,${day(1)},new`])).data.added).toBe(1);
    });
    it('explains Sheets that are private, missing or slow', async () => {
      const call = await signedUp();
      const ask = async (reply: typeof fetch) => {
        vi.stubGlobal('fetch', reply);
        return (await call<{ error: string }>('POST', '/sheet/preview', { url: 'https://docs.google.com/spreadsheets/d/ABC' })).data.error;
      };
      expect(await ask(async () => new Response('', { status: 307, headers: { location: 'https://accounts.google.com/x' } }))).toContain('Anyone with the link');
      expect(await ask(async () => new Response('', { status: 404 }))).toContain('not found');
      expect(await ask(async () => { throw new Error('timeout'); })).toContain('too long');
      expect(await ask(async () => new Response('', { status: 302, headers: { location: 'http://169.254.169.254/' } }))).toContain('Anyone with the link');
    });
    it('exports names that look like formulas as plain text', async () => {
      const call = await signedUp();
      await call('POST', '/people', { name: "+1+cmd|'/C calc'!A0", phone: phone(1) });
      expect((await call<string>('GET', '/people/export')).data).toContain("'+1+cmd");
    });
  });

  describe('enquiry form', () => {
    const formOf = async (call: Client) => (await call<{ formCode: string }>('PUT', '/form', { on: true })).data.formCode;
    const fill = (code: string, body: object = {}) =>
      browser()<{ error?: string }>('POST', `/form/${code}`, { name: 'Anu', phone: phone(1), note: 'Blue sofa', source: 'ig', ...body });

    it('puts an enquiry on the right list with what was asked for', async () => {
      const [call, other] = [await signedUp(), await signedUp('b@shop.in')];
      const code = await formOf(call);
      expect(await formOf(call)).toBe(code);
      expect((await browser()('GET', `/form/${code}`)).data).toEqual({ businessName: 'Shop', language: 'en' });
      expect((await fill(code)).status).toBe(200);
      expect((await fill(code, { phone: phone(2), source: 'constructor' })).status).toBe(200);
      const people = (await today(call)).people;
      expect(people.find((p) => p.phone === phone(1))).toMatchObject({ name: 'Anu', note: 'Blue sofa', source: 'ig', state: 'ready' });
      expect(people.find((p) => p.phone === phone(2))!.source).toBe('website');
      expect((await today(other)).people).toEqual([]);
    });
    it('puts someone who just enquired above everyone else, once', async () => {
      const call = await signedUp();
      const code = await formOf(call);
      await importCsv(call, Array.from({ length: 30 }, (_, i) => `P${i},${phone(50 + i)},referral,${day(2)},new`));
      const { id } = (await today(call)).people[0];
      await call('POST', `/people/${id}/contact`, { via: 'call' });
      await db().collection('leads').updateOne({ state: 'waiting' }, { $set: { followUpAt: new Date(0) } });
      await fill(code, { source: 'fb' });
      const { people, moreReady } = await today(call);
      expect(people.slice(0, 2).map((p) => [p.name, p.state])).toEqual([['Anu', 'ready'], [expect.any(String), 'waiting']]);
      expect(new Set(people.map((p) => p.id)).size).toBe(people.length);
      expect(people.length + moreReady).toBe(31);
    });
    it('brings a past buyer back without losing the sale or saying they are known', async () => {
      const call = await signedUp();
      const code = await formOf(call);
      await fill(code);
      const { id } = (await today(call)).people[0];
      await call('POST', `/people/${id}/contact`, { via: 'call' });
      await call('POST', `/people/${id}/outcome`, { type: 'bought', amount: 5000 });
      expect(await fill(code, { name: 'Changed', note: 'Now a table' })).toEqual({ status: 200, data: {} });
      const [lead, ...rest] = (await today(call)).people;
      expect(rest).toEqual([]);
      expect(lead).toMatchObject({ name: 'Anu', note: 'Now a table\nBlue sofa', state: 'ready', attempts: 0 });
      expect((await call<ResultsView>('GET', '/results')).data).toMatchObject({ sales: 1, saleValue: 5000 });
    });
    it('puts today’s likeliest enquiry first, and ranks again when a note changes', async () => {
      const call = await signedUp();
      const { formCode } = (await call<{ formCode: string }>('PUT', '/form', { on: true })).data;
      const visitor = browser();
      for (const [i, note] of ['Need a sofa this week', 'Blue sofa', 'Just checking'].entries()) {
        await visitor('POST', `/form/${formCode}`, { name: `P${i}`, phone: phone(i + 1), note });
      }
      const { people } = await today(call);
      expect(people.map((p) => p.name)).toEqual(['P0', 'P1', 'P2']);
      expect(people[0].reason).toMatch(/^Wants it soon/);
      const last = people[2];
      await call('PATCH', `/people/${last.id}`, { name: last.name, phone: last.phone, city: '', note: 'Need it today, what is the price?' });
      expect((await today(call)).people[0].name).toBe('P2');
    });
    it('refuses bad input, bots, floods and closed forms', async () => {
      const call = await signedUp();
      const code = await formOf(call);
      expect((await fill(code, { phone: '12345' })).status).toBe(400);
      expect((await fill(code, { name: { $ne: '' } })).status).toBe(400);
      expect((await fill(code, { website: 'http://spam' })).status).toBe(200);
      expect((await today(call)).people).toEqual([]);
      const taps = await Promise.all([1, 2, 3].map(() => fill(code)));
      expect(taps.map((t) => t.status)).toEqual([200, 200, 200]);
      expect((await call<Account>('GET', '/me')).data.usedThisMonth).toBe(1);
      let last = 0;
      for (let i = 0; i < 30; i++) last = (await fill(code)).status;
      expect(last).toBe(429);
      await call('PUT', '/form', { on: false });
      for (const wrong of [code, 'zzzzzzzz', '%00', 'x'.repeat(500)]) expect((await browser()('GET', `/form/${wrong}`)).status).toBe(404);
      expect(await formOf(call)).not.toBe(code);
    });
    it('keeps plan details from the business’s customers', async () => {
      const call = await signedUp();
      const code = await formOf(call);
      await db().collection('users').updateOne({}, { $set: { trialEndsAt: new Date(0) } });
      const { status, data } = await fill(code);
      expect(status).toBe(409);
      expect(data.error).toBe('Shop cannot take enquiries here right now. Please contact them directly.');
    });
  });

  describe('notifications', () => {
    const endpoint = 'https://fcm.googleapis.com/fcm/send/abc';
    it('signs what it sends, with no personal details in it', async () => {
      const call = await signedUp();
      const { key } = (await call<{ key: string }>('GET', '/push/key')).data;
      expect((await call('POST', '/push', { endpoint })).status).toBe(200);
      const send = vi.fn<typeof fetch>(async () => new Response(null, { status: 201 }));
      vi.stubGlobal('fetch', send);
      expect((await call('POST', '/push/test', {})).status).toBe(200);
      const [url, init] = send.mock.calls[0];
      expect([url, init!.body]).toEqual([endpoint, undefined]);
      const [, token, k] = /^vapid t=([^,]+), k=(.+)$/.exec((init!.headers as Record<string, string>).Authorization)!;
      const [head, claims, signature] = token.split('.');
      const point = Buffer.from(k, 'base64url');
      const jwk = { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') };
      const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
      expect(k).toBe(key);
      expect(verify('sha256', Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'))).toBe(true);
      expect(JSON.parse(Buffer.from(claims, 'base64url').toString()).aud).toBe('https://fcm.googleapis.com');
    });
    it('only ever calls a browser’s own service', async () => {
      const call = await signedUp();
      for (const bad of ['http://fcm.googleapis.com/x', 'https://169.254.169.254/', 'https://fcm.googleapis.com.evil.in/', 'https://fcm.googleapis.com:8080/', 'https://evilpush.apple.com/', '', {}]) {
        expect((await call('POST', '/push', { endpoint: bad })).status).toBe(400);
      }
    });
    it('reminds once each morning, only when there is someone to contact, and forgets dead devices', async () => {
      const { remindEveryone } = await import('./push.js');
      const at = (hour: number) => new Date(2026, 11, 28, hour);
      const [busy, idle] = [await signedUp(), await signedUp('b@shop.in')];
      await importCsv(busy, [`Asha,${phone(1)},fb,${day(1)},new`]);
      await busy('POST', '/push', { endpoint });
      await idle('POST', '/push', { endpoint: `${endpoint}2` });
      vi.stubGlobal('fetch', async () => new Response(null, { status: 201 }));
      expect(await remindEveryone(at(7))).toBe(0);
      expect((await Promise.all([remindEveryone(at(9)), remindEveryone(at(9))])).sort()).toEqual([0, 1]);
      expect(await remindEveryone(at(10))).toBe(0);
      expect((await busy<{ title: string }>('GET', '/push/message')).data.title).toBe('1 person to contact today');
      vi.stubGlobal('fetch', async () => new Response(null, { status: 410 }));
      expect((await busy('POST', '/push/test', {})).status).toBe(502);
      expect(await db().collection('pushDevices').countDocuments()).toBe(1);
      expect((await browser()('GET', '/cron/remind')).data).toEqual({});
    });
    it('announces a new enquiry, and saves it even if the alert fails', async () => {
      const call = await signedUp();
      await call('POST', '/push', { endpoint });
      const { formCode } = (await call<{ formCode: string }>('PUT', '/form', { on: true })).data;
      vi.stubGlobal('fetch', async () => { throw new Error('down'); });
      expect((await browser()('POST', `/form/${formCode}`, { name: 'Anu', phone: phone(1) })).status).toBe(200);
      expect((await call<{ title: string }>('GET', '/push/message')).data.title).toBe('New enquiry from Anu');
    });
  });

  describe('privacy between customers', () => {
    it('never shows or changes another account’s people', async () => {
      const mine = await signedUp('a@shop.in');
      const theirs = await signedUp('b@shop.in');
      await importCsv(mine, [`Asha,${phone(1)},fb,${day(1)},new`]);
      const id = (await today(mine)).people[0].id;
      expect((await today(theirs)).people).toEqual([]);
      for (const [method, path, body] of [
        ['PATCH', `/people/${id}`, { name: 'Hacked', phone: phone(1) }],
        ['POST', `/people/${id}/contact`, { via: 'call' }],
        ['POST', `/people/${id}/outcome`, { type: 'not_interested' }],
        ['POST', `/people/${id}/undo`, {}],
      ] as const) expect((await theirs(method, path, body)).status).toBe(404);
      await theirs('DELETE', `/people/${id}`);
      expect((await today(mine)).people[0].name).toBe('Asha');
      expect((await theirs('GET', '/admin/accounts')).status).toBe(404);
    });
  });

  describe('importing', () => {
    it('needs only a name and a phone', async () => {
      const call = await signedUp();
      const { data } = await call<ImportSummary>('POST', '/import', {
        csv: `customer,mobile\nAsha,${phone(1)}\nBiju,+91 ${phone(2)}\nNo Phone,\nAsha again,0${phone(1)}`,
        mapping: { name: 'customer', phone: 'mobile' },
      });
      expect(data).toEqual({ added: 2, updated: 0, history: 0, noPhone: 1, repeats: 1, overLimit: 0 });
    });
    it('counts only people to contact against the plan, and adds the newest that fit', async () => {
      const call = await signedUp();
      const open = Array.from({ length: 120 }, (_, i) => `P${i},${phone(i)},fb,${day(i)},new`);
      const past = Array.from({ length: 50 }, (_, i) => `Q${i},${phone(500 + i)},fb,${day(200)},${i % 5 ? 'lost' : 'won'}`);
      const { data } = await importCsv(call, [...open, ...past]);
      expect(data).toMatchObject({ added: 100, history: 50, overLimit: 20 });
      expect(await db().collection('leads').findOne({ name: 'P0' })).toBeTruthy();
      expect(await db().collection('leads').findOne({ name: 'P119' })).toBeNull();
      expect((await call('POST', '/people', { name: 'Z', phone: phone(999) })).status).toBe(402);
    });
    it('cannot exceed the plan with imports at the same moment', async () => {
      const call = await signedUp();
      const batch = (from: number) => Array.from({ length: 80 }, (_, i) => `P,${phone(from + i)},fb,${day(1)},new`);
      const results = await Promise.all([importCsv(call, batch(0)), importCsv(call, batch(200))]);
      expect(results.reduce((sum, r) => sum + r.data.added, 0)).toBe(100);
      expect(await db().collection('leads').countDocuments()).toBe(100);
    });
    it('keeps work done in the app when the same list comes in again', async () => {
      const call = await signedUp();
      const rows = [`Asha,${phone(1)},fb,${day(5)},new`, `Biju,${phone(2)},fb,${day(5)},new`];
      await importCsv(call, rows);
      const asha = (await today(call)).people.find((p) => p.name === 'Asha')!;
      await call('POST', `/people/${asha.id}/contact`, { via: 'call' });
      await call('POST', `/people/${asha.id}/outcome`, { type: 'bought', amount: 500 });
      const again = await importCsv(call, rows);
      expect(again.data).toMatchObject({ added: 0, updated: 2 });
      expect((await call<{ total: number }>('GET', '/people?filter=bought')).data.total).toBe(1);
    });
    it('brings a past buyer back when they enquire again, and says so', async () => {
      const call = await signedUp();
      await importCsv(call, [`Asha,${phone(1)},fb,${day(90)},won`]);
      expect((await today(call)).people).toEqual([]);
      await importCsv(call, [`Asha,${phone(1)},fb,${day(1)},new`]);
      expect((await today(call)).people[0].reason).toMatch(/^Bought from you before/);
    });
    it('refuses new people after the trial ends but keeps the rest working', async () => {
      const call = await signedUp();
      await importCsv(call, [`Asha,${phone(1)},fb,${day(1)},new`]);
      await db().collection('users').updateMany({}, { $set: { trialEndsAt: new Date(Date.now() - 1000) } });
      const { status, data } = await importCsv(call, [`Biju,${phone(2)},fb,${day(1)},new`]);
      expect(status).toBe(402);
      expect((data as unknown as { error: string }).error).toMatch(/free trial ended/);
      expect((await today(call)).people).toHaveLength(1);
    });
  });

  describe('the daily list', () => {
    it('puts likelier people first and never ranks an ignored old lead above an untried one', async () => {
      const call = await signedUp();
      await importCsv(call, [
        `Ignored,${phone(1)},fb,${day(400)},no response`,
        `Old,${phone(2)},fb,${day(120)},new`,
        `Fresh,${phone(3)},fb,${day(1)},new`,
        `Friend,${phone(4)},referral,${day(1)},new`,
        `Undated,${phone(5)},fb,,new`,
      ]);
      expect((await today(call)).people.map((p) => p.name)).toEqual(['Friend', 'Fresh', 'Undated', 'Old', 'Ignored']);
    });
    it('holds to the daily goal, counts progress, and offers more', async () => {
      const call = await signedUp();
      await importCsv(call, Array.from({ length: 40 }, (_, i) => `P${i},${phone(i)},fb,${day(i)},new`));
      let list = await today(call);
      expect([list.people.length, list.done, list.moreReady]).toEqual([20, 0, 20]);
      await call('POST', `/people/${list.people[0].id}/contact`, { via: 'whatsapp' });
      list = await today(call);
      expect([list.people.length, list.done]).toEqual([19, 1]);
      expect((await call<TodayView>('GET', '/today?extra=10')).data.people).toHaveLength(29);
    });
    it('brings people back for follow-up and stops after three tries', async () => {
      const call = await signedUp();
      await importCsv(call, [`Asha,${phone(1)},fb,${day(1)},new`]);
      const { id } = (await today(call)).people[0];
      for (let attempt = 1; attempt <= 3; attempt++) {
        const { data } = await call<LeadView>('POST', `/people/${id}/contact`, { via: 'call' });
        expect(data.attempts).toBe(attempt);
        const after = (await call<LeadView>('POST', `/people/${id}/outcome`, { type: 'no_answer' })).data;
        expect(after.state).toBe(attempt < 3 ? 'waiting' : 'done');
        expect((await today(call)).people).toEqual([]);
        await db().collection('leads').updateOne({ state: 'waiting' }, { $set: { followUpAt: new Date() } });
        expect((await today(call)).people).toHaveLength(attempt < 3 ? 1 : 0);
      }
    });
    it('undoes the last answer', async () => {
      const call = await signedUp();
      await importCsv(call, [`Asha,${phone(1)},fb,${day(1)},new`]);
      const { id } = (await today(call)).people[0];
      await call('POST', `/people/${id}/contact`, { via: 'call' });
      await call('POST', `/people/${id}/outcome`, { type: 'not_interested' });
      const { data } = await call<LeadView>('POST', `/people/${id}/undo`, {});
      expect(data).toMatchObject({ state: 'waiting', status: 'contacted', closedAt: null });
      expect((await call('POST', `/people/${id}/undo`, {})).status).toBe(400);
    });
    it('reports the month’s sales', async () => {
      const call = await signedUp();
      await importCsv(call, [`Asha,${phone(1)},referral,${day(1)},new`, `Past,${phone(2)},fb,${day(80)},lost`]);
      const { id } = (await today(call)).people[0];
      await call('POST', `/people/${id}/contact`, { via: 'call' });
      await call('POST', `/people/${id}/outcome`, { type: 'bought', amount: 12500 });
      expect((await call<ResultsView>('GET', '/results')).data).toMatchObject({ contacted: 1, sales: 1, saleValue: 12500 });
    });
    it('clears sample people when real ones arrive', async () => {
      const call = await signedUp();
      await call('POST', '/people/sample', {});
      expect((await today(call)).people).toHaveLength(20);
      await importCsv(call, [`Asha,${phone(1)},fb,${day(1)},new`]);
      expect((await today(call)).people.map((p) => p.name)).toEqual(['Asha']);
    });
  });

  describe('searching and exporting', () => {
    it('finds people by name or digits and treats symbols as text', async () => {
      const call = await signedUp();
      await importCsv(call, [`Asha (Kochi),${phone(1)},fb,${day(1)},new`, `Biju,${phone(2)},fb,${day(1)},new`]);
      const find = async (q: string) =>
        (await call<{ total: number }>('GET', `/people?q=${encodeURIComponent(q)}`)).data.total;
      expect([await find('asha ('), await find('0000002'), await find('.*')]).toEqual([1, 1, 0]);
    });
    it('exports a file that imports again and cannot run formulas', async () => {
      const call = await signedUp();
      await importCsv(call, [`"=HYPERLINK(""x"")",${phone(1)},referral,${day(3)},new`]);
      const { data } = await call<string>('GET', '/people/export');
      expect(data).toContain(`"'=HYPERLINK(""x"")",${phone(1)},,Referral,${day(3)},new`);
    });
  });

  it('gives a longer trial through an invite link, and counts who joined', async () => {
    const call = await signedUp();
    const codes = await Promise.all([1, 2, 3].map(() => call<{ code: string }>('POST', '/invite', {})));
    const { code } = codes[0].data;
    expect(new Set(codes.map((r) => r.data.code)).size).toBe(1);
    expect((await browser()('GET', `/invite/${code}`)).data).toEqual({ businessName: 'Shop' });
    expect((await browser()('GET', '/invite/nothing1')).data).toBeNull();
    const join = async (email: string, invite: unknown) => {
      const { data } = await browser()<Account>('POST', '/auth/signup', { email, password: 'long-enough-1', businessName: 'S', invite });
      return Math.round((Date.parse(data.trialEndsAt!) - Date.now()) / 864e5);
    };
    expect(await join('b@shop.in', code)).toBe(45);
    expect(await join('c@shop.in', { $ne: null })).toBe(30);
    expect((await call<{ joined: number }>('POST', '/invite', {})).data.joined).toBe(1);
  });

  it('keeps a call note with the follow-up, once', async () => {
    const call = await signedUp();
    await call('POST', '/people', { name: 'Asha', phone: phone(1), note: 'Blue sofa' });
    const { id } = (await today(call)).people[0];
    const later = () => call<LeadView>('POST', `/people/${id}/outcome`, { type: 'later', days: 45, note: 'Wants a discount' });
    expect((await later()).data.note).toBe('Wants a discount\nBlue sofa');
    await call('POST', `/people/${id}/undo`, {});
    expect((await later()).data).toMatchObject({ note: 'Wants a discount\nBlue sofa', state: 'waiting' });
  });

  it('adds someone from a chat for the day the owner picks', async () => {
    const call = await signedUp();
    const add = (n: number, days?: unknown) => call<LeadView>('POST', '/people', { name: `P${n}`, phone: phone(n), source: 'ig', note: 'Blue sofa', days });
    expect((await add(1, 0)).data).toMatchObject({ state: 'ready', source: 'ig', planned: false });
    expect((await add(2, 3)).data).toMatchObject({ state: 'waiting', planned: true, note: 'Blue sofa' });
    expect((await today(call)).people.map(({ name }) => name)).toEqual(['P1']);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 3 * 86400000 });
    try {
      expect((await today(call)).people.map(({ name }) => name)).toContain('P2');
    } finally {
      vi.useRealTimers();
    }
    for (const days of [-1, 1.5, 366, 'soon']) expect((await add(3, days)).status).toBe(400);
    expect((await add(3)).status).toBe(200);
  });

  it('saves a sample person whose number is left alone', async () => {
    const call = await signedUp();
    await call('POST', '/people/sample', {});
    const { id, name, phone: number } = (await today(call)).people[0];
    const edit = (phone: string) => call<LeadView>('PATCH', `/people/${id}`, { name, phone, city: 'Kochi', note: 'Hello' });
    expect((await edit(number)).data).toMatchObject({ note: 'Hello', phone: number });
    expect((await edit('0000')).status).toBe(400);
  });

  it('brings someone back on the chosen day, first and with fresh tries', async () => {
    const call = await signedUp();
    for (let i = 1; i <= 3; i++) await call('POST', '/people', { name: `P${i}`, phone: phone(i) });
    const ids = Object.fromEntries((await today(call)).people.map((p) => [p.name, p.id]));
    // P1 is only waiting for a reply. P2 has used up every try, then agrees a day. P3 is never contacted.
    await call('POST', `/people/${ids.P1}/contact`, { via: 'call' });
    for (let i = 0; i < 3; i++) await call('POST', `/people/${ids.P2}/contact`, { via: 'call' });
    const { data } = await call<LeadView>('POST', `/people/${ids.P2}/outcome`, { type: 'later', days: 60 });
    expect(data).toMatchObject({ planned: true, state: 'waiting', attempts: 0 });
    await call('POST', `/people/${ids.P3}/outcome`, { type: 'later', days: 60 });
    expect((await today(call)).people).toEqual([]);

    const leads = db().collection('leads');
    await leads.updateOne({ name: 'P1' }, { $set: { followUpAt: new Date(0) } });
    await leads.updateMany({ planned: true }, { $set: { followUpAt: new Date() } });
    const { people } = await today(call);
    expect(people.map((p) => p.planned)).toEqual([true, true, false]);
    expect(people.find((p) => p.name === 'P3')!.lastContactedAt).toBeNull();

    expect((await call<LeadView>('POST', `/people/${ids.P2}/contact`, { via: 'call' })).data).toMatchObject({ state: 'waiting', planned: false });
    expect((await call<LeadView>('POST', `/people/${ids.P2}/undo`, {})).data.planned).toBe(true);
  });

  it('makes a working test account for every role, and can reset them', async () => {
    const { seedTestAccounts } = await import('./seed.js');
    await seedTestAccounts('blue sofa 42');
    const emails = await seedTestAccounts('blue sofa 43');
    expect(await db().collection('users').countDocuments()).toBe(emails.length);
    const signIn = async (email: string) => {
      const call = browser();
      expect((await call('POST', '/auth/login', { email, password: 'blue sofa 43' })).status).toBe(200);
      return call;
    };
    expect((await (await signIn('admin@example.com'))('GET', '/admin/accounts')).status).toBe(200);
    const add = async (email: string) => (await (await signIn(email))('POST', '/people', { name: 'Asha', phone: phone(1) })).status;
    for (const email of ['new', 'trial', 'starter', 'growth', 'pro']) expect(await add(`${email}@example.com`)).toBe(200);
    for (const email of ['trial-ended', 'plan-ended']) expect(await add(`${email}@example.com`)).toBe(402);
    process.env.MONGODB_DB = 'leadscore';
    await expect(seedTestAccounts('blue sofa 42')).rejects.toThrow('develop');
    process.env.MONGODB_DB = DB;
    // Over twenty password hashes, which are slow on purpose.
  }, 30_000);

  describe('Google sign-in', () => {
    let claims: Record<string, unknown>;
    beforeEach(() => {
      Object.assign(process.env, { GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 's' });
      claims = { aud: 'gid', iss: 'https://accounts.google.com', exp: Date.now() / 1000 + 600, email_verified: true, email: 'A@shop.in', sub: '777' };
      vi.stubGlobal('fetch', async () =>
        Response.json({ id_token: `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y` }));
    });
    async function google(invite = '', state?: string) {
      const start = await app.request(`/api/auth/google?invite=${invite}`, { headers: { host: 'localhost' } });
      const given = state ?? new URL(start.headers.get('location')!).searchParams.get('state')!;
      const res = await app.request(`/api/auth/google/callback?code=x&state=${given}`, {
        headers: { host: 'localhost', cookie: start.headers.get('set-cookie')!.split(';')[0] },
      });
      const session = res.headers.getSetCookie().find((value) => value.startsWith('leadscore_session='))?.split(';')[0] ?? '';
      const call: Client = async (method, path, body) => {
        const reply = await app.request(`/api${path}`, { method, headers: { cookie: session, host: 'localhost' }, body: body === undefined ? undefined : JSON.stringify(body) });
        return { status: reply.status, data: await reply.json() };
      };
      return { to: res.headers.get('location'), session, call };
    }

    it('makes one account, keeps the invite, and lets it be deleted without a password', async () => {
      const host = await signedUp('host@shop.in');
      const { code } = (await host<{ code: string }>('POST', '/invite', {})).data;
      const first = await google(code);
      expect(first.to).toBe('/');
      const me = (await first.call<Account>('GET', '/me')).data;
      expect(me).toMatchObject({ email: 'a@shop.in', businessName: '', hasPassword: false });
      expect(Math.round((Date.parse(me.trialEndsAt!) - Date.now()) / 864e5)).toBe(45);
      claims.email = 'renamed@shop.in';
      const again = await google();
      expect((await again.call<Account>('GET', '/me')).data.email).toBe('a@shop.in');
      expect((await browser()('POST', '/auth/login', { email: 'a@shop.in', password: '' })).status).toBe(401);
      expect((await again.call('POST', '/me/delete', { password: '' })).status).toBe(400);
      expect((await again.call('POST', '/me/delete', { password: 'a@shop.in' })).status).toBe(200);
    });
    it('shuts out whoever opened the account with someone else’s address', async () => {
      const squatter = await signedUp();
      const owner = await google();
      expect((await owner.call<Account>('GET', '/me')).data.businessName).toBe('Shop');
      expect((await squatter('GET', '/me')).data).toBeNull();
      expect((await browser()('POST', '/auth/login', { email: 'a@shop.in', password: 'long-enough-1' })).status).toBe(401);
    });
    it('refuses unverified addresses, other apps’ sign-ins and forged returns', async () => {
      for (const wrong of [{ email_verified: false }, { aud: 'other' }, { iss: 'https://evil.example' }, { exp: 1 }]) {
        const before = claims;
        claims = { ...claims, ...wrong };
        expect(await google()).toMatchObject({ to: '/login?google=failed', session: '' });
        claims = before;
      }
      expect(await google('', 'forged')).toMatchObject({ to: '/login?google=failed', session: '' });
      expect(await db().collection('users').countDocuments()).toBe(0);
    });
  });

  it('emails a morning count once, only about real people, until told to stop', async () => {
    const { mailEveryone } = await import('./mail.js');
    const at = (hour: number, date = 28) => new Date(2026, 11, date, hour);
    const [busy, sample] = [await signedUp(), await signedUp('b@shop.in')];
    await importCsv(busy, [`Asha,${phone(1)},fb,${day(1)},new`]);
    await sample('POST', '/people/sample', {});
    Object.assign(process.env, { BREVO_API_KEY: 'k', EMAIL_FROM: 'LeadScore <hi@x.in>', APP_URL: 'https://x.in' });
    const send = vi.fn<typeof fetch>(async () => new Response('{}', { status: 201 }));
    vi.stubGlobal('fetch', send);
    expect(await mailEveryone(at(9, 27))).toBe(0);
    await db().collection('users').updateMany({}, { $set: { emailConfirmed: true } });
    expect(await mailEveryone(at(7))).toBe(0);
    expect((await Promise.all([mailEveryone(at(9)), mailEveryone(at(9))])).sort()).toEqual([0, 1]);
    expect(send).toHaveBeenCalledTimes(1);
    const mail = JSON.parse(send.mock.calls[0][1]!.body as string);
    expect(mail).toMatchObject({ sender: { name: 'LeadScore', email: 'hi@x.in' }, to: [{ email: 'a@shop.in' }], subject: '1 person to contact today' });
    expect(mail.textContent).not.toContain('Asha');
    const code = /code=([\w-]+)/.exec(mail.textContent)![1];
    expect((await browser()('POST', '/mail/stop?code=')).status).toBe(200);
    expect(await mailEveryone(at(9, 29))).toBe(1);
    expect((await browser()('POST', `/mail/stop?code=${code}`)).status).toBe(200);
    expect(await mailEveryone(at(9, 30))).toBe(0);
    expect((await busy<Account>('GET', '/me')).data.morningMail).toBe(false);
    expect((await sample('POST', '/mail/test', {})).status).toBe(400);
    delete process.env.BREVO_API_KEY;
    delete process.env.EMAIL_FROM;
    expect((await busy<Account>('GET', '/me')).data.morningMail).toBeNull();
  });

  it('emails nobody until they confirm the address is theirs', async () => {
    Object.assign(process.env, { BREVO_API_KEY: 'k', EMAIL_FROM: 'LeadScore <hi@x.in>', APP_URL: 'https://x.in' });
    const send = vi.fn<typeof fetch>(async () => new Response('{}', { status: 201 }));
    vi.stubGlobal('fetch', send);
    const mails = () => send.mock.calls.map(([, init]) => JSON.parse(init!.body as string));
    try {
      const call = await signedUp();
      expect(mails()).toMatchObject([{ subject: 'Confirm your email for LeadScore' }]);
      const { formCode } = (await call<{ formCode: string }>('PUT', '/form', { on: true })).data;
      const enquire = (i: number) => browser()('POST', `/form/${formCode}`, { name: 'Anu <b>', phone: phone(i) });
      await enquire(1);
      expect(send).toHaveBeenCalledTimes(1);

      expect((await browser()('POST', '/mail/confirm?code=')).status).toBe(404);
      expect((await browser()('POST', '/mail/confirm?code=wrong')).status).toBe(404);
      expect((await call<Account>('GET', '/me')).data.emailConfirmed).toBe(false);
      const code = /code=([\w-]+)/.exec(mails()[0].textContent)![1];
      expect((await browser()('POST', `/mail/confirm?code=${code}`)).status).toBe(200);
      expect((await call<Account>('GET', '/me')).data.emailConfirmed).toBe(true);

      // One alert an hour however many write in, and never a customer's name.
      await enquire(2);
      await enquire(3);
      expect(mails().slice(1)).toMatchObject([{ subject: 'You have a new enquiry' }]);
      expect(JSON.stringify(mails())).not.toContain('Anu');
      // A phone that can be reached makes the email needless.
      await db().collection('users').updateOne({}, { $unset: { enquiryMailedAt: 1 } });
      await call('POST', '/push', { endpoint: 'https://fcm.googleapis.com/fcm/send/abc' });
      send.mockClear();
      await enquire(4);
      expect(send).toHaveBeenCalledTimes(1);
      expect(String(send.mock.calls[0][0])).toContain('fcm.googleapis.com');
    } finally {
      delete process.env.BREVO_API_KEY;
      delete process.env.EMAIL_FROM;
    }
  });

  it('escapes a business name in emails, and stops writing to people who left', async () => {
    const { mailEveryone } = await import('./mail.js');
    const call = browser();
    await call('POST', '/auth/signup', { email: 'a@shop.in', password: 'long-enough-1', businessName: '<img src=x> & Co' });
    await importCsv(call, [`Asha,${phone(1)},fb,${day(1)},new`]);
    const account = { emailConfirmed: true, seenOn: '2026-12-20' };
    await db().collection('users').updateOne({}, { $set: account });
    Object.assign(process.env, { BREVO_API_KEY: 'k', EMAIL_FROM: 'LeadScore <hi@x.in>', APP_URL: 'https://x.in' });
    const send = vi.fn<typeof fetch>(async () => new Response('{}', { status: 201 }));
    vi.stubGlobal('fetch', send);
    try {
      expect(await mailEveryone(new Date(2027, 0, 5, 9))).toBe(0);
      expect(await mailEveryone(new Date(2027, 0, 2, 9))).toBe(1);
      const { htmlContent } = JSON.parse(send.mock.calls[0][1]!.body as string);
      expect(htmlContent).toContain('&lt;img src=x&gt; &amp; Co');
      expect(htmlContent).not.toContain('<img');
    } finally {
      delete process.env.BREVO_API_KEY;
      delete process.env.EMAIL_FROM;
    }
  });

  it('keeps a sale marked in the app when the Sheet’s own column changes later', async () => {
    const call = await signedUp();
    await importCsv(call, [`Asha,${phone(1)},fb,${day(1)},new`, `Ravi,${phone(2)},fb,${day(1)},new`]);
    const { people } = (await call<{ people: LeadView[] }>('GET', '/people')).data;
    const asha = people.find((p) => p.name === 'Asha')!;
    await call('POST', `/people/${asha.id}/outcome`, { type: 'bought', amount: 500 });
    await importCsv(call, [`Asha,${phone(1)},fb,${day(1)},contacted`, `Ravi,${phone(2)},fb,${day(1)},won`]);
    expect((await call<ResultsView>('GET', '/results')).data).toMatchObject({ sales: 2, saleValue: 500 });
  });

  it('shows a new enquiry even after the day’s goal is met', async () => {
    const call = await signedUp();
    await call('PATCH', '/me', { dailyGoal: 5 });
    await importCsv(call, [1, 2, 3, 4, 5, 6, 7].map((i) => `P${i},${phone(i)},fb,${day(0)},new`));
    for (const { id } of (await today(call)).people) await call('POST', `/people/${id}/contact`, { via: 'call' });
    expect((await today(call)).people).toEqual([]);
    const { formCode } = (await call<{ formCode: string }>('PUT', '/form', { on: true })).data;
    await browser()('POST', `/form/${formCode}`, { name: 'Anu', phone: phone(9) });
    expect(await today(call)).toMatchObject({ people: [{ name: 'Anu' }], moreReady: 2 });
  });

  describe('fake or wrong numbers', () => {
    const person = async (call: Client) => (await call<{ people: LeadView[] }>('GET', '/people')).data.people[0];
    const markJunk = async (call: Client) => call('POST', `/people/${(await person(call)).id}/outcome`, { type: 'junk' });

    it('stay closed when a list, the form or a later row brings the number back', async () => {
      const call = await signedUp();
      await importCsv(call, [`Asha,${phone(1)},justdial,${day(9)},new`]);
      expect((await markJunk(call)).data).toMatchObject({ status: 'junk', state: 'done', closedAt: null });
      for (const status of ['new', 'contacted', 'not interested']) {
        await importCsv(call, [`Asha,${phone(1)},justdial,${day(0)},${status}`]);
        expect(await person(call)).toMatchObject({ status: 'junk', state: 'done' });
      }
      const { formCode } = (await call<{ formCode: string }>('PUT', '/form', { on: true })).data;
      expect((await browser()('POST', `/form/${formCode}`, { name: 'Asha', phone: phone(1), note: 'Call me' })).status).toBe(200);
      expect(await person(call)).toMatchObject({ status: 'junk', note: 'Call me' });
      expect((await call<{ title: string }>('GET', '/push/message')).data.title).toBe('Nobody to contact right now');
      expect((await today(call)).people).toEqual([]);
    });
    it('can be corrected in the app or the Sheet, and a sale always wins', async () => {
      const call = await signedUp();
      await importCsv(call, [`Asha,${phone(1)},justdial,${day(9)},Wrong number`]);
      expect(await person(call)).toMatchObject({ status: 'junk', note: '' });
      await importCsv(call, [`Asha,${phone(1)},justdial,${day(9)},contacted`]);
      expect(await person(call)).toMatchObject({ status: 'contacted', state: 'ready' });
      await markJunk(call);
      await call('POST', `/people/${(await person(call)).id}/undo`, {});
      expect((await person(call)).state).toBe('ready');
      await markJunk(call);
      await call('POST', `/people/${(await person(call)).id}/outcome`, { type: 'reopen' });
      expect((await today(call)).people).toHaveLength(1);
      await markJunk(call);
      await importCsv(call, [`Asha,${phone(1)},justdial,${day(9)},won`]);
      expect(await person(call)).toMatchObject({ status: 'won', state: 'done' });
    });
    it('do not use up the plan from a list, and come back from an export as they were', async () => {
      const call = await signedUp();
      const summary = (await importCsv(call, [`Asha,${phone(1)},justdial,${day(9)},fake`, `Asha,${phone(1)},justdial,${day(1)},new`])).data;
      expect(summary).toMatchObject({ added: 0, history: 1 });
      expect((await call<string>('GET', '/people/export')).data).toContain('fake or wrong number');
      const other = await signedUp('b@shop.in');
      await importCsv(other, [`Asha,${phone(1)},justdial,${day(1)},fake or wrong number`]);
      expect((await person(other)).status).toBe('junk');
      expect((await call<ResultsView>('GET', '/results')).data).toMatchObject({ sales: 0, sources: [{ source: 'justdial', total: 1, bought: 0, junk: 1 }] });
    });
  });

  it('compares what each source cost with that month’s enquiries, for its own business only', async () => {
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const last = new Date(now.getFullYear(), now.getMonth(), 0);
    const lastMonth = `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, '0')}`;
    const lastDay = last.toLocaleDateString('en-GB');
    const [call, other] = [await signedUp(), await signedUp('b@shop.in')];
    await importCsv(call, [
      `A,${phone(1)},justdial,${day(0)},won`, `B,${phone(2)},justdial,${day(0)},fake`, `C,${phone(3)},justdial,${day(0)},new`,
      `D,${phone(4)},justdial,${lastDay},won`, `E,${phone(5)},my shop.fair,${day(0)},new`, `F,${phone(6)},justdial,,won`,
    ]);
    const put = (body: object) => call<CostsView>('PUT', '/costs', body);
    expect((await put({ month, source: 'Justdial', amount: 3000 })).data.sources[0]).toEqual({ source: 'justdial', total: 3, bought: 1, junk: 1, spent: 3000 });
    expect((await put({ month, source: 'my shop.fair', amount: 100 })).status).toBe(200);
    expect((await put({ month, source: 'google', amount: 50 })).data.sources).toContainEqual({ source: 'google', total: 0, bought: 0, junk: 0, spent: 50 });
    expect((await call<CostsView>('GET', `/costs?month=${lastMonth}`)).data.sources).toEqual([{ source: 'justdial', total: 1, bought: 1, junk: 0, spent: 0 }]);
    expect((await other<CostsView>('GET', `/costs?month=${month}`)).data.sources).toEqual([]);
    expect((await put({ month, source: 'google', amount: 0 })).data.sources.map((s) => s.source)).not.toContain('google');

    for (const bad of [
      { amount: -1 }, { amount: '' }, { amount: null }, { amount: 2e9 }, { source: 'nowhere' }, { source: { $ne: 1 } },
      { month: '2026-13' }, { month: '2099-01' }, { month: '' },
    ]) expect((await put({ month, source: 'justdial', amount: 5, ...bad })).status).toBe(400);
    expect((await call('GET', '/costs')).status).toBe(400);
    expect((await browser()('GET', `/costs?month=${month}`)).status).toBe(401);
    await call('POST', '/me/delete', { password: 'long-enough-1' });
    expect(await db().collection('costs').countDocuments()).toBe(0);
  });

  it('keeps people who use it signed in, and only them', async () => {
    const call = await signedUp();
    const sessions = db().collection('sessions');
    const left = async () => ((await sessions.findOne({}))!.expiresAt.getTime() - Date.now()) / 864e5;
    await sessions.updateOne({}, { $set: { expiresAt: new Date(Date.now() + 5 * 864e5) } });
    await call('GET', '/me');
    expect(await left()).toBeGreaterThan(29);
    await sessions.updateOne({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await call('GET', '/me')).data).toBeNull();
    expect(await left()).toBeLessThan(0);
  });

  describe('sales', () => {
    const setUp = async () => {
      const call = await signedUp();
      await importCsv(call, [`Asha,${phone(1)},fb,${day(1)},new`]);
      const { id } = (await today(call)).people[0];
      const { formCode } = (await call<{ formCode: string }>('PUT', '/form', { on: true })).data;
      return {
        call, id,
        mark: async (body: object) => (await call<LeadView>('POST', `/people/${id}/outcome`, body)).data,
        undo: () => call('POST', `/people/${id}/undo`, {}),
        enquireAgain: () => browser()('POST', `/form/${formCode}`, { name: 'Asha', phone: phone(1) }),
        results: async () => { const { contacted, sales, saleValue } = (await call<ResultsView>('GET', '/results')).data; return [contacted, sales, saleValue]; },
      };
    };
    it('all count when someone buys again, whatever happens after', async () => {
      const { call, id, mark, undo, enquireAgain, results } = await setUp();
      await call('POST', `/people/${id}/contact`, { via: 'call' });
      await mark({ type: 'bought', amount: 50000 });
      await enquireAgain();
      expect(await results()).toEqual([1, 1, 50000]);
      await mark({ type: 'bought', amount: 2000 });
      expect(await results()).toEqual([1, 2, 52000]);
      await undo();
      expect(await results()).toEqual([1, 1, 50000]);
      await mark({ type: 'not_interested' });
      expect(await results()).toEqual([1, 1, 50000]);
      await enquireAgain();
      await mark({ type: 'bought', amount: 499.5 });
      await mark({ type: 'later', days: 5 });
      expect(await results()).toEqual([1, 2, 50499.5]);
    });
    it('can be corrected', async () => {
      const { mark, undo, results } = await setUp();
      await mark({ type: 'bought', amount: 500 });
      await mark({ type: 'bought', amount: 5000 });
      expect(await results()).toEqual([0, 1, 5000]);
      await mark({ type: 'not_interested' });
      expect(await results()).toEqual([0, 0, 0]);
      await undo();
      expect(await results()).toEqual([0, 1, 5000]);
      await mark({ type: 'reopen' });
      expect(await results()).toEqual([0, 0, 0]);
    });
    it('from before every sale was kept still count, and are added to', async () => {
      const { call, mark, enquireAgain, results } = await setUp();
      const old = { status: 'won', state: 'done', closedAt: new Date(), saleAmount: 700 };
      await db().collection('leads').updateOne({}, { $set: old, $unset: { sales: 1 } });
      expect(await results()).toEqual([0, 1, 700]);
      await enquireAgain();
      await mark({ type: 'bought', amount: 300 });
      expect(await results()).toEqual([0, 2, 1000]);
      expect((await call<string>('GET', '/people/export')).data).toContain(',bought,,1000,');
      const lastMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 0);
      await db().collection('leads').updateOne({}, { $set: { 'sales.0.at': lastMonth } });
      expect(await results()).toEqual([0, 1, 300]);
    });
  });

  it('counts opening the chat again on one day as one try', async () => {
    const call = await signedUp();
    await call('POST', '/people', { name: 'Asha', phone: phone(1) });
    const { id } = (await today(call)).people[0];
    let last: LeadView | undefined;
    for (let i = 0; i < 4; i++) last = (await call<LeadView>('POST', `/people/${id}/contact`, { via: 'whatsapp' })).data;
    expect(last).toMatchObject({ state: 'waiting', attempts: 1 });
    await call('POST', `/people/${id}/outcome`, { type: 'later', days: 30 });
    expect((await call<LeadView>('POST', `/people/${id}/contact`, { via: 'call' })).data).toMatchObject({ planned: true, attempts: 0 });
    await db().collection('leads').updateOne({}, { $set: { lastContactedAt: new Date(Date.now() - 864e5) } });
    expect((await call<LeadView>('POST', `/people/${id}/contact`, { via: 'call' })).data.attempts).toBe(1);
  });

  it('saves sales in a list even after the plan has ended', async () => {
    const call = await signedUp();
    await importCsv(call, [`Asha,${phone(1)},fb,${day(1)},new`]);
    await db().collection('users').updateMany({}, { $set: { trialEndsAt: new Date(Date.now() - 1000) } });
    const { status, data } = await importCsv(call, [`Asha,${phone(1)},fb,${day(1)},won`, `Biju,${phone(2)},fb,${day(1)},new`]);
    expect([status, data]).toEqual([200, expect.objectContaining({ added: 0, updated: 1, overLimit: 1, blocked: expect.stringContaining('trial ended') })]);
    expect((await call<ResultsView>('GET', '/results')).data.sales).toBe(1);
  });
  it('keeps sample people when a list is refused', async () => {
    const call = await signedUp();
    await call('POST', '/people/sample', {});
    await db().collection('users').updateMany({}, { $set: { trialEndsAt: new Date(Date.now() - 1000) } });
    expect((await importCsv(call, [`Biju,${phone(2)},fb,${day(1)},new`])).status).toBe(402);
    expect((await today(call)).people.length).toBeGreaterThan(0);
  });
  it('counts people once when the same list is sent twice at once', async () => {
    const call = await signedUp();
    const rows = Array.from({ length: 30 }, (_, i) => `P${i},${phone(i)},fb,${day(1)},new`);
    const results = await Promise.all([importCsv(call, rows), importCsv(call, rows), importCsv(call, rows)]);
    expect(results.reduce((sum, r) => sum + r.data.added, 0)).toBe(30);
    expect((await call<Account>('GET', '/me')).data.usedThisMonth).toBe(30);
  });
  it('imports a list whatever its sources are called', async () => {
    const call = await signedUp();
    expect((await importCsv(call, [`Asha,${phone(1)},constructor!,${day(1)},new`])).data).toMatchObject({ added: 1 });
  });

  it('shows more people however far past the goal the day is', async () => {
    const call = await signedUp();
    await call('PATCH', '/me', { dailyGoal: 5 });
    await importCsv(call, Array.from({ length: 40 }, (_, i) => `P${i},${phone(i)},fb,${day(3)},new`));
    await db().collection('leads').updateMany({ name: { $regex: /^P1?\d$/ } }, { $set: { state: 'done', status: 'lost', lastContactedAt: new Date() } });
    const { done, goal, people } = await today(call);
    expect([done, goal, people.length]).toEqual([20, 5, 0]);
    // What the page asks for.
    expect((await call<TodayView>('GET', `/today?extra=${done - goal + 10}`)).data.people).toHaveLength(10);
  });

  it('gives a place back when someone from the form is fake, once', async () => {
    const call = await signedUp();
    const { formCode } = (await call<{ formCode: string }>('PUT', '/form', { on: true })).data;
    await browser()('POST', `/form/${formCode}`, { name: 'Spam', phone: phone(1) });
    await call('POST', '/people', { name: 'Real', phone: phone(2) });
    const used = async () => (await call<Account>('GET', '/me')).data.usedThisMonth;
    const ids = Object.fromEntries((await today(call)).people.map((p) => [p.name, p.id]));
    const mark = (name: string, type: string) => call('POST', `/people/${ids[name]}/outcome`, { type });
    expect(await used()).toBe(2);
    await Promise.all([mark('Spam', 'junk'), mark('Spam', 'junk'), mark('Spam', 'junk')]);
    expect(await used()).toBe(1);
    await call('POST', `/people/${ids.Spam}/undo`, {});
    expect(await used()).toBe(2);
    await mark('Spam', 'junk');
    await mark('Spam', 'reopen');
    expect(await used()).toBe(2);
    // Someone the owner added stays counted, or marking people fake would make the plan endless.
    await mark('Real', 'junk');
    expect(await used()).toBe(2);
  });
  it('can still undo an answer that was sent twice', async () => {
    const call = await signedUp();
    await call('POST', '/people', { name: 'Asha', phone: phone(1) });
    const { id } = (await today(call)).people[0];
    for (const answer of [{ type: 'junk' }, { type: 'not_interested' }, { type: 'bought', amount: 500 }]) {
      await call('POST', `/people/${id}/outcome`, answer);
      await call('POST', `/people/${id}/outcome`, answer);
      expect((await call<LeadView>('POST', `/people/${id}/undo`, {})).data.state).toBe('ready');
    }
  });
  it('closes the form of a paused account', async () => {
    const call = await signedUp();
    const { formCode } = (await call<{ formCode: string }>('PUT', '/form', { on: true })).data;
    await db().collection('users').updateOne({}, { $set: { pausedAt: new Date() } });
    expect((await browser()('GET', `/form/${formCode}`)).status).toBe(404);
    expect((await browser()('POST', `/form/${formCode}`, { name: 'Anu', phone: phone(1) })).status).toBe(404);
  });
  it('finds a number typed with +91 or 0 in front, even half of it', async () => {
    const call = await signedUp();
    await call('POST', '/people', { name: 'Asha', phone: '98470 12345' });
    for (const q of ['+91 98470', '098470', '91 98470 1', '919847012345', '0091 98470', '98470', '12345']) {
      expect([q, (await call<{ total: number }>('GET', `/people?q=${encodeURIComponent(q)}`)).data.total]).toEqual([q, 1]);
    }
  });
  it('refuses the email name in a reset password, and lets them choose again', async () => {
    await signedUp('ravikumar@shop.in');
    Object.assign(process.env, { RESEND_API_KEY: 'k', EMAIL_FROM: 'a@b.c', APP_URL: 'https://x.in' });
    const mail = vi.fn<typeof fetch>(async () => new Response('{}'));
    vi.stubGlobal('fetch', mail);
    await browser()('POST', '/auth/forgot', { email: 'ravikumar@shop.in' });
    const token = /token=([\w-]+)/.exec(JSON.parse(mail.mock.calls[0][1]!.body as string).text)![1];
    expect((await browser()('POST', '/auth/reset', { token, password: 'ravikumar1' })).status).toBe(400);
    expect((await browser()('POST', '/auth/reset', { token, password: 'blue sofa 42' })).status).toBe(200);
  });
  it('brings an export back with its amounts, names and notes', async () => {
    const call = await signedUp();
    await call('POST', '/people', { name: '-Asha', phone: phone(1), note: 'Blue sofa\nCall after 6' });
    const { id } = (await today(call)).people[0];
    await call('POST', `/people/${id}/outcome`, { type: 'bought', amount: 499.5 });
    const file = (await call<string>('GET', '/people/export')).data.replace('\uFEFF', '');
    const other = await signedUp('b@shop.in');
    await other('POST', '/import', { csv: file, mapping: { ...MAPPING, created_at: 'enquiry date', note: 'note', order_value: 'sale amount' } });
    expect((await other<{ people: LeadView[] }>('GET', '/people')).data.people[0])
      .toMatchObject({ name: '-Asha', note: 'Blue sofa\nCall after 6', status: 'won', saleAmount: 499.5 });
  });
  it('says so in Settings when a Sheet column goes missing', async () => {
    const call = await signedUp();
    let sheet = csv([`Asha,${phone(1)},fb,${day(1)},new`]);
    vi.stubGlobal('fetch', async () => new Response(sheet));
    await call('PUT', '/sheet', { url: 'https://docs.google.com/spreadsheets/d/ABC/edit', mapping: MAPPING });
    sheet = sheet.replace(',status', ',outcome').replace(',new', ',converted');
    await call('POST', '/sheet/sync');
    expect((await call<ResultsView>('GET', '/results')).data.sales).toBe(1);
    sheet = sheet.replace(',outcome', ',kya hua');
    expect((await call('POST', '/sheet/sync')).status).toBe(200);
    expect((await call<Account>('GET', '/me')).data.sheet!.error).toContain('Result');
  });
  it('does not wait for ever for Razorpay', async () => {
    const call = await signedUp();
    Object.assign(process.env, { RAZORPAY_KEY_ID: 'k', RAZORPAY_KEY_SECRET: 's' });
    try {
      const ask = vi.fn<typeof fetch>(async () => { throw new DOMException('Timed out', 'TimeoutError'); });
      vi.stubGlobal('fetch', ask);
      expect((await call('POST', '/billing/order', { plan: 'starter' })).status).toBe(502);
      expect(ask.mock.calls[0][1]!.signal).toBeInstanceOf(AbortSignal);
    } finally {
      delete process.env.RAZORPAY_KEY_ID;
      delete process.env.RAZORPAY_KEY_SECRET;
    }
  });

  describe('Meta ads', () => {
    const secret = 'meta-secret';
    const asha = { id: '55', name: 'Asha Sofas', access_token: 'page-token' };
    const allowed = ['leads_retrieval', 'pages_manage_metadata', 'pages_show_list', 'pages_read_engagement', 'pages_manage_ads'];
    let lead: () => Response;
    let subscribe: () => Response;
    let subscribed: () => Response;
    let forms: () => Response;
    let listed: object[];
    let granted: { user_id?: string; scopes: string[]; granular_scopes?: object[] };
    let calls: string[];
    beforeEach(() => {
      Object.assign(process.env, { META_APP_ID: '1', META_APP_SECRET: secret, META_VERIFY_TOKEN: 'verify-me' });
      calls = [];
      listed = [asha];
      granted = { user_id: '700', scopes: allowed };
      subscribe = () => Response.json({ success: true });
      subscribed = () => Response.json({ data: [{ id: '1' }] });
      forms = () => Response.json({ data: [{ id: '8', status: 'ACTIVE' }, { id: '9', status: 'ARCHIVED' }] });
      lead = () => Response.json({
        platform: 'ig',
        field_data: [
          { name: 'full_name', values: ['Asha Nair'] }, { name: 'phone_number', values: ['+919847000001'] },
          { name: 'email', values: ['a@b.in'] }, { name: 'which_sofa?', values: ['Blue'] },
          { name: 'budget', values: ['20000'] },
        ],
      });
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        const { pathname } = new URL(url);
        calls.push(`${init?.method} ${pathname}`);
        if (pathname.endsWith('/oauth/access_token')) return Response.json({ access_token: 'user-token' });
        if (pathname.endsWith('/me/accounts')) return Response.json({ data: listed });
        if (pathname.endsWith('/debug_token')) return Response.json({ data: granted });
        if (pathname.endsWith('/subscribed_apps')) return init?.method === 'GET' ? subscribed() : subscribe();
        if (pathname.endsWith('/55/leadgen_forms')) return forms();
        if (pathname.endsWith('/55')) return Response.json(asha);
        if (pathname.endsWith('/act99')) return Response.json({ error: { message: 'Not a Page' } }, { status: 400 });
        return lead();
      });
    });
    async function connect(call: Client) {
      const start = await app.request('/api/meta/connect', { headers: { cookie: await cookieOf(call), host: 'localhost' } });
      const state = new URL(start.headers.get('location')!).searchParams.get('state')!;
      const cookie = `${await cookieOf(call)}; ${start.headers.get('set-cookie')!.split(';')[0]}`;
      const back = (query: string) => app.request(`/api/meta/callback?${query}`, { headers: { cookie, host: 'localhost' } });
      return { state, back };
    }
    const cookies = new Map<Client, string>();
    async function cookieOf(call: Client) {
      if (!cookies.has(call)) {
        const res = await app.request('/api/auth/login', {
          method: 'POST', body: JSON.stringify({ email: (await call<Account>('GET', '/me')).data.email, password: 'long-enough-1' }),
        });
        cookies.set(call, res.headers.get('set-cookie')!.split(';')[0]);
      }
      return cookies.get(call)!;
    }
    async function connected(call: Client) {
      const { state, back } = await connect(call);
      expect((await back(`code=x&state=${state}`)).headers.get('location')).toBe('/settings?meta=connected#ads');
    }
    const deliver = (id: string, signWith = secret, page = '55') => {
      const body = JSON.stringify({ object: 'page', entry: [{ changes: [{ field: 'leadgen', value: { leadgen_id: id, page_id: page } }] }] });
      return browser()('POST', '/meta/webhook', body, { 'x-hub-signature-256': `sha256=${createHmac('sha256', signWith).update(body).digest('hex')}` });
    };
    const page = async (call: Client) => (await call<MetaView>('GET', '/meta')).data.pages[0];

    it('adds each ad lead once, with its answers, to the right business', async () => {
      const [call, other] = [await signedUp(), await signedUp('b@shop.in')];
      await connected(call);
      expect(JSON.stringify(await db().collection('metaPages').findOne({}))).not.toContain('page-token');
      expect((await deliver('901')).status).toBe(200);
      const [person] = (await today(call)).people;
      expect(person).toMatchObject({ name: 'Asha Nair', source: 'ig', note: 'Which sofa? Blue\nBudget: 20000' });
      await call('POST', `/people/${person.id}/outcome`, { type: 'not_interested' });
      expect((await deliver('901')).status).toBe(200);
      expect((await today(call)).people).toEqual([]);
      expect((await today(other)).empty).toBe(true);
      expect((await deliver('902', secret, '77')).status).toBe(200);
    });
    it('adds a lead once when Meta sends it several times at the same moment', async () => {
      const call = await signedUp();
      await connected(call);
      await call('POST', '/people', { name: 'Asha', phone: '9847000001' });
      const answers = (await Promise.all(Array.from({ length: 5 }, () => deliver('901')))).map(({ status }) => status);
      expect(answers).toContain(200);
      // A copy that came too early is asked for again, in case the first one fails.
      expect(answers.every((status) => status === 200 || status === 500)).toBe(true);
      expect((await deliver('901')).status).toBe(200);
      const { people } = await today(call);
      expect(people).toHaveLength(1);
      expect(people[0].note.match(/Which sofa/g)).toHaveLength(1);
    });
    it('finds a ticked Page that Facebook leaves out of its list', async () => {
      const call = await signedUp();
      listed = [];
      granted = { scopes: allowed, granular_scopes: [{ scope: 'pages_show_list', target_ids: ['55'] }, { scope: 'leads_retrieval', target_ids: ['act99', '55'] }] };
      await connected(call);
      expect(await page(call)).toMatchObject({ id: '55', name: 'Asha Sofas' });
    });
    it('says how many lead forms the Page has, and looks again when there are none', async () => {
      const call = await signedUp();
      forms = () => Response.json({ data: [{ id: '9', status: 'ARCHIVED' }] });
      await connected(call);
      expect((await page(call)).forms).toBe(0);
      forms = () => Response.json({ data: [{ id: '8', status: 'ACTIVE' }, { id: '9', status: 'ARCHIVED' }] });
      expect((await page(call)).forms).toBe(1);
      const looks = () => calls.filter((made) => made.endsWith('/leadgen_forms')).length;
      const before = looks();
      expect((await page(call)).forms).toBe(1);
      await today(call);
      expect(looks()).toBe(before);
    });
    it('still connects, and warns of nothing, when Facebook will not show the forms', async () => {
      const call = await signedUp();
      forms = () => Response.json({ error: { message: 'Requires pages_manage_ads', code: 200 } }, { status: 403 });
      await connected(call);
      expect(await page(call)).toMatchObject({ forms: null, error: null });
      forms = () => Response.json({ data: [{ id: '9', status: 'ARCHIVED' }], paging: { next: 'https://more' } });
      expect((await page(call)).forms).toBeNull();
    });
    it('still opens Settings and runs the daily check when the app secret has changed', async () => {
      const call = await signedUp();
      forms = () => Response.json({ data: [] });
      await connected(call);
      process.env.META_APP_SECRET = 'another-secret';
      expect(await page(call)).toMatchObject({ forms: 0 });
      expect((await browser()('GET', '/cron/remind')).status).toBe(200);
    });
    it('counts the lead forms again each day', async () => {
      const call = await signedUp();
      await connected(call);
      forms = () => Response.json({ data: [] });
      await browser()('GET', '/cron/remind');
      expect(await db().collection('metaPages').findOne({})).toMatchObject({ forms: 0, error: null });
      forms = () => Response.json({ error: { message: 'Busy' } }, { status: 500 });
      await db().collection('metaPages').updateOne({}, { $set: { forms: 2 }, $unset: { checkedAt: '' } });
      await browser()('GET', '/cron/remind');
      expect(await db().collection('metaPages').findOne({})).toMatchObject({ forms: 2, error: null });
    });
    it('says why no Page was connected', async () => {
      const call = await signedUp();
      const tryIt = async () => {
        const { state, back } = await connect(call);
        return (await back(`code=x&state=${state}`)).headers.get('location');
      };
      subscribe = () => Response.json({ error: { message: 'No' } }, { status: 403 });
      expect(await tryIt()).toBe('/settings?meta=refused#ads');
      listed = [];
      expect(await tryIt()).toBe('/settings?meta=none#ads');
      granted = { scopes: ['pages_show_list'] };
      expect(await tryIt()).toBe('/settings?meta=permissions#ads');
      expect((await call<MetaView>('GET', '/meta')).data.pages).toEqual([]);
    });
    it('refuses forged leads and logins', async () => {
      const call = await signedUp();
      const { back } = await connect(call);
      expect((await back('code=x&state=wrong')).headers.get('location')).toContain('meta=failed');
      expect((await call<MetaView>('GET', '/meta')).data.pages).toEqual([]);
      const again = await connect(call);
      expect((await again.back(`error=access_denied&state=${again.state}`)).headers.get('location')).toContain('meta=cancelled');
      expect((await deliver('901', 'wrong')).status).toBe(401);
      expect((await browser()('GET', '/meta/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42')).data).toBe(42);
      expect((await browser()('GET', '/meta/webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=42')).status).toBe(403);
      delete process.env.META_APP_SECRET;
      expect((await deliver('901', '')).status).toBe(401);
      expect((await call<MetaView>('GET', '/meta')).data.available).toBe(false);
      expect((await call<Account>('GET', '/me')).data.adsReady).toBe(false);
    });
    it('asks Meta to try again after a hiccup, and explains lasting problems', async () => {
      const call = await signedUp();
      await connected(call);
      const working = lead;
      lead = () => new Response('{}', { status: 503 });
      expect((await deliver('901')).status).toBe(500);
      lead = working;
      expect((await deliver('901')).status).toBe(200);
      expect((await today(call)).people).toHaveLength(1);
      lead = () => Response.json({ error: { code: 190, message: 'expired' } }, { status: 400 });
      expect((await deliver('902')).status).toBe(200);
      expect((await page(call)).error).toContain('Connect again');
      lead = () => Response.json({ field_data: [{ name: 'full_name', values: ['No Phone'] }] });
      await deliver('903');
      expect((await page(call)).error).toContain('phone number');
      lead = () => Response.json({ field_data: [{ name: 'phone_number', values: ['9847000009'] }] });
      await db().collection('users').updateOne({}, { $set: { trialEndsAt: new Date(0) } });
      await deliver('904');
      expect((await page(call)).error).toContain('waiting in Meta');
    });
    it('says so when LeadScore is removed on Facebook', async () => {
      const call = await signedUp();
      const removed = (userId: string, issuedAt: number, signWith = secret) => {
        const payload = Buffer.from(JSON.stringify({ algorithm: 'HMAC-SHA256', user_id: userId, issued_at: issuedAt })).toString('base64url');
        const signature = createHmac('sha256', signWith).update(payload).digest('base64url');
        return app.request('/api/meta/deauthorize', {
          method: 'POST', body: new URLSearchParams({ signed_request: `${signature}.${payload}` }), headers: { origin: 'https://www.facebook.com' },
        });
      };
      const now = () => Math.floor(Date.now() / 1000);
      const problem = async () => (await call<TodayView>('GET', '/today')).data.adsProblem;
      await connected(call);
      expect((await removed('700', now(), 'wrong')).status).toBe(400);
      expect((await app.request('/api/meta/deauthorize', { method: 'POST' })).status).toBe(400);
      expect((await removed('701', now())).status).toBe(200);
      expect((await removed('700', now() - 60)).status).toBe(200);
      expect((await page(call)).error).toBeNull();
      expect(await problem()).toBeNull();
      expect((await removed('700', now())).status).toBe(200);
      expect((await page(call)).error).toContain('removed on Facebook');
      expect(await problem()).toContain('Connect again');
      expect((await db().collection('metaPages').findOne({}))!.token).toBe('');
      await connected(call);
      expect(await problem()).toBeNull();
    });
    it('checks each Page once a day, and keeps its last lead when connected again', async () => {
      const call = await signedUp();
      await connected(call);
      await deliver('901');
      const check = async () => {
        await db().collection('metaPages').updateMany({}, { $unset: { checkedAt: '' } });
        await browser()('GET', '/cron/remind');
        return (await page(call)).error;
      };
      expect(await check()).toBeNull();
      const asked = calls.length;
      await browser()('GET', '/cron/remind');
      expect(calls).toHaveLength(asked);
      subscribed = () => new Response('{}', { status: 503 });
      expect(await check()).toBeNull();
      subscribed = () => Response.json({ error: { code: 4, message: 'Too many calls' } }, { status: 400 });
      expect(await check()).toBeNull();
      subscribed = () => Response.json({ error: { code: 190, message: 'Password changed' } }, { status: 400 });
      expect(await check()).toContain('Connect again');
      await connected(call);
      expect(await page(call)).toMatchObject({ error: null, lastLeadAt: expect.any(String) });
      subscribed = () => Response.json({ data: [] });
      expect(await check()).toContain('Connect again');
    });
    it('forgets the Page on disconnect and when the account is deleted', async () => {
      const call = await signedUp();
      await connected(call);
      expect((await call<MetaView>('DELETE', '/meta')).data.pages).toEqual([]);
      expect(calls.at(-1)).toMatch(/^DELETE .*\/55\/subscribed_apps$/);
      await connected(call);
      await call('POST', '/me/delete', { password: 'long-enough-1' });
      expect(await db().collection('metaPages').countDocuments()).toBe(0);
    });
  });

  describe('payments', () => {
    const secret = 'hook';
    let payment: Record<string, unknown>;
    let notes: Record<string, string>;
    let ordered: number;
    beforeEach(() => {
      Object.assign(process.env, { RAZORPAY_KEY_ID: 'rzp_test', RAZORPAY_KEY_SECRET: 's', RAZORPAY_WEBHOOK_SECRET: secret });
      payment = { status: 'captured', currency: 'INR', amount: 49900, order_id: 'order_1' };
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        if (url.endsWith('/orders')) {
          const body = JSON.parse(init!.body as string);
          notes = body.notes;
          ordered = body.amount;
          return Response.json({ id: 'order_1', amount: body.amount });
        }
        return Response.json(url.includes('/orders/') ? { notes, amount: ordered } : payment);
      });
    });
    const hook = (body: string, signature = createHmac('sha256', secret).update(body).digest('hex')) =>
      browser()('POST', '/billing/webhook', body, { 'x-razorpay-signature': signature });
    const captured = (id: string) => JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id } } } });

    const daysLeft = async (call: Awaited<ReturnType<typeof signedUp>>) =>
      Math.round((Date.parse((await call<Account>('GET', '/me')).data.periodEndsAt!) - Date.now()) / 864e5);

    it('counts a payment once when browser and webhook both report it, and renewals add up', async () => {
      const call = await signedUp();
      await call('POST', '/billing/order', { plan: 'starter' });
      const both = await Promise.all([call('POST', '/billing/verify', { paymentId: 'pay_1' }), hook(captured('pay_1'))]);
      expect(both.map((r) => r.status)).toEqual([200, 200]);
      expect(await daysLeft(call)).toBe(30);
      await hook(captured('pay_2'));
      expect(await daysLeft(call)).toBe(60);
      expect(await db().collection('payments').countDocuments()).toBe(2);
    });
    it('sells a year, and keeps the time left when the plan changes', async () => {
      const call = await signedUp();
      const buy = async (id: string, plan: string, period: string, rupees: number) => {
        expect((await call<{ amount: number }>('POST', '/billing/order', { plan, period })).data.amount).toBe(rupees * 100);
        payment.amount = rupees * 100;
        expect((await call<Account>('POST', '/billing/verify', { paymentId: id })).data.plan).toBe(plan);
      };
      await buy('pay_1', 'starter', 'year', 4999);
      expect(await daysLeft(call)).toBe(365);
      await buy('pay_2', 'growth', 'month', 999);
      expect(await daysLeft(call)).toBe(Math.round(30 + 365 * (499 / 999)));
      const before = await daysLeft(call);
      await buy('pay_3', 'starter', 'month', 499);
      expect(await daysLeft(call)).toBe(before + 30);
    });
    it('accepts an order made at the old price while prices changed', async () => {
      const call = await signedUp();
      await call('POST', '/billing/order', { plan: 'starter' });
      delete notes.period;
      ordered = payment.amount = 199900;
      expect((await call('POST', '/billing/verify', { paymentId: 'pay_1' })).status).toBe(200);
      expect(await daysLeft(call)).toBe(30);
    });
    it('refuses forged webhooks, wrong amounts and other people’s payments', async () => {
      const call = await signedUp();
      const other = await signedUp('b@shop.in');
      expect((await call('POST', '/billing/order', { plan: 'pro' })).status).toBe(400);
      await call('POST', '/billing/order', { plan: 'growth', period: 'year' });
      expect((await hook(captured('pay_1'), 'ab'.repeat(32))).status).toBe(401);
      expect((await call('POST', '/billing/verify', { paymentId: 'pay_1' })).status).toBe(400);
      payment.amount = 999900;
      expect((await other('POST', '/billing/verify', { paymentId: 'pay_1' })).status).toBe(403);
      expect((await call('POST', '/billing/verify', { paymentId: '../orders' })).status).toBe(400);
      expect((await call<Account>('GET', '/me')).data.plan).toBe('free');
    });
  });

  describe('admin', () => {
    async function withAdmin() {
      const boss = await signedUp('boss@shop.in');
      await db().collection('users').updateOne({ email: 'boss@shop.in' }, { $set: { isAdmin: true } });
      const call = await signedUp();
      const id = async (email: string) => (await db().collection('users').findOne({ email }))!._id.toHexString();
      const target = await id('a@shop.in');
      return { boss, call, id, at: (what: string) => `/admin/accounts/${target}/${what}` };
    }
    const signIn = () => browser()<{ error?: string }>('POST', '/auth/login', { email: 'a@shop.in', password: 'long-enough-1' });

    it('changes a plan and records it, for admins only', async () => {
      const { boss, call, id, at } = await withAdmin();
      const change = { plan: 'growth', durationDays: 90, note: 'Pilot customer' };
      for (const [method, path] of [['POST', at('plan')], ['POST', at('pause')], ['POST', at('password')], ['POST', at('delete')], ['GET', '/admin/accounts'], ['GET', '/admin/payments'], ['GET', '/admin/actions']]) {
        expect((await call(method, path, method === 'POST' ? { ...change, paused: true, email: 'a@shop.in' } : undefined)).status).toBe(404);
      }
      expect((await boss('POST', at('plan'), { ...change, durationDays: 0 })).status).toBe(400);
      expect((await boss('POST', at('plan'), { ...change, plan: 'gold' })).status).toBe(400);
      expect((await boss('POST', at('plan'), change)).status).toBe(200);
      expect((await call<Account>('GET', '/me')).data.plan).toBe('growth');
      expect((await boss<{ what: string }[]>('GET', '/admin/actions')).data).toMatchObject([
        { what: expect.stringMatching(/^Gave Business until /), note: 'Pilot customer', adminEmail: 'boss@shop.in' },
      ]);
      expect((await boss('POST', `/admin/accounts/${await id('boss@shop.in')}/pause`, { paused: true })).status).toBe(404);
    });

    it('lists shops and payments, without anyone on their lists', async () => {
      const { boss, call, id } = await withAdmin();
      await call('POST', '/people', { name: 'Secret Person', phone: '9847000001' });
      const userId = new ObjectId(await id('a@shop.in'));
      const paid = (_id: string, createdAt: Date) => ({ _id: _id as never, userId, plan: 'starter', amountPaise: 49900, createdAt });
      await db().collection('payments').insertMany([paid('pay_new', new Date()), paid('pay_old', new Date('2025-01-05'))]);
      const shops = (await boss<unknown[]>('GET', '/admin/accounts')).data;
      expect(shops).toMatchObject([{ email: 'a@shop.in', paidTotal: 998, usedThisMonth: 1, limit: 100, paused: false }]);
      expect(JSON.stringify(shops)).not.toMatch(/Secret|passwordHash/);
      expect((await boss('GET', '/admin/payments')).data).toMatchObject({
        thisMonth: 499, payments: [{ id: 'pay_new', shop: 'Shop', plan: 'Shop', amount: 499 }, { id: 'pay_old' }],
      });
    });

    it('pauses an account at once, and lets it back with everything kept', async () => {
      const { boss, call, at } = await withAdmin();
      await call('POST', '/people', { name: 'Anu', phone: '9847000001' });
      expect((await boss('POST', at('pause'), { paused: true, note: 'Asked by owner' })).status).toBe(200);
      expect((await call('GET', '/me')).data).toBeNull();
      expect((await call('GET', '/today')).status).toBe(401);
      const refused = await signIn();
      expect(refused.status).toBe(403);
      expect(refused.data.error).toContain('paused');
      await boss('POST', at('pause'), { paused: false });
      expect((await signIn()).status).toBe(200);
      expect(await db().collection('leads').countDocuments()).toBe(1);
      expect((await boss<{ what: string }[]>('GET', '/admin/actions')).data.map(({ what }) => what)).toEqual(['Let them sign in again', 'Paused the account']);
    });

    it('sends a password link to the customer, never to the admin', async () => {
      const { boss, at } = await withAdmin();
      expect((await boss('POST', at('password'), {})).status).toBe(500);
      Object.assign(process.env, { BREVO_API_KEY: 'k', EMAIL_FROM: 'LeadScore <x@shop.in>', APP_URL: 'https://x.in' });
      const sent: string[] = [];
      vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => { sent.push(JSON.parse(init.body as string).to[0].email); return Response.json({}); });
      const reply = await boss('POST', at('password'), {});
      expect(reply).toEqual({ status: 200, data: {} });
      expect(sent).toEqual(['a@shop.in']);
    });

    it('deletes an account only when its email is typed, and keeps the payment record', async () => {
      const { boss, call, id, at } = await withAdmin();
      await call('POST', '/people', { name: 'Anu', phone: '9847000001' });
      await db().collection('payments').insertOne({ _id: 'pay_1' as never, userId: new ObjectId(await id('a@shop.in')), plan: 'starter', amountPaise: 49900, createdAt: new Date() });
      expect((await boss('POST', at('delete'), { email: 'boss@shop.in' })).status).toBe(400);
      expect((await boss('POST', at('delete'), { email: 'A@shop.in ' })).status).toBe(200);
      expect((await signIn()).status).toBe(401);
      expect(await db().collection('leads').countDocuments()).toBe(0);
      expect((await boss('GET', '/admin/payments')).data).toMatchObject({ payments: [{ shop: 'A deleted account', email: '' }] });
      expect((await boss('GET', '/admin/actions')).data).toMatchObject([{ what: 'Deleted the account', businessName: 'A deleted account' }]);
    });
  });
});
