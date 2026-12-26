import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { OutcomeCard, PersonCard, displayName, historyText } from '@/components/PersonCard';
import { ReminderOffer } from '@/components/Reminder';
import { Notice, Spinner, Tally } from '@/components/ui';
import { api, ApiError, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { loadUnanswered, rememberUnanswered, type Contacted } from '@/lib/unanswered';
import type { ImportSummary, LeadView, Outcome, TodayView } from '@/types';

const SHEET_STALE_MS = 6 * 60 * 60 * 1000;
const UNDO_MS = 8000;
const VIEW_STALE_MS = 10 * 60 * 1000;

function outcomeText(lead: LeadView, outcome: Outcome): string {
  const name = displayName(lead);
  switch (outcome.type) {
    case 'bought':
      return `${name} marked as bought`;
    case 'not_interested':
      return `${name} marked as not interested`;
    case 'junk':
      return `${name} marked as fake or wrong`;
    case 'no_answer':
      return lead.attempts >= 3 ? `${name} did not answer three times` : `${name} comes back tomorrow`;
    case 'later':
      return `${name} comes back ${outcome.days === 1 ? 'tomorrow' : `in ${outcome.days} days`}`;
    case 'reopen':
      return `${name} is back on the list`;
  }
}

export default function TodayPage() {
  const { account, refresh } = useAuth();
  const [view, setView] = useState<TodayView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [extra, setExtra] = useState(0);
  /** Set while asking how a call or message went. */
  const [contacted, setContacted] = useState<Contacted | null>(() => loadUnanswered(account?.email));
  const [undo, setUndo] = useState<{ lead: LeadView; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const sheetChecked = useRef(false);
  const loadedAt = useRef(0);
  /** An answer waits for this, or a slow connection could save them out of order. */
  const savingContact = useRef<Promise<unknown>>(Promise.resolve());

  const load = useCallback(async (more: number) => {
    setError(null);
    try {
      setView(await api<TodayView>(`/today?extra=${more}`));
      loadedAt.current = Date.now();
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  useEffect(() => {
    void load(extra);
  }, [load, extra]);

  const email = account?.email;
  useEffect(() => {
    if (email) rememberUnanswered(email, contacted);
  }, [email, contacted]);

  // An app left open overnight would otherwise still show yesterday's list.
  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === 'visible' && !contacted && Date.now() - loadedAt.current > VIEW_STALE_MS) void load(extra);
    };
    document.addEventListener('visibilitychange', onReturn);
    return () => document.removeEventListener('visibilitychange', onReturn);
  }, [contacted, extra, load]);

  // New rows from a connected Sheet arrive without anyone having to ask.
  useEffect(() => {
    const sheet = account?.sheet;
    if (!sheet || sheetChecked.current) return;
    sheetChecked.current = true;
    if (sheet.syncedAt && Date.now() - Date.parse(sheet.syncedAt) < SHEET_STALE_MS) return;
    void api<ImportSummary>('/sheet/sync', { method: 'POST' })
      .then((summary) => (summary.added > 0 ? load(extra) : undefined))
      .catch((err) => setError(`Your Google Sheet did not sync. ${errorText(err)}`))
      .finally(() => void refresh());
  }, [account?.sheet, extra, load, refresh]);

  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undo]);

  if (!account) return null;
  if (!view) return error ? <LoadError message={error} onRetry={() => void load(extra)} /> : <Spinner />;

  const [next, ...rest] = view.people;

  async function contact(lead: LeadView, via: 'whatsapp' | 'call') {
    setUndo(null);
    setError(null);
    // Shown at once: WhatsApp is about to cover the screen.
    setContacted({ lead, via, canCancel: true });
    const saving = api<LeadView>(`/people/${lead.id}/contact`, { method: 'POST', body: { via } });
    savingContact.current = saving;
    try {
      const updated = await saving;
      setContacted((current) => (current?.lead.id === lead.id ? { ...current, lead: updated } : current));
      setView((v) => v && { ...v, done: v.done + (isToday(lead.lastContactedAt) ? 0 : 1) });
    } catch (err) {
      setContacted(null);
      setError(errorText(err));
    }
  }

  function advance(lead: LeadView) {
    setContacted(null);
    setView((v) => v && { ...v, people: v.people.filter((p) => p.id !== lead.id) });
  }

  async function finish(lead: LeadView, outcome: Outcome) {
    if (busy) return;
    setBusy(true);
    try {
      await savingContact.current;
      const updated = await api<LeadView>(`/people/${lead.id}/outcome`, { method: 'POST', body: outcome });
      advance(lead);
      setUndo({ lead: updated, text: outcomeText(updated, outcome) });
    } catch (err) {
      failed(err);
    } finally {
      setBusy(false);
    }
  }

  async function cancelContact({ lead }: Contacted) {
    if (busy) return;
    setBusy(true);
    try {
      await savingContact.current;
      const restored = await api<LeadView>(`/people/${lead.id}/undo`, { method: 'POST', body: {} });
      setContacted(null);
      setView((v) => v && {
        ...v,
        done: Math.max(0, v.done - (isToday(restored.lastContactedAt) ? 0 : 1)),
        people: [restored, ...v.people.filter((p) => p.id !== lead.id)],
      });
    } catch (err) {
      failed(err);
    } finally {
      setBusy(false);
    }
  }

  function failed(err: unknown) {
    // Deleted on another device meanwhile, so there is nothing left to ask about.
    if (err instanceof ApiError && err.status === 404) setContacted(null);
    setError(errorText(err));
  }

  async function undoLast(lead: LeadView) {
    setUndo(null);
    try {
      const restored = await api<LeadView>(`/people/${lead.id}/undo`, { method: 'POST', body: {} });
      setView((v) => v && { ...v, people: [restored, ...v.people] });
      setContacted({ lead: restored, via: restored.lastVia ?? 'whatsapp', canCancel: false });
    } catch (err) {
      setError(errorText(err));
    }
  }

  const bringForward = (lead: LeadView) =>
    setView((v) => v && { ...v, people: [lead, ...v.people.filter((p) => p.id !== lead.id)] });
  const skip = (lead: LeadView) =>
    setView((v) => v && { ...v, people: [...v.people.filter((p) => p.id !== lead.id), lead] });

  if (view.empty) return <FirstRun onSample={() => load(extra)} />;

  const sample = view.people.some((lead) => lead.demo);
  return (
    <>
      <header className="mb-5">
        <div className="flex items-baseline justify-between gap-3 mb-3">
          <h1 className="text-2xl font-semibold">Today</h1>
          <p className="text-slate-700">
            {view.done} of {view.goal} done
          </p>
        </div>
        <Tally done={view.done} goal={view.goal} />
      </header>

      <div className="space-y-4">
        {error && <Notice tone="error">{error}</Notice>}
        {sample && (
          <Notice tone="info">
            These are sample people, so nothing is sent.{' '}
            <Link to="/add" className="font-semibold underline underline-offset-4">
              Add your own list
            </Link>
          </Notice>
        )}

        {contacted ? (
          <OutcomeCard
            key={contacted.lead.id}
            lead={contacted.lead}
            via={contacted.via}
            onOutcome={(outcome) => void finish(contacted.lead, outcome)}
            onWaiting={() => advance(contacted.lead)}
            onCancel={contacted.canCancel ? () => void cancelContact(contacted) : undefined}
          />
        ) : next ? (
          <PersonCard
            key={next.id}
            lead={next}
            account={account}
            onContact={(via) => void contact(next, via)}
            onSkip={rest.length > 0 ? () => skip(next) : undefined}
          />
        ) : (
          <>
            <AllDone view={view} onMore={() => setExtra(extra + 10)} />
            {!sample && <ReminderOffer />}
          </>
        )}
      </div>

      {rest.length > 0 && !contacted && (
        <section className="mt-7">
          <h2 className="text-lg font-semibold mb-1">After that</h2>
          <ol className="divide-y divide-line">
            {rest.map((lead) => (
              <li key={lead.id}>
                <button
                  onClick={() => {
                    bringForward(lead);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="w-full py-3 text-left hover:text-blue-700"
                >
                  <span className="font-medium">{displayName(lead)}</span>
                  <span className="block text-base text-slate-700">{historyText(lead)}</span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}

      {undo && (
        <div
          role="status"
          className="fixed inset-x-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] md:bottom-6 md:left-auto md:right-6 md:w-96 z-30 flex items-center justify-between gap-4 rounded-lg bg-ink text-white pl-4 pr-1 py-1 shadow-xl"
        >
          <span>{undo.text}</span>
          <button onClick={() => void undoLast(undo.lead)} className="min-h-11 px-3 font-semibold underline underline-offset-4">
            Undo
          </button>
        </div>
      )}
    </>
  );
}

function isToday(iso: string | null): boolean {
  return iso !== null && new Date(iso).toDateString() === new Date().toDateString();
}

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="space-y-4">
      <Notice tone="error">{message}</Notice>
      <button onClick={onRetry} className="btn-primary">
        Try again
      </button>
    </div>
  );
}

function AllDone({ view, onMore }: { view: TodayView; onMore: () => void }) {
  return (
    <section className="card p-6">
      <h2 className="text-2xl font-semibold">
        {view.done > 0 ? `Done for today. You reached ${view.done} ${view.done === 1 ? 'person' : 'people'}.` : 'Nobody to contact today.'}
      </h2>
      <p className="mt-2 text-slate-700">Anyone who needs a follow-up comes back here on the right day.</p>
      <div className="mt-5 flex flex-wrap gap-3">
        {view.moreReady > 0 ? (
          <button onClick={onMore} className="btn-primary">
            Show {Math.min(10, view.moreReady)} more
          </button>
        ) : (
          <Link to="/add" className="btn-primary">
            Add people
          </Link>
        )}
        <Link to="/results" className="btn-secondary">
          See results
        </Link>
      </div>
    </section>
  );
}

function FirstRun({ onSample }: { onSample: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function addSample() {
    setBusy(true);
    try {
      await api('/people/sample', { method: 'POST', body: {} });
      await onSample();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <section>
      <h1 className="text-3xl font-semibold leading-tight">Add your enquiries to get today’s list</h1>
      <p className="mt-3 text-slate-700">
        Names and phone numbers are enough. Old enquiries that never bought are a good place to start.
      </p>
      {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
      <div className="mt-6 flex flex-wrap gap-3">
        <Link to="/add" className="btn-primary min-h-14 text-lg">
          Add my list
        </Link>
        <button onClick={() => void addSample()} disabled={busy} className="btn-secondary min-h-14 text-lg">
          {busy ? 'Adding…' : 'Try with sample people'}
        </button>
      </div>
      <p className="mt-5">
        <Link to="/add?way=ads" className="link">My enquiries come from Instagram or Facebook ads</Link>
      </p>
    </section>
  );
}
