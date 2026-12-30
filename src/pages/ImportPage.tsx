import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, FileUp } from 'lucide-react';
import { Select } from '@/components/Select';
import { FormLink } from '@/components/FormLink';
import { AddChoices, WAYS } from '@/components/AddChoices';
import { MetaAds } from '@/components/MetaAds';
import { FieldError, Notice, Spinner } from '@/components/ui';
import { api, apiUpload, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  guessColumnMapping, mapRowsToLeadsWithHeaders, normalizeStatus, parseCSV, phoneKey, RESOLVED_STATUSES, SOURCES,
  type ColumnMapping,
} from '@/lib/csvParser';
import { canPickContacts, numberIn, pickContacts, separateNumbers } from '@/lib/contacts';
import { formatSource, inDays, shortDate } from '@/lib/display';
import { isShortened, PHONE_ERROR, phoneProblem } from '@/lib/phone';
import { readUploadAsCsv } from '@/lib/spreadsheet';
import type { ImportSummary } from '@/types';

/** A list that has been read but not added yet. */
interface Draft {
  headers: string[];
  rows: string[][];
  total: number;
  mapping: ColumnMapping;
  note: string | null;
  add: (mapping: ColumnMapping) => Promise<ImportSummary>;
}

export default function ImportPage() {
  const { account, refresh } = useAuth();
  const [params] = useSearchParams();
  // Kept here so nothing typed is lost when a list cannot be read.
  const [pasted, setPasted] = useState('');
  const [url, setUrl] = useState(account?.sheet?.url ?? '');
  const way = WAYS.find(({ id }) => id === params.get('way') && (id !== 'contacts' || canPickContacts()));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(label: string, action: () => Promise<void>) {
    setBusy(label);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  function review(csv: string, note: string | null) {
    const { headers, rows } = parseCSV(csv);
    if (rows.length === 0) {
      throw new Error(
        headers.some((header) => /name|phone|mobile|number|contact/.test(header))
          ? 'There are column names but no people underneath.'
          : 'No phone number was found. Put each person on their own line, with their number.'
      );
    }
    setDraft({
      headers, rows, total: rows.length, note,
      mapping: guessColumnMapping(headers, rows),
      add: (mapping) => apiUpload<ImportSummary>('/import', { csv, mapping }),
    });
  }

  const readContacts = () =>
    run('Opening your contacts…', async () => {
      const csv = await pickContacts();
      if (csv) review(csv, null);
    });

  const readFile = (file: File) =>
    run('Reading your file…', async () => {
      const { csvText, sheetName, skippedSheets } = await readUploadAsCsv(file);
      review(
        csvText,
        skippedSheets.length > 0 ? `Using the tab “${sheetName}”. Not included: ${skippedSheets.join(', ')}.` : null
      );
    });

  const readSheet = (url: string) =>
    run('Opening your Sheet…', async () => {
      const preview = await api<Omit<Draft, 'note' | 'add'>>('/sheet/preview', { method: 'POST', body: { url } });
      setDraft({
        ...preview, note: null,
        add: (mapping) => api<ImportSummary>('/sheet', { method: 'PUT', body: { url, mapping } }),
      });
    });

  const add = (mapping: ColumnMapping) =>
    run('Adding and ranking…', async () => {
      setSummary(await draft!.add(mapping));
      await refresh();
    });

  if (busy) {
    return (
      <div className="text-center">
        <Spinner />
        <p className="-mt-8">{busy}</p>
      </div>
    );
  }
  if (summary) return <Done summary={summary} onMore={() => { setSummary(null); setDraft(null); setPasted(''); }} />;
  if (draft) return <Review draft={draft} error={error} onBack={() => { setDraft(null); setError(null); }} onAdd={add} />;

  if (!way) {
    return (
      <>
        <h1 className="page-title">Add people</h1>
        <div className="mt-5"><AddChoices /></div>
      </>
    );
  }

  return (
    <>
      <Link to="/add" onClick={() => setError(null)} className="-ml-1 inline-flex min-h-11 items-center gap-1 text-slate-700 hover:text-ink">
        <ChevronLeft className="w-5 h-5" aria-hidden="true" />
        Other ways to add
      </Link>
      <h1 className="mt-1 page-title">{way.label}</h1>
      <div className="mt-4 space-y-4">
        {error && <Notice tone="error">{error}</Notice>}
        {way.id === 'contacts' && (
          <button onClick={() => void readContacts()} className="btn-primary min-h-14 text-lg">Choose people</button>
        )}
        {way.id === 'file' && <FileWay onFile={(file) => void readFile(file)} />}
        {way.id === 'paste' && (
          <PasteWay text={pasted} setText={setPasted} onPaste={() => void run('Reading…', async () => review(separateNumbers(pasted), null))} />
        )}
        {way.id === 'sheet' && <SheetWay url={url} setUrl={setUrl} onUrl={() => void readSheet(url)} />}
        {way.id === 'ads' && <MetaAds />}
        {way.id === 'one' && <OnePerson />}
        {way.id === 'chat' && <FromChat />}
        {way.id === 'form' && account && <FormLink account={account} />}
      </div>
    </>
  );
}

function FileWay({ onFile }: { onFile: (file: File) => void }) {
  const [over, setOver] = useState(false);
  return (
    <label
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const file = e.dataTransfer.files[0]; if (file) onFile(file); }}
      className={`block cursor-pointer rounded-xl border-2 border-dashed bg-white px-6 py-10 text-center focus-within:outline focus-within:outline-2 focus-within:outline-blue-600 ${over ? 'border-blue-600 bg-blue-50' : 'border-slate-500 hover:border-blue-600'}`}
    >
      <FileUp className="w-9 h-9 mx-auto text-blue-600" aria-hidden="true" />
      <span className="mt-3 block text-lg font-semibold">Choose your file</span>
      <span className="hidden md:block text-slate-700">or drop it here</span>
      <input
        type="file" accept=".csv,.tsv,.txt,.xlsx,.xlsm,.xls" className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Lets the same file be chosen again after it has been corrected.
          e.target.value = '';
          if (file) onFile(file);
        }}
      />
    </label>
  );
}

