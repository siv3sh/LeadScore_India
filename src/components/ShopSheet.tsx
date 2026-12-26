import { useState, type ReactNode } from 'react';
import { Select } from '@/components/Select';
import { Notice, Sheet } from '@/components/ui';
import { admin, planProblem, type AdminShop } from '@/lib/adminApi';
import { errorText } from '@/lib/api';
import { formatINR, relativeDay } from '@/lib/display';
import { formatTrialEnd } from '@/lib/trial';
import { getPlan, PLANS } from '@/types';

const DAY_MS = 86400000;
const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const asInput = (date: Date) => date.toLocaleDateString('en-CA');
const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
const daysUntil = (value: string) => Math.round((new Date(`${value}T00:00`).getTime() - midnight(new Date()).getTime()) / DAY_MS);

type Panel = 'plan' | 'pause' | 'delete' | null;

/** Everything about one shop, and everything an admin can do for it. */
export function ShopSheet({ shop, onClose, onChanged }: { shop: AdminShop; onClose: () => void; onChanged: (message: string) => void }) {
  const [panel, setPanel] = useState<Panel>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const name = shop.businessName || shop.email;

  async function run(action: () => Promise<unknown>, done: () => void) {
    setBusy(true);
    setError(null);
    try {
      await action();
      done();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  const open = (next: Panel) => { setError(null); setSent(false); setPanel(next); };
  const back = <button type="button" onClick={() => open(null)} disabled={busy} className="btn-secondary">Back</button>;

  return (
    <Sheet title={name} onClose={() => { if (!busy) onClose(); }}>
      {panel === null && (
        <>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4 rounded-2xl bg-page p-4">
            <Fact label="Plan">{getPlan(shop.plan).name}{shop.planGiven && shop.plan !== 'free' && ', given by you'}{!shop.active && ', stopped'}</Fact>
            <Fact label={shop.endsAt && Date.parse(shop.endsAt) <= Date.now() ? 'Ended' : 'Ends'}>{shop.endsAt ? formatTrialEnd(new Date(shop.endsAt)) : 'No end date'}</Fact>
            <Fact label="Last opened">{shop.lastOpenedOn ? relativeDay(`${shop.lastOpenedOn}T00:00`) : 'Not known'}</Fact>
            <Fact label="Joined">{formatTrialEnd(new Date(shop.joinedAt))}</Fact>
            <Fact label="People added this month">{shop.usedThisMonth.toLocaleString('en-IN')} of {shop.limit.toLocaleString('en-IN')}</Fact>
            <Fact label="Paid so far">{formatINR(shop.paidTotal)}</Fact>
            <div className="col-span-full">
              <dt className="text-base text-slate-700">Email{!shop.emailConfirmed && ' (not confirmed)'}</dt>
              <dd className="font-semibold break-all"><a className="link" href={`mailto:${shop.email}`}>{shop.email}</a></dd>
            </div>
          </dl>
          {shop.paused && <div className="mt-4"><Notice tone="info">This account is paused. Nobody can sign in to it.</Notice></div>}
          {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
          {sent && <div className="mt-4"><Notice tone="success">Password link sent to {shop.email}.</Notice></div>}
          <div className="mt-5 grid gap-2.5">
            <button onClick={() => open('plan')} disabled={busy} className="btn-primary min-h-12">Change plan or end date</button>
            <button onClick={() => void run(() => admin.sendPasswordLink(shop.userId), () => setSent(true))} disabled={busy} className="btn-secondary min-h-12">
              Email them a password link
            </button>
            {shop.paused ? (
              <button onClick={() => void run(() => admin.setPaused(shop.userId, false), () => onChanged(`${name} can sign in again.`))} disabled={busy} className="btn-secondary min-h-12">
                Let them sign in again
              </button>
            ) : (
              <button onClick={() => open('pause')} disabled={busy} className="btn-secondary min-h-12">Pause account</button>
            )}
            <button onClick={() => open('delete')} disabled={busy} className="min-h-11 justify-self-center px-3 text-red-700 underline underline-offset-4">
              Delete account
            </button>
          </div>
        </>
      )}

      {panel === 'plan' && (
        <PlanForm
          shop={shop} busy={busy} error={error} back={back}
          onSave={(change) => {
            const problem = planProblem(change);
            if (problem) return setError(problem);
            void run(() => admin.changePlan(shop.userId, change), () => onChanged(`${name} now has ${getPlan(change.plan).name}.`));
          }}
        />
      )}

      {panel === 'pause' && (
        <Confirm
          label="Why? (optional)" error={error} busy={busy} back={back} action="Pause account"
          onSubmit={(note) => void run(() => admin.setPaused(shop.userId, true, note), () => onChanged(`${name} is paused.`))}
        >
          They are signed out and cannot sign in until you let them back. Their list is kept, and their plan keeps running.
        </Confirm>
      )}

      {panel === 'delete' && (
        <Confirm
          label={`Type ${shop.email} to confirm`} required danger error={error} busy={busy} back={back} action="Delete account"
          onSubmit={(email) => void run(() => admin.remove(shop.userId, email), () => onChanged(`${name} was deleted.`))}
        >
          This deletes the account and everyone on their list. It cannot be undone. Records of what they paid are kept.
        </Confirm>
      )}
    </Sheet>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-base text-slate-700">{label}</dt>
      <dd className="font-semibold">{children}</dd>
    </div>
  );
}

function Confirm({ label, action, required = false, danger = false, busy, error, back, onSubmit, children }: {
  label: string; action: string; required?: boolean; danger?: boolean; busy: boolean; error: string | null; back: ReactNode;
  onSubmit: (value: string) => void; children: ReactNode;
}) {
  const [value, setValue] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit(value.trim()); }} className="space-y-4">
      <p>{children}</p>
      <div>
        <label htmlFor="admin-confirm" className="field-label break-words">{label}</label>
        <input id="admin-confirm" required={required} maxLength={300} autoComplete="off" autoCapitalize="none" value={value} onChange={(e) => setValue(e.target.value)} className="input-field" />
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex flex-wrap gap-2.5">
        <button disabled={busy} className={`btn-primary ${danger ? '!bg-red-700' : ''}`}>{action}</button>
        {back}
      </div>
    </form>
  );
}

