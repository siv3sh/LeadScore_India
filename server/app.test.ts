// Runs against a real MongoDB: TEST_MONGODB_URI=mongodb://localhost:27017 npm test
import { createHmac } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account, ImportSummary, LeadView, ResultsView, TodayView } from '../src/types/index.js';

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

  describe('payments', () => {
    const secret = 'hook';
    let payment: Record<string, unknown>;
    let notes: Record<string, string>;
    beforeEach(() => {
      Object.assign(process.env, { RAZORPAY_KEY_ID: 'rzp_test', RAZORPAY_KEY_SECRET: 's', RAZORPAY_WEBHOOK_SECRET: secret });
      payment = { status: 'captured', currency: 'INR', amount: 199900, order_id: 'order_1' };
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        if (url.endsWith('/orders')) {
          const body = JSON.parse(init!.body as string);
          notes = body.notes;
          return Response.json({ id: 'order_1', amount: body.amount });
        }
        return Response.json(url.includes('/orders/') ? { notes } : payment);
      });
    });
    const hook = (body: string, signature = createHmac('sha256', secret).update(body).digest('hex')) =>
      browser()('POST', '/billing/webhook', body, { 'x-razorpay-signature': signature });
    const captured = (id: string) => JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id } } } });

    it('counts a payment once when browser and webhook both report it, and renewals add up', async () => {
      const call = await signedUp();
      await call('POST', '/billing/order', { plan: 'starter' });
      const both = await Promise.all([call('POST', '/billing/verify', { paymentId: 'pay_1' }), hook(captured('pay_1'))]);
      expect(both.map((r) => r.status)).toEqual([200, 200]);
      const daysLeft = async () =>
        Math.round((Date.parse((await call<Account>('GET', '/me')).data.periodEndsAt!) - Date.now()) / 864e5);
      expect(await daysLeft()).toBe(30);
      await hook(captured('pay_2'));
      expect(await daysLeft()).toBe(60);
      expect(await db().collection('payments').countDocuments()).toBe(2);
    });
    it('refuses forged webhooks, wrong amounts and other people’s payments', async () => {
      const call = await signedUp();
      const other = await signedUp('b@shop.in');
      await call('POST', '/billing/order', { plan: 'pro' });
      expect((await hook(captured('pay_1'), 'ab'.repeat(32))).status).toBe(401);
      expect((await call('POST', '/billing/verify', { paymentId: 'pay_1' })).status).toBe(400);
      payment.amount = 699900;
      expect((await other('POST', '/billing/verify', { paymentId: 'pay_1' })).status).toBe(403);
      expect((await call('POST', '/billing/verify', { paymentId: '../orders' })).status).toBe(400);
      expect((await call<Account>('GET', '/me')).data.plan).toBe('free');
    });
  });

  it('lets an admin change a plan and records it', async () => {
    const admin = await signedUp('boss@shop.in');
    await db().collection('users').updateOne({ email: 'boss@shop.in' }, { $set: { isAdmin: true } });
    const call = await signedUp();
    const target = (await db().collection('users').findOne({ email: 'a@shop.in' }))!._id.toHexString();
    const change = { plan: 'growth', status: 'active', durationDays: 90, note: 'Pilot customer' };
    expect((await call('POST', `/admin/accounts/${target}/plan`, change)).status).toBe(404);
    expect((await admin('POST', `/admin/accounts/${target}/plan`, { ...change, note: '' })).status).toBe(400);
    expect((await admin('POST', `/admin/accounts/${target}/plan`, change)).status).toBe(200);
    expect((await call<Account>('GET', '/me')).data.plan).toBe('growth');
    expect((await admin<unknown[]>('GET', '/admin/actions')).data).toMatchObject([{ oldPlan: 'free', newPlan: 'growth' }]);
  });
});