function PasteWay({ text, setText, onPaste }: { text: string; setText: (text: string) => void; onPaste: () => void }) {
  return (
    <form onSubmit={(e) => { e.preventDefault(); onPaste(); }}>
      <label htmlFor="paste" className="field-label">One person on each line</label>
      <textarea id="paste" rows={8} required value={text} onChange={(e) => setText(e.target.value)} placeholder={'Anjali 98470 00000\nRahul 98950 00000'} className="input-field" />
      <button disabled={!text.trim()} className="btn-primary mt-3">Check the list</button>
    </form>
  );
}

function SheetWay({ url, setUrl, onUrl }: { url: string; setUrl: (url: string) => void; onUrl: () => void }) {
  return (
    <form onSubmit={(e) => { e.preventDefault(); onUrl(); }}>
      <ol className="list-decimal pl-6 mb-4 space-y-1">
        <li>In your Sheet, tap Share.</li>
        <li>Under General access, choose “Anyone with the link”.</li>
        <li>Copy the link and paste it here.</li>
      </ol>
      <label htmlFor="sheet-url" className="field-label">Sheet link</label>
      <input id="sheet-url" type="text" inputMode="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/…" className="input-field" />
      <p className="mt-2 text-base text-slate-700">Anyone who has this link can see the Sheet, so do not share the link further.</p>
      <button className="btn-primary mt-3">Check the list</button>
    </form>
  );
}

function OnePerson() {
  const { refresh } = useAuth();
  const empty = { name: '', phone: '', city: '', source: 'walkin', note: '' };
  const [form, setForm] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [key]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setAdded(null);
    try {
      await api('/people', { method: 'POST', body: form });
      setAdded(form.name || form.phone);
      setForm({ ...empty, source: form.source });
      await refresh();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && error !== PHONE_ERROR && <Notice tone="error">{error}</Notice>}
      {added && <Notice tone="success">{added} is on your list. <Link to="/" className="font-semibold underline underline-offset-4">See today’s list</Link></Notice>}
      <div>
        <label htmlFor="new-phone" className="field-label">Phone</label>
        <input id="new-phone" type="tel" required maxLength={30} value={form.phone} onChange={set('phone')} className="input-field" {...phoneProblem(error, 'new-phone')} />
        {error === PHONE_ERROR && <FieldError id="new-phone-error">{error}</FieldError>}
      </div>
      <div>
        <label htmlFor="new-name" className="field-label">Name</label>
        <input id="new-name" maxLength={120} value={form.name} onChange={set('name')} className="input-field" />
      </div>
      <div>
        <label htmlFor="new-source" className="field-label">Where they came from</label>
        <Select
          id="new-source" value={form.source} onChange={(source) => setForm({ ...form, source })}
          options={SOURCES.map((source) => ({ value: source, label: formatSource(source) }))}
        />
      </div>
      <div>
        <label htmlFor="new-note" className="field-label">Note (optional)</label>
        <input id="new-note" maxLength={1000} value={form.note} onChange={set('note')} placeholder="What they asked for" className="input-field" />
      </div>
      <button disabled={busy} className="btn-primary">Add person</button>
    </form>
  );
}

function Choice<T extends string | number>({ label, options, value, onChange }: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label}>
      <p className="field-label" aria-hidden="true">{label}</p>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <button
            key={option.value} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}
            className={option.value === value ? 'btn-primary' : 'btn-secondary'}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const CHATS = ['whatsapp', 'ig', 'fb'].map((source) => ({ value: source, label: formatSource(source) }));
