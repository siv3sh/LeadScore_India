import { useState } from 'react';
import { Notice } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { COMPANY } from '@/lib/company';
import { formatTrialEnd, getPaidPlanState, getTrialState } from '@/lib/trial';
import { getPlan, PLANS, type Account, type PlanType } from '@/types';

type RazorpayConstructor = new (options: Record<string, unknown>) => { open: () => void };

/** Loaded on the first payment, so nobody else downloads it. */
function loadRazorpay(): Promise<RazorpayConstructor> {
  const ready = () => (window as unknown as { Razorpay?: RazorpayConstructor }).Razorpay;
  return new Promise((resolve, reject) => {
    const existing = ready();
    if (existing) return resolve(existing);
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => {
      const loaded = ready();
      if (loaded) resolve(loaded);
      else reject(new Error('The payment window could not open. Please try again.'));
    };
    script.onerror = () => reject(new Error('The payment window could not load. Check your internet and try again.'));
    document.body.appendChild(script);
  });
}

export default function Plans() {
  const { account, setAccount } = useAuth();
  const [busy, setBusy] = useState<PlanType | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paid, setPaid] = useState(false);
  if (!account) return null;

  const current = getPlan(account.plan);
  const trial = getTrialState(account);
  const { endsAt, ended } = getPaidPlanState(account);

  async function confirm(paymentId: string) {
    try {
      setAccount(await api<Account>('/billing/verify', { method: 'POST', body: { paymentId } }));
      setPaid(true);
    } catch (err) {
      // The money may already have left their account, so give them something to quote.
      setError(
        `${errorText(err)} Do not pay again. If your plan is not active in a few minutes, email ${COMPANY.supportEmail} with payment ID ${paymentId}.`
      );
    } finally {
      setBusy(null);
    }
  }

  async function buy(planId: PlanType) {
    setBusy(planId);
    setError(null);
    setPaid(false);
    try {
      const [Razorpay, order] = await Promise.all([
        loadRazorpay(),
        api<{ orderId: string; keyId: string; amount: number }>('/billing/order', { method: 'POST', body: { plan: planId } }),
      ]);
      new Razorpay({
        key: order.keyId,
        order_id: order.orderId,
        amount: order.amount,
        currency: 'INR',
        name: 'LeadScore',
        description: `${getPlan(planId).name} plan for 30 days`,
        prefill: { name: account!.businessName, email: account!.email },
        theme: { color: '#2563EB' },
        handler: (response: { razorpay_payment_id: string }) => void confirm(response.razorpay_payment_id),
        modal: { ondismiss: () => setBusy(null) },
      }).open();
    } catch (err) {
      setError(errorText(err));
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <p>
        {current.name}
        {trial.active && trial.endsAt && `, until ${formatTrialEnd(trial.endsAt)}`}
        {trial.expired && trial.endsAt && `, ended ${formatTrialEnd(trial.endsAt)}`}
        {endsAt && `, ${ended ? 'ended' : 'until'} ${formatTrialEnd(endsAt)}`}
        {'. '}
        {account.usedThisMonth.toLocaleString('en-IN')} of {current.lead_limit.toLocaleString('en-IN')} new people added this month.
      </p>
      {endsAt && !ended && (
        <p>Renewing {current.name} adds 30 days to the time you have left. A different plan starts at once, and the time left on {current.name} is not carried over.</p>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      {paid && <Notice tone="success">Payment received. Your {current.name} plan is active.</Notice>}
      <ul className="divide-y divide-line border-y border-line">
        {PLANS.filter((plan) => plan.price > 0).map((plan) => (
          <li key={plan.id} className="py-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-semibold">
                {plan.name}, ₹{plan.price.toLocaleString('en-IN')} for 30 days
              </p>
              <p className="text-base text-slate-700">{plan.lead_limit.toLocaleString('en-IN')} new people a month</p>
            </div>
            <button onClick={() => void buy(plan.id)} disabled={busy !== null} className={plan.id === current.id ? 'btn-secondary' : 'btn-primary'}>
              {busy === plan.id ? 'Opening…' : plan.id === current.id ? 'Renew' : 'Choose'}
            </button>
          </li>
        ))}
      </ul>
      <p className="text-base text-slate-700">Nothing renews by itself. Past results you add do not count towards the limit.</p>
    </div>
  );
}
