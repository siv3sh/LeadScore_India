/*
  # Stop customers creating or deleting their own subscription

  20260917123500 removed the owner UPDATE policy so a customer could not change
  their own plan, but the original INSERT and DELETE policies were left in place.
  A signed-in user could delete their free row and insert one with plan = 'pro'.

  The app never needs either: handle_new_user (SECURITY DEFINER) creates the row,
  razorpay-verify uses service_role, admins only UPDATE, and deleting a workspace
  still removes its subscription through ON DELETE CASCADE.
*/

DROP POLICY IF EXISTS "insert_own_subscriptions" ON public.subscriptions;
DROP POLICY IF EXISTS "delete_own_subscriptions" ON public.subscriptions;

REVOKE INSERT, DELETE ON TABLE public.subscriptions FROM anon, authenticated;