const WHEN = [{ value: 0, label: 'Today' }, { value: 1, label: 'Tomorrow' }, { value: 3, label: 'In 3 days' }, { value: 7, label: 'In a week' }];

/** For the owner copying from a chat, so the number comes first and nothing else is needed. */
function FromChat() {
  const { refresh } = useAuth();
  const empty = { phone: '', name: '', note: '' };
  const [form, setForm] = useState(empty);
  const [source, setSource] = useState('whatsapp');
  const [days, setDays] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [key]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setAdded(null);
    try {
      await api('/people', { method: 'POST', body: { ...form, source, days } });
      const who = form.name.trim() || form.phone;
      setAdded(days === 0 ? `${who} is on your list.` : `${who} will be on your Today list on ${shortDate(inDays(days))}.`);
      setForm(empty);
      setDays(0);
      await refresh();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && error !== PHONE_ERROR && <Notice tone="error">{error}</Notice>}
      {added && <Notice tone="success">{added} <Link to="/" className="font-semibold underline underline-offset-4">See today’s list</Link></Notice>}
      <Choice label="Where did they message you?" options={CHATS} value={source} onChange={setSource} />
      <div>
        <label htmlFor="chat-phone" className="field-label">Phone</label>
        <input
          id="chat-phone" type="tel" required maxLength={30} value={form.phone} onChange={set('phone')}
          onPaste={(e) => {
            const phone = numberIn(e.clipboardData.getData('text'));
            if (!phone) return;
            e.preventDefault();
            setForm({ ...form, phone });
          }}
          placeholder="Paste or type the number" className="input-field"
          aria-describedby={source === 'whatsapp' ? undefined : 'chat-phone-help'}
          {...phoneProblem(error, 'chat-phone')}
        />
        {error === PHONE_ERROR && <FieldError id="chat-phone-error">{error}</FieldError>}
        {source !== 'whatsapp' && (
          <p id="chat-phone-help" className="mt-2 text-base text-slate-700">{formatSource(source)} does not show numbers. Ask for it in the chat.</p>
        )}
      </div>
      <div>
        <label htmlFor="chat-name" className="field-label">Name (optional)</label>
        <input id="chat-name" maxLength={120} value={form.name} onChange={set('name')} className="input-field" />
      </div>
      <div>
        <label htmlFor="chat-note" className="field-label">What do they want? (optional)</label>
        <input id="chat-note" maxLength={1000} value={form.note} onChange={set('note')} placeholder="Blue sofa" className="input-field" />
      </div>
      <Choice label="When should you follow up?" options={WHEN} value={days} onChange={setDays} />
      <button disabled={busy} className="btn-primary min-h-14 text-lg">Add person</button>
    </form>
  );
}

const COLUMNS: { key: 'name' | 'phone' | 'source' | 'created_at' | 'status' | 'city' | 'note' | 'order_value'; label: string }[] = [
  { key: 'name', label: 'Name' },
  { key: 'phone', label: 'Phone' },
  { key: 'source', label: 'Where they came from' },
  { key: 'created_at', label: 'Enquiry date' },
  { key: 'status', label: 'Result' },
  { key: 'city', label: 'City' },
  { key: 'note', label: 'Notes or remarks' },
  { key: 'order_value', label: 'Sale amount' },
];
const RESULT_LABELS: Record<string, string> = { won: 'Bought', lost: 'Not interested', no_response: 'No answer', junk: 'Fake or wrong number' };

