import { useEffect, useState } from 'react';
import { Notice } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { SOURCES } from '@/lib/csvParser';
import { formatINR, formatSource } from '@/lib/display';
import type { CostsView } from '@/types';

type SourceCost = CostsView['sources'][number];

/** This month and the eleven before it. */
function recentMonths(now = new Date()) {
  return Array.from({ length: 12 }, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
    return {
      id: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`,
      label: date.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }),
    };
  });
}

function costText({ spent, bought, total, junk }: SourceCost): string {
  if (spent === 0) return 'No cost entered.';
  const real = total - junk;
  const perBuyer = bought > 0 ? `${formatINR(spent / bought)} for each buyer` : 'no buyers yet';
  return `${formatINR(spent)} paid, ${perBuyer}${real > 0 ? `, ${formatINR(spent / real)} for each real enquiry` : ''}.`;
}

/** What the business paid for leads, and what each real buyer cost. */
export function SourceCosts() {
  const [months] = useState(recentMonths);
  const [month, setMonth] = useState(months[0].id);
  const [costs, setCosts] = useState<CostsView | null>(null);
  const [source, setSource] = useState('');
  const [amount, setAmount] = useState('');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    api<CostsView>(`/costs?month=${month}`)
      .then((found) => { if (current) { setCosts(found); setError(null); } })
      .catch((err) => { if (current) setError(errorText(err)); });
    return () => { current = false; };
  }, [month]);

  const shown = costs?.month === month ? costs.sources : null;
  const options = [...new Set([...SOURCES, ...(shown ?? []).map((s) => s.source)])];

  function choose(next: string) {
    setSource(next);
    const spent = shown?.find((s) => s.source === next)?.spent;
    setAmount(spent ? String(spent) : '');
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      setCosts(await api<CostsView>('/costs', { method: 'PUT', body: { month, source, amount: Number(amount) } }));
      setSource('');
      setAmount('');
      setAdding(false);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-10">
      <h2 className="text-xl font-semibold">What each buyer cost you</h2>
      <label htmlFor="cost-month" className="field-label mt-4">Month</label>
      <select
        id="cost-month" value={month} disabled={busy} className="input-field sm:w-64"
        onChange={(e) => { setMonth(e.target.value); setSource(''); setAmount(''); }}
      >
        {months.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
      </select>

      {shown && shown.length === 0 && <p className="mt-4 text-slate-700">Nobody on your list has an enquiry date in this month.</p>}
      {shown && shown.length > 0 && (
        <ul className="card mt-4 divide-y divide-line">
          {shown.map((row) => (
            <li key={row.source} className="px-4 py-3">
              <p className="font-semibold break-words">{formatSource(row.source)}</p>
              <p>{costText(row)}</p>
              <p className="text-base text-slate-700">
                {row.bought.toLocaleString('en-IN')} of {row.total.toLocaleString('en-IN')} bought
                {row.junk > 0 && `, ${row.junk.toLocaleString('en-IN')} fake or wrong`}
              </p>
            </li>
          ))}
        </ul>
      )}
      {shown?.some((row) => row.spent > 0) && month === months[0].id && (
        <p className="mt-2 text-base text-slate-700">This month is not over, and some of these people may still buy.</p>
      )}

      {!adding && (
        <>
          {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
          <button onClick={() => setAdding(true)} className="btn-secondary mt-4">Add what you paid</button>
        </>
      )}
      {adding && <form onSubmit={save} className="card p-5 mt-4 space-y-4">
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="cost-source" className="field-label">Who you paid</label>
            <select id="cost-source" required value={source} onChange={(e) => choose(e.target.value)} className="input-field">
              <option value="">Choose</option>
              {options.map((id) => <option key={id} value={id}>{formatSource(id)}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="cost-amount" className="field-label">Paid that month in ₹</label>
            <input
              id="cost-amount" type="number" inputMode="numeric" required min={0} max={1000000000} step="any"
              value={amount} onChange={(e) => setAmount(e.target.value)} className="input-field"
            />
          </div>
        </div>
        <p className="text-base text-slate-700">For a yearly package, enter one month’s share. Enter 0 to remove a cost.</p>
        {error && <Notice tone="error">{error}</Notice>}
        <button disabled={busy || !shown} className="btn-primary">Save cost</button>
      </form>}
    </section>
  );
}
