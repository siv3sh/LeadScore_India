import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { FileUp } from 'lucide-react';
import { FormLink } from '@/components/FormLink';
import { MetaAds } from '@/components/MetaAds';
import { Notice, Spinner } from '@/components/ui';
import { api, apiUpload, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  guessColumnMapping, mapRowsToLeadsWithHeaders, normalizeStatus, parseCSV, phoneKey, RESOLVED_STATUSES, SOURCES,
  type ColumnMapping,
} from '@/lib/csvParser';
import { formatSource } from '@/lib/display';
import { isShortened } from '@/lib/phone';
import { readUploadAsCsv } from '@/lib/spreadsheet';
import type { ImportSummary } from '@/types';

type Way = 'file' | 'paste' | 'sheet' | 'ads' | 'form' | 'one';
const WAYS: { id: Way; label: string }[] = [
  { id: 'file', label: 'File' },
  { id: 'paste', label: 'Paste' },
  { id: 'sheet', label: 'Google Sheet' },
  { id: 'ads', label: 'Instagram and Facebook ads' },
  { id: 'one', label: 'One person' },
  { id: 'form', label: 'My form' },
];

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
  const [way, setWay] = useState<Way>(() => WAYS.find(({ id }) => id === params.get('way'))?.id ?? 'file');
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
    if (rows.length === 0) throw new Error('There are column names but no people underneath.');
    setDraft({
      headers, rows, total: rows.length, note,
      mapping: guessColumnMapping(headers, rows),
      add: (mapping) => apiUpload<ImportSummary>('/import', { csv, mapping }),
    });
  }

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

  return (
    <>
      <h1 className="text-2xl font-semibold">Add people</h1>
      <p className="mt-1 text-slate-700">Only a phone number is needed. A name, source, date and result make the list smarter.</p>
      <div className="flex flex-wrap gap-x-1 mt-4 -mx-3" role="group" aria-label="How to add">
        {WAYS.map(({ id, label }) => (
          <button
            key={id} aria-pressed={id === way}
            onClick={() => { setWay(id); setError(null); }}
            className={`shrink-0 min-h-11 px-3 font-medium border-b-[3px] ${id === way ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-700 hover:text-ink'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="mt-5 space-y-4">
        {error && <Notice tone="error">{error}</Notice>}
        {way === 'file' && <FileWay onFile={(file) => void readFile(file)} />}
        {way === 'paste' && (
          <PasteWay text={pasted} setText={setPasted} onPaste={() => void run('Reading…', async () => review(pasted, null))} />
        )}
        {way === 'sheet' && <SheetWay url={url} setUrl={setUrl} onUrl={() => void readSheet(url)} />}
        {way === 'ads' && <MetaAds />}
        {way === 'one' && <OnePerson />}
        {way === 'form' && account && <FormLink account={account} />}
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
      className={`block cursor-pointer rounded-xl border-2 border-dashed bg-white px-6 py-10 text-center focus-within:outline focus-within:outline-2 focus-within:outline-blue-600 ${over ? 'border-blue-600 bg-blue-50' : 'border-slate-400 hover:border-blue-600'}`}
    >
      <FileUp className="w-9 h-9 mx-auto text-blue-600" aria-hidden="true" />
      <span className="mt-3 block text-lg font-semibold">Choose an Excel or CSV file</span>
      <span className="block text-slate-700">or drop it here</span>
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
      <label htmlFor="paste" className="field-label">Copy rows from Excel or Google Sheets and paste them here</label>
      <textarea id="paste" rows={8} required value={text} onChange={(e) => setText(e.target.value)} placeholder={'Anjali, 98470 00000\nRahul, 98950 00000'} className="input-field" />
      <button disabled={!text.trim()} className="btn-primary mt-3">Check the list</button>
    </form>
  );
}

function SheetWay({ url, setUrl, onUrl }: { url: string; setUrl: (url: string) => void; onUrl: () => void }) {
  return (
    <form onSubmit={(e) => { e.preventDefault(); onUrl(); }}>
      <p className="mb-4">Connect the Sheet where your enquiries arrive. New rows join your list by themselves when you open LeadScore.</p>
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
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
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
      {error && <Notice tone="error">{error}</Notice>}
      {added && <Notice tone="success">{added} is on your list.</Notice>}
      <div>
        <label htmlFor="new-phone" className="field-label">Phone</label>
        <input id="new-phone" type="tel" required maxLength={30} value={form.phone} onChange={set('phone')} className="input-field" />
      </div>
      <div>
        <label htmlFor="new-name" className="field-label">Name</label>
        <input id="new-name" maxLength={120} value={form.name} onChange={set('name')} className="input-field" />
      </div>
      <div>
        <label htmlFor="new-source" className="field-label">Where they came from</label>
        <select id="new-source" value={form.source} onChange={set('source')} className="input-field">
          {SOURCES.map((source) => <option key={source} value={source}>{formatSource(source)}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="new-note" className="field-label">Note (optional)</label>
        <input id="new-note" maxLength={1000} value={form.note} onChange={set('note')} placeholder="What they asked for" className="input-field" />
      </div>
      <button disabled={busy} className="btn-primary">Add person</button>
    </form>
  );
}

const COLUMNS: { key: 'name' | 'phone' | 'source' | 'created_at' | 'status' | 'city' | 'note'; label: string }[] = [
  { key: 'name', label: 'Name' },
  { key: 'phone', label: 'Phone' },
  { key: 'source', label: 'Where they came from' },
  { key: 'created_at', label: 'Enquiry date' },
  { key: 'status', label: 'Result' },
  { key: 'city', label: 'City' },
  { key: 'note', label: 'Notes or remarks' },
];
const RESULT_LABELS: Record<string, string> = { won: 'Bought', lost: 'Not interested', no_response: 'No answer', junk: 'Fake or wrong number' };

function Review({ draft, error, onBack, onAdd }: {
  draft: Draft;
  error: string | null;
  onBack: () => void;
  onAdd: (mapping: ColumnMapping) => Promise<void>;
}) {
  const [mapping, setMapping] = useState(draft.mapping);
  const sample = mapRowsToLeadsWithHeaders(draft.headers, draft.rows.slice(0, 3), mapping);
  const phoneFound = sample.some((lead) => phoneKey(lead.phone));
  const phoneIndex = draft.headers.indexOf(mapping.phone);
  const shortened = draft.rows.filter((row) => isShortened(row[phoneIndex] ?? '')).length;
  const statusIndex = draft.headers.indexOf(mapping.status);
  const learned = statusIndex >= 0 && draft.rows.some((row) => RESOLVED_STATUSES.includes(normalizeStatus(row[statusIndex] ?? '')));

  return (
    <>
      <h1 className="text-2xl font-semibold">Does this look right?</h1>
      <p className="mt-1 text-slate-700">{draft.total.toLocaleString('en-IN')} rows found. Here are the first few.</p>
      <div className="mt-4 space-y-4">
        {draft.note && <Notice tone="info">{draft.note}</Notice>}
        {error && <Notice tone="error">{error}</Notice>}
        {!phoneFound && shortened === 0 && (
          <Notice tone="error">No phone numbers found in the first rows. Choose the phone column below, or add phone numbers to your list.</Notice>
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
                <select
                  id={`column-${key}`} className="input-field"
                  value={draft.headers.includes(mapping[key] ?? '') ? mapping[key] : ''}
                  onChange={(e) => setMapping({ ...mapping, [key]: e.target.value })}
                >
                  <option value="">Not in my list</option>
                  {draft.headers.map((header, i) => <option key={i} value={header}>{header}</option>)}
                </select>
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
          <button onClick={() => void onAdd(mapping)} disabled={!phoneFound} className="btn-primary min-h-14 text-lg">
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
    summary.overLimit > 0 && `${count(summary.overLimit, 'person did', 'people did')} not fit in this month’s plan. The newest enquiries were added first.`,
  ].filter(Boolean);
  return (
    <>
      <h1 className="text-3xl font-semibold leading-tight">{count(summary.added, 'new person', 'new people')} on your list</h1>
      {details.length > 0 && <ul className="mt-4 space-y-2 list-disc pl-5">{details.map((line) => <li key={String(line)}>{line}</li>)}</ul>}
      <div className="mt-6 flex flex-wrap gap-3">
        <button onClick={() => navigate('/')} className="btn-primary min-h-14 text-lg">See today’s list</button>
        <button onClick={onMore} className="btn-secondary min-h-14">Add more</button>
        {summary.overLimit > 0 && <button onClick={() => navigate('/settings#plan')} className="btn-secondary min-h-14">See plans</button>}
      </div>
    </>
  );
}
