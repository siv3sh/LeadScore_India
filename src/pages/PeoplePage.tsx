import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MessageCircle, Phone, Search } from 'lucide-react';
import { Select } from '@/components/Select';
import { DateInput, WhenChoices } from '@/components/Later';
import { displayName, historyText } from '@/components/PersonCard';
import { Avatar, FieldError, Notice, Placeholder, Sheet } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { daysUntil, followUpGroup, formatSource, relativeDay, shortDate, telLink, whatsappHref } from '@/lib/display';
import { suggestedTemplate, whatsappTemplateMessage } from '@/lib/outreach';
import { PHONE_ERROR, phoneProblem } from '@/lib/phone';
import type { LeadFilter, LeadView, Outcome } from '@/types';

const FILTERS: { id: LeadFilter; label: string; empty: string }[] = [
  { id: 'all', label: 'Everyone', empty: 'Nobody here yet.' },
  { id: 'ready', label: 'To contact', empty: 'Everyone has been contacted.' },
  { id: 'waiting', label: 'Follow-ups', empty: 'No follow-ups are waiting.' },
  { id: 'bought', label: 'Bought', empty: 'Sales you mark show up here.' },
  { id: 'closed', label: 'Closed', empty: 'Nobody is marked as not interested, unreachable or fake.' },
];

/** The same rules the server lists people by. */
function belongs(lead: LeadView, filter: LeadFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'bought':
      return lead.status === 'won';
    case 'closed':
      return lead.state === 'done' && lead.status !== 'won';
    default:
      return lead.state === filter;
  }
}

const bySoonest = (a: LeadView, b: LeadView) => (a.followUpAt ?? '').localeCompare(b.followUpAt ?? '');

interface Page {
  people: LeadView[];
  total: number;
}

