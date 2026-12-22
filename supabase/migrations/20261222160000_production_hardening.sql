/*
  # Production hardening

  Run this BEFORE deploying the matching app version: the app writes the new
  `leads` columns.

  1. Access
     - Customers can no longer insert or delete `subscriptions` rows. The UPDATE
       policy was removed earlier, but a free user could still delete their row
       and insert one with plan = 'pro'.
     - Customers can no longer insert or delete `workspaces`. A second workspace
       had no subscription row, and so no trial window. Signup creates the
       workspace through handle_new_user, and account deletion cascades.
     - Customers can no longer choose `leads.created_at`. Back-dating it kept
       rows out of the monthly count.

  2. Payments
     - `payments`: one row per Razorpay payment, so a payment counts once.
     - `activate_paid_plan`: records the payment and sets the plan together.
       Only service_role may call it.

  3. Plan expiry
     - Paid plans stop accepting new leads 3 days after `current_period_end`.
       Existing leads stay readable, workable and exportable.
     - Plans that have already lapsed get 7 days from this migration.

  4. Leads
     - `imported_status`: the status as it was in the file or Sheet, so a sync can
       tell a change made in the Sheet from one made in the app.
     - `score_reason`: one line on why the lead is ranked where it is.
*/

-- ============================================================
-- 1. ACCESS
-- ============================================================
DROP POLICY IF EXISTS "insert_own_subscriptions" ON public.subscriptions;
DROP POLICY IF EXISTS "delete_own_subscriptions" ON public.subscriptions;
REVOKE INSERT, DELETE ON TABLE public.subscriptions FROM anon, authenticated;

DROP POLICY IF EXISTS "insert_own_workspaces" ON public.workspaces;
DROP POLICY IF EXISTS "delete_own_workspaces" ON public.workspaces;
REVOKE INSERT, DELETE ON TABLE public.workspaces FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.pin_lead_created_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.created_at := now();
    ELSE
      NEW.created_at := OLD.created_at;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.pin_lead_created_at() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS pin_lead_created_at ON public.leads;
CREATE TRIGGER pin_lead_created_at
  BEFORE INSERT OR UPDATE ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.pin_lead_created_at();