function PlanForm({ shop, busy, error, back, onSave }: {
  shop: AdminShop; busy: boolean; error: string | null; back: ReactNode;
  onSave: (change: { plan: AdminShop['plan']; durationDays: number; note: string }) => void;
}) {
  const [plan, setPlan] = useState(shop.plan);
  const [note, setNote] = useState('');
  // The same plan carries on from its end date; a new one starts today.
  const startOf = (next: AdminShop['plan']) =>
    next === shop.plan && shop.endsAt && Date.parse(shop.endsAt) > Date.now() ? new Date(shop.endsAt) : new Date();
  const [date, setDate] = useState(() => asInput(addDays(startOf(shop.plan), 30)));
  const start = startOf(plan);
  const carriesOn = daysUntil(asInput(start)) > 0;

  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave({ plan, durationDays: daysUntil(date), note: note.trim() }); }} className="space-y-5">
      <div>
        <label htmlFor="admin-plan" className="field-label">Plan</label>
        <Select
          id="admin-plan" value={plan} onChange={(next) => { setPlan(next); setDate(asInput(addDays(startOf(next), 30))); }}
          options={PLANS.map(({ id, name, lead_limit }) => ({ value: id, label: `${name}, ${lead_limit.toLocaleString('en-IN')} people a month` }))}
        />
      </div>
      <fieldset>
        <legend className="field-label">{carriesOn ? `Add to ${formatTrialEnd(start)}` : 'Starting today, for'}</legend>
        <div className="grid grid-cols-3 gap-2">
          {[[30, '30 days'], [90, '90 days'], [365, '1 year']].map(([days, label]) => {
            const value = asInput(addDays(start, Number(days)));
            return (
              <button
                key={days} type="button" aria-pressed={value === date} onClick={() => setDate(value)}
                className={`min-h-12 rounded-xl px-2 font-semibold ${value === date ? 'bg-blue-600 text-white' : 'bg-[#E9EEF6] hover:bg-[#DCE4F0]'}`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </fieldset>
      <div>
        <label htmlFor="admin-date" className="field-label">Ends on</label>
        <input id="admin-date" type="date" required min={asInput(addDays(new Date(), 1))} max={asInput(addDays(new Date(), 3650))} value={date} onChange={(e) => setDate(e.target.value)} className="input-field" />
      </div>
      <div>
        <label htmlFor="admin-note" className="field-label">Why? (optional)</label>
        <input id="admin-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className="input-field" />
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex flex-wrap gap-2.5">
        <button disabled={busy} className="btn-primary">Save</button>
        {back}
      </div>
    </form>
  );
}
