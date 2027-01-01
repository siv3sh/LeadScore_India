import { useState } from 'react';
import { daysUntil, inDays, inMonths, shortDate } from '@/lib/display';
import type { Outcome } from '@/types';

const asInput = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The usual gaps, each with the date it lands on. */
export function WhenChoices({ chosen, onPick }: { chosen?: number; onPick: (days: number) => void }) {
  const choices = [
    { label: 'Tomorrow', date: inDays(1) },
    { label: 'In 3 days', date: inDays(3) },
    { label: 'In a week', date: inDays(7) },
    { label: 'In a month', date: inMonths(1) },
    { label: 'In 2 months', date: inMonths(2) },
    { label: 'In 3 months', date: inMonths(3) },
  ];
  return (
    <div className="grid grid-cols-2 gap-3">
      {choices.map(({ label, date }) => {
        const days = daysUntil(asInput(date));
        return (
          <button
            key={label} type="button" onClick={() => onPick(days)} aria-pressed={chosen === undefined ? undefined : chosen === days}
            className={`${chosen === days ? 'btn-primary' : 'btn-secondary'} min-h-16 flex-col !gap-0 !rounded-2xl !px-2`}
          >
            {label}
            {/* Left blank in the home page the build writes, which would be out of date by tomorrow. */}
            <span className="text-base font-normal">{typeof window === 'undefined' ? '\u00a0' : shortDate(date)}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Any day in the next year. */
export function DateInput({ id, value, required = true, onChange }: { id: string; value: string; required?: boolean; onChange: (date: string) => void }) {
  return (
    <input
      id={id} type="date" required={required} min={asInput(inDays(1))} max={asInput(inDays(365))}
      value={value} onChange={(e) => onChange(e.target.value)} className="input-field"
    />
  );
}

/** Puts one person away until a day the owner picks. */
export function LaterCard({ name, onOutcome, onBack }: { name: string; onOutcome: (outcome: Outcome) => void; onBack: () => void }) {
  const [note, setNote] = useState('');
  const [date, setDate] = useState('');
  const later = (days: number) => onOutcome({ type: 'later', days, note: note.trim() });
  return (
    <section className="card p-5 sm:p-6">
      <h2 className="text-2xl font-bold">When should {name} come back?</h2>
      <p className="mt-1 text-slate-700">They will be on your Today list that day.</p>
      <label htmlFor="later-note" className="field-label mt-4">
        Anything to remember? (optional)
      </label>
      <input
        id="later-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)}
        placeholder="Wants a price for the blue sofa" className="input-field"
      />
      <div className="mt-4"><WhenChoices onPick={later} /></div>
      <form
        className="mt-4"
        onSubmit={(e) => {
          e.preventDefault();
          later(daysUntil(date));
        }}
      >
        <label htmlFor="later-date" className="field-label">Or pick a date</label>
        <div className="flex gap-3">
          <DateInput id="later-date" value={date} onChange={setDate} />
          <button className="btn-primary">Save</button>
        </div>
      </form>
      <button onClick={onBack} className="mt-3 min-h-11 underline underline-offset-4">
        Back
      </button>
    </section>
  );
}