-- ============================================================
-- 2. PAYMENTS
-- ============================================================
CREATE TABLE IF NOT EXISTS public.payments (
  payment_id text PRIMARY KEY,
  workspace_id uuid REFERENCES public.workspaces(id) ON DELETE SET NULL,
  plan text NOT NULL,
  amount_paise integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- No policies: only service_role, which bypasses RLS, touches this table.
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.payments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.payments TO service_role;

CREATE INDEX IF NOT EXISTS idx_payments_workspace ON public.payments (workspace_id);

-- Payments that activated a plan before this table existed are already spent.
INSERT INTO public.payments (payment_id, workspace_id, plan)
SELECT razorpay_subscription_id, workspace_id, plan
FROM public.subscriptions
WHERE razorpay_subscription_id IS NOT NULL
ON CONFLICT (payment_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.activate_paid_plan(
  p_payment_id text,
  p_workspace_id uuid,
  p_plan text,
  p_amount_paise integer
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  recorded_workspace uuid;
  period_end timestamptz;
BEGIN
  IF p_plan NOT IN ('starter', 'growth', 'pro') THEN
    RAISE EXCEPTION 'Unknown paid plan: %', p_plan;
  END IF;

  INSERT INTO payments (payment_id, workspace_id, plan, amount_paise)
  VALUES (p_payment_id, p_workspace_id, p_plan, p_amount_paise)
  ON CONFLICT (payment_id) DO NOTHING;

  -- The browser and the webhook both report each payment. Whichever arrives
  -- second changes nothing.
  IF NOT FOUND THEN
    SELECT p.workspace_id INTO recorded_workspace FROM payments p WHERE p.payment_id = p_payment_id;
    IF recorded_workspace IS DISTINCT FROM p_workspace_id THEN
      RAISE EXCEPTION 'This payment has already been used';
    END IF;
    SELECT s.current_period_end INTO period_end
    FROM subscriptions s WHERE s.workspace_id = p_workspace_id LIMIT 1;
    RETURN period_end;
  END IF;

  UPDATE subscriptions s
  SET
    -- Renewing the same plan early adds to the time left instead of losing it.
    current_period_end = CASE
      WHEN s.plan = p_plan AND s.current_period_end > now()
        THEN s.current_period_end + interval '30 days'
      ELSE now() + interval '30 days'
    END,
    plan = p_plan,
    status = 'active',
    plan_source = 'razorpay',
    razorpay_subscription_id = p_payment_id,
    updated_at = now()
  WHERE s.workspace_id = p_workspace_id
  RETURNING s.current_period_end INTO period_end;

  IF NOT FOUND THEN
    period_end := now() + interval '30 days';
    INSERT INTO subscriptions
      (workspace_id, plan, status, current_period_end, plan_source, razorpay_subscription_id)
    VALUES (p_workspace_id, p_plan, 'active', period_end, 'razorpay', p_payment_id);
  END IF;

  RETURN period_end;
END;
$$;

REVOKE ALL ON FUNCTION public.activate_paid_plan(text, uuid, text, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.activate_paid_plan(text, uuid, text, integer) TO service_role;

-- ============================================================
-- 3. PLAN EXPIRY
-- ============================================================
UPDATE public.subscriptions
SET current_period_end = now() + interval '7 days'
WHERE plan <> 'free' AND current_period_end < now() + interval '7 days';

-- Same as 20260917093000 plus the paid-plan check. The 3-day grace is mirrored
-- by RENEWAL_GRACE_DAYS in src/lib/trial.ts.
CREATE OR REPLACE FUNCTION public.enforce_monthly_lead_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target record;
  sub_plan text;
  sub_trial_ends timestamptz;
  sub_period_ends timestamptz;
  used integer;
  lim integer;
BEGIN
  FOR target IN SELECT DISTINCT workspace_id FROM new_leads LOOP
    sub_plan := NULL;
    sub_trial_ends := NULL;
    sub_period_ends := NULL;

    SELECT s.plan, s.trial_ends_at, s.current_period_end
      INTO sub_plan, sub_trial_ends, sub_period_ends
    FROM subscriptions s
    WHERE s.workspace_id = target.workspace_id
      AND s.status = 'active'
    LIMIT 1;

    -- No active subscription means no paid entitlement, so fall back to free.
    sub_plan := COALESCE(sub_plan, 'free');

    -- A NULL window means the row predates trials; do not lock those out.
    IF sub_plan = 'free' AND sub_trial_ends IS NOT NULL AND sub_trial_ends < now() THEN
      RAISE EXCEPTION
        'Your free trial ended on %. Upgrade your plan to add more leads.',
        to_char(sub_trial_ends, 'DD Mon YYYY')
        USING ERRCODE = 'check_violation';
    END IF;

    IF sub_plan <> 'free' AND sub_period_ends IS NOT NULL
       AND sub_period_ends + interval '3 days' < now() THEN
      RAISE EXCEPTION
        'Your plan ended on %. Renew it to add more leads.',
        to_char(sub_period_ends, 'DD Mon YYYY')
        USING ERRCODE = 'check_violation';
    END IF;

    SELECT pl.monthly_lead_limit INTO lim
    FROM plan_limits pl
    WHERE pl.plan = sub_plan;

    lim := COALESCE(lim, (SELECT monthly_lead_limit FROM plan_limits WHERE plan = 'free'));

    SELECT COUNT(*) INTO used
    FROM leads
    WHERE workspace_id = target.workspace_id
      AND created_at >= date_trunc('month', now());

    IF used > lim THEN
      RAISE EXCEPTION
        'Monthly lead limit exceeded: % of % leads for this plan. Upgrade to add more.',
        used, lim
        USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;

  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enforce_monthly_lead_limit() FROM PUBLIC, anon, authenticated;

-- ============================================================
-- 4. LEADS
-- ============================================================
ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS imported_status text,
  ADD COLUMN IF NOT EXISTS score_reason text;

-- Past results are read newest first across a workspace's uploads.
CREATE INDEX IF NOT EXISTS idx_leads_workspace_outcomes
  ON public.leads (workspace_id, created_at_lead DESC)
  WHERE status IN ('won', 'lost', 'no_response');
