import { createClient } from 'npm:@supabase/supabase-js@2.57.4';
import {
  activateFromPayment,
  isValidWebhookSignature,
  PaymentError,
  resolveRazorpayKeys,
} from '../_shared/razorpay.ts';

/**
 * Razorpay calls this after a payment, so a plan still activates when the
 * customer closes the page before razorpay-verify runs.
 *
 * Set RAZORPAY_WEBHOOK_SECRET to the secret entered in the Razorpay dashboard,
 * and subscribe to payment.captured.
 */
function reply(message: string, status: number): Response {
  return new Response(JSON.stringify({ message }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return reply('Method not allowed', 405);

  const rawBody = await req.text();
  const valid = await isValidWebhookSignature(
    rawBody,
    req.headers.get('x-razorpay-signature') ?? '',
    Deno.env.get('RAZORPAY_WEBHOOK_SECRET') ?? ''
  );
  if (!valid) return reply('Invalid signature', 401);

  try {
    const event = JSON.parse(rawBody);
    if (event.event !== 'payment.captured') return reply('Ignored', 200);

    const admin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );
    const keys = await resolveRazorpayKeys(admin, (name) => Deno.env.get(name));
    await activateFromPayment(admin, keys, String(event.payload?.payment?.entity?.id ?? ''));
    return reply('Activated', 200);
  } catch (err) {
    // A 4xx is final (another product's payment, say), so accept it. Anything
    // else returns 500, which makes Razorpay try again later.
    const status = err instanceof PaymentError ? err.status : 500;
    console.error('Webhook not applied:', err instanceof Error ? err.message : err);
    return status < 500 ? reply('Not applicable', 200) : reply('Temporary failure', 500);
  }
});