export default function PeoplePage() {
  const { account } = useAuth();
  const [params, setParams] = useSearchParams();
  const filter = FILTERS.find((f) => f.id === params.get('show')) ?? FILTERS[0];
  const [search, setSearch] = useState('');
  const [data, setData] = useState<Page | null>(null);
  const [page, setPage] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<LeadView | null>(null);
  /** The list on screen, so a page that arrives late is not added to another one. */
  const shown = useRef<unknown>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const fetchPage = useCallback(
    (index: number) => api<Page>(`/people?filter=${filter.id}&page=${index}&q=${encodeURIComponent(search)}`),
    [filter.id, search]
  );

  useEffect(() => {
    let current = true;
    // Waits for a pause in typing, and ignores answers that arrive late.
    const timer = setTimeout(
      () => {
        fetchPage(0)
          .then((first) => {
            if (!current) return;
            shown.current = fetchPage;
            setData(first);
            setPage(0);
            setError(null);
          })
          .catch((err) => current && setError(errorText(err)));
      },
      search ? 250 : 0
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [fetchPage, search]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const next = await fetchPage(page + 1);
      if (shown.current !== fetchPage) return;
      // People move between pages as they are contacted, so one can come twice.
      setData((d) => {
        const known = new Set(d?.people.map((p) => p.id));
        return d && { ...next, people: [...d.people, ...next.people.filter((p) => !known.has(p.id))] };
      });
      setPage(page + 1);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoadingMore(false);
    }
  }

  const replace = (lead: LeadView) =>
    setData((d) => d && { ...d, people: d.people.map((p) => (p.id === lead.id ? lead : p)) });

  const groupOf = (lead: LeadView) => (filter.id === 'waiting' && lead.followUpAt ? followUpGroup(lead.followUpAt) : null);

  if (!account) return null;
  return (
    <>
      <div className="flex items-center justify-between gap-3 mb-4">
        <h1 className="page-title">People</h1>
        <Link to="/add" className="btn-secondary">
          Add people
        </Link>
      </div>
      <div className="relative">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" aria-hidden="true" />
        <input
          type="search" value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder="Name, phone or city" aria-label="Search people" className="input-field pl-11"
        />
      </div>
      <div className="mt-3 flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-full bg-line p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="Show">
        {FILTERS.map(({ id, label }) => (
          <button
            key={id}
            aria-pressed={id === filter.id}
            onClick={() => setParams(id === 'all' ? {} : { show: id }, { replace: true })}
            className={`shrink-0 min-h-11 rounded-full px-4 font-semibold focus-visible:-outline-offset-2 ${
              id === filter.id ? 'bg-white text-ink shadow-sm' : 'text-slate-700 hover:text-ink'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
      {!data && !error && <LoadingRows />}
      {data && data.people.length === 0 && (
        <p className="py-10 text-slate-700">{search ? `Nobody matches “${search}”.` : filter.empty}</p>
      )}
      {data && data.people.length > 0 && (
        <>
          <ul className="card mt-4 divide-y divide-line overflow-hidden">
            {data.people.map((lead, i) => {
              const group = groupOf(lead);
              const starts = group && (i === 0 || group !== groupOf(data.people[i - 1]));
              return (
              <Fragment key={lead.id}>
              {starts && <li className="bg-page/70 px-4 pb-1.5 pt-4"><h2 className="text-lg font-bold">{group}</h2></li>}
              <PersonRow lead={lead} account={account} onEdit={() => setEditing(lead)} onChanged={replace} onError={setError} />
              </Fragment>
              );
            })}
          </ul>
          <div className="mt-4 flex items-center justify-between gap-4">
            <p className="text-base text-slate-700">
              {data.people.length.toLocaleString('en-IN')} of {data.total.toLocaleString('en-IN')}
            </p>
            {data.people.length < data.total && (
              <button onClick={() => void loadMore()} disabled={loadingMore} className="btn-secondary">
                Show more
              </button>
            )}
          </div>
        </>
      )}

      {editing && (
        <EditSheet
          lead={editing}
          onClose={() => setEditing(null)}
          onSaved={(lead) => {
            // Marked as bought under Follow-ups, say: they no longer belong in this list.
            if (!belongs(lead, filter.id)) {
              setData((d) => d && { total: d.total - 1, people: d.people.filter((p) => p.id !== lead.id) });
            } else {
              replace(lead);
              // A new day can put them under another heading.
              if (filter.id === 'waiting') setData((d) => d && { ...d, people: [...d.people].sort(bySoonest) });
            }
            setEditing(null);
          }}
          onDeleted={() => {
            setData((d) => d && { total: d.total - 1, people: d.people.filter((p) => p.id !== editing.id) });
            setEditing(null);
          }}
        />
      )}
    </>
  );
}

function LoadingRows() {
  return (
    <div role="status" aria-label="Loading" className="card mt-4 divide-y divide-line">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3">
          <Placeholder className="h-11 w-11 shrink-0 !rounded-full" />
          <div className="flex h-[50px] flex-1 flex-col justify-center gap-2">
            <Placeholder className="h-4 w-1/3" />
            <Placeholder className="h-4 w-2/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

function PersonRow({ lead, account, onEdit, onChanged, onError }: {
  lead: LeadView;
  account: { businessName: string; language: 'en' | 'hi' | 'ml'; customMessage: string | null };
  onEdit: () => void;
  onChanged: (lead: LeadView) => void;
  onError: (message: string) => void;
}) {
  const message = whatsappTemplateMessage(
    suggestedTemplate(lead, Boolean(account.customMessage)),
    account.language, lead.name, account.businessName, account.customMessage
  );
  const chat = lead.demo ? null : whatsappHref(lead.phone, message);
  const call = lead.demo ? null : telLink(lead.phone);
  const record = (via: 'whatsapp' | 'call') => () => {
    // A finished sale stays a sale when you message them again.
    if (lead.state === 'done') return;
    api<LeadView>(`/people/${lead.id}/contact`, { method: 'POST', body: { via } })
      .then(onChanged)
      .catch((err) => onError(errorText(err)));
  };
  return (
    <li className="flex items-center gap-1 pr-2">
      <button onClick={onEdit} className="flex flex-1 min-w-0 items-center gap-3 text-left pl-4 py-3 hover:text-blue-700">
        <Avatar name={displayName(lead)} />
        <span className="min-w-0">
        <span className="block font-semibold truncate">{displayName(lead)}</span>
        <span className="block text-base text-slate-700 truncate">
          {historyText(lead)}
          {lead.state === 'waiting' && lead.followUpAt && `. Back ${relativeDay(lead.followUpAt)}`}
        </span>
        </span>
      </button>
      {chat && (
        <a href={chat} target="_blank" rel="noopener noreferrer" onClick={record('whatsapp')} aria-label={`WhatsApp ${displayName(lead)}`} className="p-3 text-chat hover:bg-chat-light rounded-full">
          <MessageCircle className="w-6 h-6" />
        </a>
      )}
      {call && (
        <a href={call} onClick={record('call')} aria-label={`Call ${displayName(lead)}`} className="p-3 text-blue-700 hover:bg-blue-50 rounded-full">
          <Phone className="w-6 h-6" />
        </a>
      )}
    </li>
  );
}

type Result = 'keep' | 'later' | 'bought' | 'not_interested' | 'junk' | 'reopen';

function EditSheet({ lead, onClose, onSaved, onDeleted }: {
  lead: LeadView;
  onClose: () => void;
  onSaved: (lead: LeadView) => void;
  onDeleted: () => void;
}) {
  const [form, setForm] = useState({ name: lead.name, phone: lead.phone, city: lead.city, note: lead.note });
  const [result, setResult] = useState<Result>('keep');
  const [amount, setAmount] = useState('');
  const [days, setDays] = useState(0);
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const field = (key: keyof typeof form) => ({
    id: `person-${key}`,
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [key]: e.target.value }),
    className: 'input-field',
  });

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  const save = () =>
    run(async () => {
      let saved = await api<LeadView>(`/people/${lead.id}`, { method: 'PATCH', body: form });
      if (result !== 'keep') {
        const outcome: Outcome =
          result === 'bought'
            ? { type: 'bought', amount: amount ? Number(amount) : null }
            : result === 'later' ? { type: 'later', days: date ? daysUntil(date) : days } : { type: result };
        saved = await api<LeadView>(`/people/${lead.id}/outcome`, { method: 'POST', body: outcome });
      }
      onSaved(saved);
    });
  const remove = () =>
    run(async () => {
      await api(`/people/${lead.id}`, { method: 'DELETE' });
      onDeleted();
    });

  return (
    <Sheet title={displayName(lead)} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <p className="text-slate-700">
          {formatSource(lead.source)}. {historyText(lead)}.
          {lead.state === 'waiting' && lead.followUpAt && ` Comes back on ${shortDate(new Date(lead.followUpAt))}.`}
        </p>
        <div>
          <label htmlFor="person-result" className="field-label">What happened</label>
          <Select<Result>
            id="person-result" value={result} onChange={setResult}
            options={[
              { value: 'keep', label: 'No change' },
              { value: 'later', label: 'Follow up on a day I choose' },
              { value: 'bought', label: 'Bought' },
              { value: 'not_interested', label: 'Not interested' },
              { value: 'junk', label: 'Fake or wrong number' },
              ...(lead.state !== 'ready' ? [{ value: 'reopen' as const, label: 'Put back on the list' }] : []),
            ]}
          />
        </div>
        {result === 'bought' && (
          <div>
            <label htmlFor="person-amount" className="field-label">Sale amount in ₹ (optional)</label>
            <input id="person-amount" type="number" inputMode="decimal" step="0.01" min={0} max={1000000000} value={amount} onChange={(e) => setAmount(e.target.value)} className="input-field" />
          </div>
        )}
        {result === 'later' && (
          <div>
            <WhenChoices chosen={date ? 0 : days} onPick={(next) => { setDays(next); setDate(''); }} />
            <label htmlFor="person-date" className="field-label mt-4">Or pick a date</label>
            <DateInput id="person-date" value={date} required={!days} onChange={setDate} />
          </div>
        )}
        <div>
          <label htmlFor="person-note" className="field-label">Note</label>
          <textarea rows={2} maxLength={1000} placeholder="Wants the blue one, call after 6" {...field('note')} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="person-name" className="field-label">Name</label>
            <input maxLength={120} {...field('name')} />
          </div>
          <div>
            <label htmlFor="person-city" className="field-label">City</label>
            <input maxLength={80} {...field('city')} />
          </div>
        </div>
        <div>
          <label htmlFor="person-phone" className="field-label">Phone</label>
          <input type="tel" required maxLength={30} {...field('phone')} {...phoneProblem(error, 'person-phone')} />
          {error === PHONE_ERROR && <FieldError id="person-phone-error">{error}</FieldError>}
        </div>
        {error && error !== PHONE_ERROR && <Notice tone="error">{error}</Notice>}
        <button disabled={busy} className="btn-primary w-full">Save</button>
      </form>
      <div className="mt-3 text-center">
        {confirming ? (
          <p>
            Delete {displayName(lead)} for good?{' '}
            <button onClick={() => void remove()} disabled={busy} className="min-h-11 px-2 font-semibold text-red-700 underline underline-offset-4">Delete</button>
            <button onClick={() => setConfirming(false)} className="min-h-11 px-2 underline underline-offset-4">Keep</button>
          </p>
        ) : (
          <button onClick={() => setConfirming(true)} className="min-h-11 px-2 text-red-700 underline underline-offset-4">
            Delete this person
          </button>
        )}
      </div>
    </Sheet>
  );
}
