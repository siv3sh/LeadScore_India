import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  activateFromPayment,
  isValidWebhookSignature,
  PLAN_AMOUNTS,
  resolveRazorpayKeys,
} from '../../supabase/functions/_shared/razorpay';
import { PLANS } from '@/types';

const KEYS = { keyId: 'key', keySecret: 'secret' };

let payment: Record<string, unknown>;
let order: Record<string, unknown>;
let requests: string[];
const rpc = vi.fn();

beforeEach(() => {
  payment = { status: 'captured', currency: 'INR', amount: 199900, order_id: 'order_1' };
  order = { notes: { plan_id: 'starter', workspace_id: 'w1' } };
  requests = [];
  rpc.mockReset().mockResolvedValue({ data: null, error: null });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = url.replace('https://api.razorpay.com/v1/', '');
    requests.push(`${init.method} ${path}`);
    if (path.endsWith('/capture')) return Response.json({ ...payment, status: 'captured' });
    return Response.json(path.startsWith('orders/') ? order : payment);
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('plan prices', () => {
  it('charges what the pricing page shows', () => {
    const shown = PLANS.filter((p) => p.price > 0).map((p) => [p.id, p.price * 100]);
    expect(Object.fromEntries(shown)).toEqual(PLAN_AMOUNTS);
  });
});

describe('activateFromPayment', () => {
  const activate = (id = 'pay_1', workspace?: string) =>
    activateFromPayment({ rpc }, KEYS, id, workspace);

  it('activates the plan and workspace named on the order', async () => {
    expect(await activate('pay_1', 'w1')).toEqual({ plan: 'starter', workspaceId: 'w1' });
    expect(rpc).toHaveBeenCalledWith('activate_paid_plan', {
      p_payment_id: 'pay_1',
      p_workspace_id: 'w1',
      p_plan: 'starter',
      p_amount_paise: 199900,
    });
  });

  it('captures a payment that is only authorized', async () => {
    payment.status = 'authorized';
    await activate();
    expect(requests).toContain('POST payments/pay_1/capture');
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a Starter payment on a Pro order', () => (order.notes = { plan_id: 'pro', workspace_id: 'w1' })],
    ['a failed payment', () => (payment.status = 'failed')],
    ['another currency', () => (payment.currency = 'USD')],
    ['a payment with no order', () => (payment.order_id = null)],
    ['an order from another product', () => (order.notes = {})],
  ])('refuses %s', async (_name, change) => {
    change();
    await expect(activate()).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses to use another account's payment", async () => {
    await expect(activate('pay_1', 'w2')).rejects.toThrow('another account');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('refuses a payment id that would change the request path', async () => {
    await expect(activate('../orders')).rejects.toThrow('Invalid payment reference');
    expect(requests).toEqual([]);
  });

  it('reports a database failure rather than claiming success', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'down' } });
    await expect(activate()).rejects.toThrow('Plan activation failed');
  });
});

describe('isValidWebhookSignature', () => {
  const body = '{"event":"payment.captured"}';
  async function sign(text: string, secret = 's3cret'): Promise<string> {
    const bytes = (value: string) => new TextEncoder().encode(value);
    const algorithm = { name: 'HMAC', hash: 'SHA-256' };
    const key = await crypto.subtle.importKey('raw', bytes(secret), algorithm, false, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes(text)));
    return [...mac].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  it('accepts only a signature made with our secret over this body', async () => {
    expect(await isValidWebhookSignature(body, await sign(body), 's3cret')).toBe(true);
    expect(await isValidWebhookSignature(`${body} `, await sign(body), 's3cret')).toBe(false);
    expect(await isValidWebhookSignature(body, await sign(body, 'other'), 's3cret')).toBe(false);
    expect(await isValidWebhookSignature(body, 'nonsense', 's3cret')).toBe(false);
  });

  it('rejects everything when no secret is configured', async () => {
    expect(await isValidWebhookSignature(body, await sign(body, 'x'), '')).toBe(false);
  });
});

describe('resolveRazorpayKeys', () => {
  it('uses function secrets first, then the vault', async () => {
    const env = { RAZORPAY_KEY_ID: 'a', RAZORPAY_KEY_SECRET: 'b' } as Record<string, string>;
    expect(await resolveRazorpayKeys({ rpc }, (n) => env[n])).toEqual({ keyId: 'a', keySecret: 'b' });
    rpc.mockResolvedValue({ data: [{ key_id: 'v', key_secret: 'w' }], error: null });
    expect(await resolveRazorpayKeys({ rpc }, () => undefined)).toEqual({ keyId: 'v', keySecret: 'w' });
    rpc.mockResolvedValue({ data: null, error: null });
    await expect(resolveRazorpayKeys({ rpc }, () => undefined)).rejects.toThrow('not set up');
  });
});
