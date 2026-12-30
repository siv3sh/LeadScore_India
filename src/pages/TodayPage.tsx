import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AddChoices } from '@/components/AddChoices';
import { OutcomeCard, PersonCard, displayName, historyText } from '@/components/PersonCard';
import { ReminderOffer } from '@/components/Reminder';
import { DoneCount, Morning } from '@/components/Shop';
import { Avatar, Notice, Placeholder } from '@/components/ui';
import { api, ApiError, errorText } from '@/lib/api';
import { relativeDay, shortDate } from '@/lib/display';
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
      return `${name} comes back ${outcome.days === 1 || !lead.followUpAt ? 'tomorrow' : `on ${shortDate(new Date(lead.followUpAt))}`}`;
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
  const [undo, setUndo] = useState<{ lead: LeadView; text: string; wasContacted: boolean } | null>(null);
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
      .then((summary) => (summary.added > 0 || summary.updated > 0 ? load(extra) : undefined))
      .catch((err) => setError(`Your Google Sheet did not sync. ${errorText(err)}`))
      .finally(() => void refresh());
  }, [account?.sheet, extra, load, refresh]);

  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undo]);

  if (!account) return null;
  if (!view) return error ? <div className="p-4 sm:p-8"><LoadError message={error} onRetry={() => void load(extra)} /></div> : <Loading name={account.businessName} />;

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
      // Nothing is on its way any more. Left here, every later answer would fail with this old error.
      if (savingContact.current === saving) savingContact.current = Promise.resolve();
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
      setError(null);
      advance(lead);
      setUndo({ lead: updated, text: outcomeText(updated, outcome), wasContacted: contacted !== null });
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

  async function undoLast({ lead, wasContacted }: { lead: LeadView; wasContacted: boolean }) {
    setUndo(null);
    try {
      const restored = await api<LeadView>(`/people/${lead.id}/undo`, { method: 'POST', body: {} });
      setView((v) => v && { ...v, people: [restored, ...v.people] });
      // Put away without a call or message, so there is nothing to ask about.
      if (wasContacted) setContacted({ lead: restored, via: restored.lastVia ?? 'whatsapp', canCancel: false });
    } catch (err) {
      setError(errorText(err));
    }
  }

  const bringForward = (lead: LeadView) =>
    setView((v) => v && { ...v, people: [lead, ...v.people.filter((p) => p.id !== lead.id)] });
  const skip = (lead: LeadView) =>
    setView((v) => v && { ...v, people: [...v.people.filter((p) => p.id !== lead.id), lead] });

  if (view.empty) return <FirstRun name={account.businessName} adsProblem={view.adsProblem} onSample={() => load(extra)} />;

  const sample = view.people.some((lead) => lead.demo);
  // The one being asked about has just been contacted.
  const left = view.people.filter((lead) => lead.id !== contacted?.lead.id).length;
  const title =
    left > 0 ? `${left} ${left === 1 ? 'person' : 'people'} to contact today`
    : contacted ? 'That was the last one today' : view.done > 0 ? 'Everyone is contacted' : 'A quiet morning';
  return (
    <>
      <header>
        <Morning name={account.businessName} done={view.done} goal={view.goal} className="h-60 sm:h-72" shopClass="inset-x-3 h-[150px] sm:h-[200px] sm:right-8">
          <div className="px-4 pt-5 sm:px-8 sm:pt-8">
            <h1 className="page-title max-w-[11ch] sm:max-w-[14ch]">{title}</h1>
            <div className="mt-2.5"><DoneCount done={view.done} goal={view.goal} /></div>
          </div>
        </Morning>
      </header>

      <div className="relative -mt-5 px-4 sm:px-8 lg:grid lg:max-w-6xl lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-7">
      <div className="space-y-4">
        {error && <Notice tone="error">{error}</Notice>}
        <AdsProblem text={view.adsProblem} />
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
            onLater={(outcome) => void finish(next, outcome)}
            onSkip={rest.length > 0 ? () => skip(next) : undefined}
          />
        ) : (
          <>
            <AllDone view={view} onMore={() => setExtra(Math.max(extra, view.done - view.goal) + 10)} />
            {!sample && <ReminderOffer />}
          </>
        )}
      </div>

      {rest.length > 0 && !contacted && (
        <section className="card mt-5 lg:mt-0">
          <h2 className="px-4 pt-4 pb-1 text-xl font-bold">After that</h2>
          <ol className="divide-y divide-line">
            {rest.map((lead) => (
              <li key={lead.id}>
                <button
                  onClick={() => {
                    bringForward(lead);
                    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
                    window.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
                  }}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left hover:text-blue-700"
                >
                  <Avatar name={displayName(lead)} />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{displayName(lead)}</span>
                    <span className="block text-base text-slate-700">{lead.planned && lead.followUpAt ? `You chose ${relativeDay(lead.followUpAt)}` : historyText(lead)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}
      </div>

      {undo && (
        <div
          role="status"
          className="fixed inset-x-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] md:bottom-6 md:left-auto md:right-6 md:w-96 z-30 flex items-center justify-between gap-4 rounded-2xl bg-ink text-white pl-4 pr-1 py-1 shadow-float"
        >
          <span>{undo.text}</span>
          <button onClick={() => void undoLast(undo)} className="min-h-11 px-3 font-semibold underline underline-offset-4">
            Undo
          </button>
        </div>
      )}
    </>
  );
}

/** The page's own shape while the list loads, so nothing jumps when it arrives. */
function Loading({ name }: { name: string }) {
  return (
    <div role="status" aria-label="Loading">
      <Morning name={name} className="h-60 sm:h-72" shopClass="inset-x-3 h-[150px] sm:h-[200px] sm:right-8" />
      <div className="relative -mt-5 px-4 sm:px-8 lg:max-w-6xl lg:pr-[23.75rem]">
        <div className="card p-5 sm:p-6">
          <div className="flex items-center gap-3.5">
            <Placeholder className="h-14 w-14 !rounded-full" />
            <div className="flex-1 space-y-2">
              <Placeholder className="h-7 w-1/2" />
              <Placeholder className="h-4 w-3/4" />
            </div>
          </div>
          <Placeholder className="mt-5 h-24" />
          <Placeholder className="mt-6 h-14 !rounded-full" />
        </div>
      </div>
    </div>
  );
}

function isToday(iso: string | null): boolean {
  return iso !== null && new Date(iso).toDateString() === new Date().toDateString();
}

function AdsProblem({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <Notice tone="error">
      {text} <Link to="/settings#ads" className="font-semibold underline underline-offset-4">Open ad settings</Link>
    </Notice>
  );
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
      <h2 className="text-2xl font-bold">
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

function FirstRun({ name, adsProblem, onSample }: { name: string; adsProblem: string | null; onSample: () => Promise<void> }) {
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
      <Morning name={name} className="h-60 sm:h-72" shopClass="inset-x-3 h-[150px] sm:h-[200px] sm:right-8">
        <h1 className="page-title max-w-[13ch] px-4 pt-5 sm:max-w-[16ch] sm:px-8 sm:pt-8">Where are your enquiries now?</h1>
      </Morning>
      <div className="relative -mt-5 px-4 sm:px-8 max-w-3xl">
      {error && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}
      {adsProblem && <div className="mb-4"><AdsProblem text={adsProblem} /></div>}
      <AddChoices />
      <button onClick={() => void addSample()} disabled={busy} className="btn-secondary mt-5 min-h-14 w-full">
        {busy ? 'Adding…' : 'Just show me with sample people'}
      </button>
      </div>
    </section>
  );
}
