import { useState } from 'react';
import { Notice } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { COMPANY } from '@/lib/company';
import { formatTrialEnd, getPaidPlanState, getTrialState } from '@/lib/trial';
import { getPlan, PERIOD_DAYS, PLANS_FOR_SALE, timeKept, yearSaving, type Account, type BillingPeriod, type PlanType } from '@/types';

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

const days = (count: number) => `${count} ${count === 1 ? 'day' : 'days'}`;

export default function Plans() {
  const { account, setAccount } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paid, setPaid] = useState(false);
  if (!account) return null;

  const current = getPlan(account.plan);
  const trial = getTrialState(account);
  const { endsAt, ended } = getPaidPlanState(account);
  const daysLeft = endsAt && !ended ? Math.floor((endsAt.getTime() - Date.now()) / 86400000) : 0;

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

  async function buy(planId: PlanType, period: BillingPeriod) {
    setBusy(planId + period);
    setError(null);
    setPaid(false);
    try {
      const [Razorpay, order] = await Promise.all([
        loadRazorpay(),
        api<{ orderId: string; keyId: string; amount: number }>('/billing/order', { method: 'POST', body: { plan: planId, period } }),
      ]);
      new Razorpay({
        key: order.keyId,
        order_id: order.orderId,
        amount: order.amount,
        currency: 'INR',
        name: 'LeadScore',
        description: `${getPlan(planId).name} plan for ${PERIOD_DAYS[period]} days`,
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
      {daysLeft > 0 && current.yearPrice !== null && <p>Renewing {current.name} adds to the time you have left.</p>}
      {current.price > 0 && current.yearPrice === null && (
        <p>{current.name} is no longer sold. To keep it after it ends, email <a href={`mailto:${COMPANY.supportEmail}`} className="link">{COMPANY.supportEmail}</a>.</p>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      {paid && <Notice tone="success">Payment received. Your {current.name} plan is active.</Notice>}
      <ul className="divide-y divide-line border-y border-line">
        {PLANS_FOR_SALE.map((plan) => (
          <li key={plan.id} className="py-5">
            <p className="text-lg font-bold">{plan.name}{plan.id === current.id && ', your plan'}</p>
            <p className="text-base text-slate-700">{plan.lead_limit.toLocaleString('en-IN')} new people a month</p>
            {daysLeft > 0 && plan.id !== current.id && (
              <p className="mt-1 text-base text-slate-700">
                Starts at once. Your {days(daysLeft)} left on {current.name} become {days(Math.floor(daysLeft * timeKept(current.id, plan.id)))} on {plan.name}, added to what you buy.
              </p>
            )}
            <div className="mt-3 grid grid-cols-2 gap-2">
              {([['month', '30 days', plan.price], ['year', '1 year', plan.yearPrice]] as const).map(([period, label, price]) => (
                <button
                  key={period} onClick={() => void buy(plan.id, period)} disabled={busy !== null}
                  className={`${period === 'month' ? 'btn-primary' : 'btn-secondary'} flex-col !gap-0 !px-2 py-2`}
                >
                  <span className="text-lg font-bold">₹{price.toLocaleString('en-IN')}</span>
                  <span>{busy === plan.id + period ? 'Opening…' : `for ${label}`}</span>
                </button>
              ))}
            </div>
            <p className="mt-2 text-base text-slate-700">A year saves ₹{yearSaving(plan).toLocaleString('en-IN')} against paying 12 times.</p>
          </li>
        ))}
      </ul>
      <p className="text-base text-slate-700">Nothing renews by itself. Past results you add do not count towards the limit.</p>
    </div>
  );
}