function Review({ draft, error, onBack, onAdd }: {
  draft: Draft;
  error: string | null;
  onBack: () => void;
  onAdd: (mapping: ColumnMapping) => Promise<void>;
}) {
  const [mapping, setMapping] = useState(draft.mapping);
  const phoneIndex = draft.headers.indexOf(mapping.phone);
  const withPhone = draft.rows.findIndex((row) => phoneKey(row[phoneIndex] ?? ''));
  const phoneFound = withPhone >= 0;
  // From the first person with a number, when the list starts with a few without one.
  const from = withPhone > 2 ? withPhone : 0;
  const sample = mapRowsToLeadsWithHeaders(draft.headers, draft.rows.slice(from, from + 3), mapping);
  const shortened = draft.rows.filter((row) => isShortened(row[phoneIndex] ?? '')).length;
  const statusIndex = draft.headers.indexOf(mapping.status);
  const learned = statusIndex >= 0 && draft.rows.some((row) => RESOLVED_STATUSES.includes(normalizeStatus(row[statusIndex] ?? '')));

  return (
    <>
      <h1 className="page-title">Does this look right?</h1>
      <p className="mt-1 text-slate-700">{draft.total.toLocaleString('en-IN')} rows found. {from > 0 ? 'Here are the first with a phone number.' : 'Here are the first few.'}</p>
      <div className="mt-4 space-y-4">
        {draft.note && <Notice tone="info">{draft.note}</Notice>}
        {error && <Notice tone="error">{error}</Notice>}
        {!phoneFound && shortened === 0 && (
          <Notice tone="error">No phone numbers found{draft.rows.length < draft.total ? ' in the first rows' : ''}. Choose the phone column below, or add phone numbers to your list.</Notice>
        )}
        {shortened > 0 && (
          <Notice tone="error">
            Excel has shortened {shortened === 1 ? 'one phone number' : `${shortened} phone numbers`} to something like
            9.85E+09, so the real digits are gone from this file. In your original sheet, select the phone column, set
            its format to Number with no decimals, and save it again.
          </Notice>
        )}
        <ul className="card divide-y divide-line">
          {sample.map((lead, i) => (
            <li key={i} className="px-4 py-3">
              <span className="font-semibold">{lead.name === 'Unknown' ? 'No name' : lead.name}</span>
              <span className={`ml-3 ${phoneKey(lead.phone) ? '' : 'text-red-700'}`}>{lead.phone || 'No phone'}</span>
              <span className="block text-base text-slate-700">
                {[
                  statusIndex >= 0 && (RESULT_LABELS[lead.status] ?? 'Still open'),
                  draft.headers.includes(mapping.source) && formatSource(lead.source),
                  lead.created_at && new Date(lead.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
                  lead.city,
                ].filter(Boolean).join(', ')}
              </span>
              {lead.note && <span className="block text-base truncate">Note: {lead.note}</span>}
            </li>
          ))}
        </ul>
        <details className="card px-4 py-3" open={!phoneFound}>
          <summary className="cursor-pointer min-h-7 font-medium">Something wrong? Choose the columns</summary>
          <div className="mt-3 grid sm:grid-cols-2 gap-3">
            {COLUMNS.map(({ key, label }) => (
              <div key={key}>
                <label htmlFor={`column-${key}`} className="field-label">{label}</label>
                <Select
                  id={`column-${key}`}
                  value={draft.headers.includes(mapping[key] ?? '') ? mapping[key]! : ''}
                  onChange={(header) => setMapping({ ...mapping, [key]: header })}
                  options={[{ value: '', label: 'Not in my list' }, ...draft.headers.map((header) => ({ value: header, label: header }))]}
                />
              </div>
            ))}
          </div>
        </details>
        <p className="text-slate-700">
          {learned
            ? 'Past results in this list will help rank everyone else.'
            : 'There are no past results in this list, so people are ranked by where they came from and how recent they are.'}
        </p>
        <div className="flex flex-wrap gap-3">
          <button onClick={() => void onAdd(mapping)} disabled={!phoneFound && draft.rows.length === draft.total} className="btn-primary min-h-14 text-lg">
            Yes, add them
          </button>
          <button onClick={onBack} className="btn-secondary min-h-14">Start again</button>
        </div>
      </div>
    </>
  );
}

function Done({ summary, onMore }: { summary: ImportSummary; onMore: () => void }) {
  const navigate = useNavigate();
  const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
  const details = [
    summary.updated > 0 && `${count(summary.updated, 'person was', 'people were')} already on your list and ${summary.updated === 1 ? 'was' : 'were'} updated.`,
    summary.history > 0 && `${count(summary.history, 'past result', 'past results')} saved to improve the ranking. These do not use up your plan.`,
    summary.repeats > 0 && `${count(summary.repeats, 'repeat enquiry was', 'repeat enquiries were')} merged, so nobody is called twice.`,
    summary.noPhone > 0 && `${count(summary.noPhone, 'row was', 'rows were')} left out without a usable phone number.`,
    summary.blocked && `${count(summary.overLimit, 'new person was', 'new people were')} not added. ${summary.blocked}`,
    summary.overLimit > 0 && !summary.blocked && `${count(summary.overLimit, 'person did', 'people did')} not fit in this month’s plan. The newest enquiries were added first.`,
  ].filter(Boolean);
  return (
    <>
      <h1 className="page-title">{count(summary.added, 'new person', 'new people')} on your list</h1>
      {details.length > 0 && <ul className="mt-4 space-y-2 list-disc pl-5">{details.map((line) => <li key={String(line)}>{line}</li>)}</ul>}
      <div className="mt-6 flex flex-wrap gap-3">
        <button onClick={() => navigate('/')} className="btn-primary min-h-14 text-lg">See today’s list</button>
        <button onClick={onMore} className="btn-secondary min-h-14">Add more</button>
        {summary.overLimit > 0 && <button onClick={() => navigate('/settings#plan')} className="btn-secondary min-h-14">See plans</button>}
      </div>
    </>
  );
}
