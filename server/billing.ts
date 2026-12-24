import { createHmac, timingSafeEqual } from 'node:crypto';
import { getPlan, PLANS } from '../src/types/index.js';
import { payments, users, type UserDoc } from './db.js';
import { objectId, UserError } from './input.js';

const PLAN_DAYS = 30;

function razorpayKeys() {
  const id = process.env.RAZORPAY_KEY_ID;
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!id || !secret) throw new UserError('Payments are not set up yet. Please contact support.', 500);
  return { id, secret };
}

async function razorpay(path: string, body?: unknown): Promise<Record<string, unknown>> {
  const { id, secret } = razorpayKeys();
  const response = await fetch(`https://api.razorpay.com/v1/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    console.error('Razorpay request failed', path.split('/')[0], response.status, await response.text());
    throw new UserError('Razorpay could not confirm this payment. Please try again.', 502);
  }
  return response.json();
}

/** In paise. Null for anything that cannot be bought. */
function priceOf(planId: string): number | null {
  const plan = PLANS.find((p) => p.id === planId);
  return plan && plan.price > 0 ? plan.price * 100 : null;
}

export async function createOrder(user: UserDoc, planId: string) {
  // Priced here, never from the request, so nobody can order a ₹1 Pro plan.
  const amount = priceOf(planId);
  if (!amount) throw new UserError('That plan cannot be bought.');
  const order = await razorpay('orders', {
    amount,
    currency: 'INR',
    receipt: `ls_${user._id.toHexString().slice(-8)}_${Date.now()}`,
    // These notes decide the plan and account when the payment lands.
    notes: { plan_id: planId, user_id: user._id.toHexString() },
  });
  return { orderId: String(order.id), keyId: razorpayKeys().id, amount };
}

/**
 * Turns a payment into plan time. The plan and account come from the order our
 * checkout created, never from the caller, so a payment cannot be claimed for a
 * dearer plan or another account.
 */
export async function activateFromPayment(paymentId: string, expectedUser?: UserDoc): Promise<void> {
  // Goes into a URL path, so nothing but a payment id may pass.
  if (!/^pay_[A-Za-z0-9]+$/.test(paymentId)) throw new UserError('That payment reference is not valid.');
  let payment = await razorpay(`payments/${paymentId}`);
  const orderId = String(payment.order_id ?? '');
  const notForUs = 'This payment was not made for a LeadScore plan.';
  if (!/^order_[A-Za-z0-9]+$/.test(orderId)) throw new UserError(notForUs);

  const order = await razorpay(`orders/${orderId}`);
  const notes = (order.notes ?? {}) as { plan_id?: string; user_id?: string };
  const price = priceOf(notes.plan_id ?? '');
  if (!price || !notes.user_id) throw new UserError(notForUs);
  if (expectedUser && notes.user_id !== expectedUser._id.toHexString()) {
    throw new UserError('This payment belongs to another account.', 403);
  }
  if (payment.currency !== 'INR' || payment.amount !== price) {
    throw new UserError('The amount paid does not match the plan price.');
  }
  // An authorized payment is only a hold: Razorpay returns it unless captured.
  if (payment.status === 'authorized') {
    payment = await razorpay(`payments/${paymentId}/capture`, { amount: price, currency: 'INR' });
  }
  if (payment.status !== 'captured') throw new UserError('This payment is not complete yet.');

  const plan = getPlan(notes.plan_id as UserDoc['plan']).id;
  const userId = objectId(notes.user_id);
  const day = 86400000;
  // One update on one document: the browser and the webhook both report each
  // payment, and whichever arrives second matches nothing.
  await (await users()).updateOne({ _id: userId, appliedPayments: { $ne: paymentId } }, [
    {
      $set: {
        // Renewing the same plan early adds to the time left instead of losing it.
        periodEndsAt: {
          $cond: [
            { $and: [{ $eq: ['$plan', plan] }, { $gt: ['$periodEndsAt', '$$NOW'] }] },
            { $add: ['$periodEndsAt', PLAN_DAYS * day] },
            { $add: ['$$NOW', PLAN_DAYS * day] },
          ],
        },
        plan,
        planStatus: 'active',
        planSource: 'razorpay',
        appliedPayments: { $concatArrays: ['$appliedPayments', [paymentId]] },
      },
    },
  ]);
  await (await payments()).updateOne(
    { _id: paymentId },
    { $setOnInsert: { userId, plan, amountPaise: price, createdAt: new Date() } },
    { upsert: true }
  );
}

/** Razorpay calls this too, so a plan activates even if the customer closes the page. */
export async function handleWebhook(rawBody: string, signature: string): Promise<{ status: 200 | 401 | 500 }> {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  const expected = secret && createHmac('sha256', secret).update(rawBody).digest();
  const given = Buffer.from(signature, 'hex');
  if (!expected || given.length !== expected.length || !timingSafeEqual(given, expected)) return { status: 401 };
  try {
    const event = JSON.parse(rawBody);
    if (event.event === 'payment.captured') {
      await activateFromPayment(String(event.payload?.payment?.entity?.id ?? ''));
    }
    return { status: 200 };
  } catch (err) {
    console.error('Webhook not applied:', err instanceof Error ? err.message : err);
    // A 4xx is final (another product's payment, say), so accept it. Anything
    // else returns 500, which makes Razorpay try again later.
    return { status: err instanceof UserError && err.status < 500 ? 200 : 500 };
  }
}
