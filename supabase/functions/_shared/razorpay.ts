/**
 * Shared by the three Razorpay functions. Has no Deno or npm imports, so the
 * payment rules are covered by src/lib/razorpay.test.ts.
 */

// Amounts in paise. Must stay in sync with PLANS in src/types/index.ts.
export const PLAN_AMOUNTS: Record<string, number> = {
  starter: 199900,
  growth: 499900,
  pro: 699900,
};

export interface RazorpayKeys {
  keyId: string;
  keySecret: string;
}

/** The one method used here, so tests can pass a stand-in for the client. */
export interface RpcClient {
  rpc(
    name: string,
    args?: Record<string, unknown>
  ): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

export class PaymentError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

/** Prefer Edge Function secrets; fall back to vault via service_get_razorpay_keys(). */
export async function resolveRazorpayKeys(
  admin: RpcClient,
  env: (name: string) => string | undefined
): Promise<RazorpayKeys> {
  const envId = env('RAZORPAY_KEY_ID');
  const envSecret = env('RAZORPAY_KEY_SECRET');
  if (envId && envSecret) return { keyId: envId, keySecret: envSecret };

  const { data, error } = await admin.rpc('service_get_razorpay_keys');
  const row = (Array.isArray(data) ? data[0] : data) as
    | { key_id?: string; key_secret?: string }
    | null
    | undefined;
  if (error || !row?.key_id || !row.key_secret) {
    throw new PaymentError('Payments are not set up yet. Please contact support.', 500);
  }
  return { keyId: row.key_id, keySecret: row.key_secret };
}

export async function razorpayRequest(
  keys: RazorpayKeys,
  path: string,
  body?: unknown
): Promise<Record<string, unknown>> {
  const response = await fetch(`https://api.razorpay.com/v1/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: `Basic ${btoa(`${keys.keyId}:${keys.keySecret}`)}`,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    console.error('Razorpay request failed', path.split('/')[0], response.status, await response.text());
    throw new PaymentError('Razorpay could not confirm this payment. Please try again.', 502);
  }
  return await response.json();
}

/**
 * Activates the plan a payment was made for. The plan and workspace come from
 * the order our checkout created, never from the caller, so a payment cannot be
 * claimed for a dearer plan or another account.
 */
export async function activateFromPayment(
  admin: RpcClient,
  keys: RazorpayKeys,
  paymentId: string,
  expectedWorkspaceId?: string
): Promise<{ plan: string; workspaceId: string }> {
  // Goes into a URL path, so nothing but a payment id may pass.
  if (!/^pay_[A-Za-z0-9]+$/.test(paymentId)) throw new PaymentError('Invalid payment reference', 400);

  let payment = await razorpayRequest(keys, `payments/${paymentId}`);
  const orderId = String(payment.order_id ?? '');
  if (!/^order_[A-Za-z0-9]+$/.test(orderId)) {
    throw new PaymentError('This payment was not made for a LeadScore plan', 400);
  }

  const order = await razorpayRequest(keys, `orders/${orderId}`);
  const notes = (order.notes ?? {}) as { plan_id?: string; workspace_id?: string };
  const plan = notes.plan_id ?? '';
  const workspaceId = notes.workspace_id ?? '';
  const price = PLAN_AMOUNTS[plan];
  if (!price || !workspaceId) {
    throw new PaymentError('This payment was not made for a LeadScore plan', 400);
  }
  if (expectedWorkspaceId && workspaceId !== expectedWorkspaceId) {
    throw new PaymentError('This payment belongs to another account', 403);
  }
  if (payment.currency !== 'INR' || payment.amount !== price) {
    throw new PaymentError('The amount paid does not match the plan price', 400);
  }

  // An authorized payment is only a hold: Razorpay returns it unless captured.
  if (payment.status === 'authorized') {
    payment = await razorpayRequest(keys, `payments/${paymentId}/capture`, {
      amount: price,
      currency: 'INR',
    });
  }
  if (payment.status !== 'captured') {
    throw new PaymentError(`Payment is not complete (status: ${String(payment.status)})`, 400);
  }

  const { error } = await admin.rpc('activate_paid_plan', {
    p_payment_id: paymentId,
    p_workspace_id: workspaceId,
    p_plan: plan,
    p_amount_paise: price,
  });
  if (error) throw new PaymentError(`Plan activation failed: ${error.message}`, 500);

  return { plan, workspaceId };
}

/** Checks Razorpay's HMAC over the exact bytes it sent. */
export async function isValidWebhookSignature(
  rawBody: string,
  signature: string,
  secret: string
): Promise<boolean> {
  const bytes = signature.match(/^[0-9a-f]{64}$/i)
    ? Uint8Array.from(signature.match(/../g)!, (pair) => parseInt(pair, 16))
    : null;
  if (!bytes || !secret) return false;

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );
  return crypto.subtle.verify('HMAC', key, bytes, encoder.encode(rawBody));
}
