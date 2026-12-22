import { createClient } from 'npm:@supabase/supabase-js@2.57.4';
import { PaymentError, PLAN_AMOUNTS, razorpayRequest, resolveRazorpayKeys } from '../_shared/razorpay.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    // The anon key is public, so identity has to come from a real user token.
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!token) return json({ error: 'Missing authorization header' }, 401);

    const anon = createClient(SUPABASE_URL, ANON_KEY);
    const { data: userData, error: userError } = await anon.auth.getUser(token);
    if (userError || !userData.user) return json({ error: 'Invalid or expired session' }, 401);

    const { plan_id, workspace_id } = await req.json();
    if (!plan_id || !workspace_id) return json({ error: 'Missing required fields' }, 400);

    // Priced here, never from the request, so nobody can order a ₹1 Pro plan.
    const amount = PLAN_AMOUNTS[plan_id];
    if (!amount) return json({ error: 'That plan cannot be bought' }, 400);

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const { data: workspace } = await admin
      .from('workspaces')
      .select('id, name')
      .eq('id', workspace_id)
      .eq('user_id', userData.user.id)
      .maybeSingle();
    if (!workspace) return json({ error: 'Workspace not found for this account' }, 403);

    const keys = await resolveRazorpayKeys(admin, (name) => Deno.env.get(name));
    // These notes are what decides the plan and account when the payment lands.
    const order = await razorpayRequest(keys, 'orders', {
      amount,
      currency: 'INR',
      receipt: `ls_${workspace_id.slice(0, 8)}_${Date.now()}`,
      notes: { plan_id, workspace_id, workspace_name: workspace.name },
    });

    return json(
      {
        order_id: order.id,
        key_id: keys.keyId,
        amount: order.amount,
        currency: order.currency,
      },
      200
    );
  } catch (err) {
    if (err instanceof PaymentError) return json({ error: err.message }, err.status);
    console.error('razorpay-checkout failed:', err instanceof Error ? err.message : err);
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
});
