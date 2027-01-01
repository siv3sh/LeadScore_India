import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Select } from '@/components/Select';
import { InstallSettings } from '@/components/InstallApp';
import { Invite } from '@/components/Invite';
import { MetaAds } from '@/components/MetaAds';
import Plans from '@/components/Plans';
import { PasswordInput } from '@/components/PasswordInput';
import { MorningEmail, ReminderSettings } from '@/components/Reminder';
import { Notice } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { passwordProblem } from '@/lib/password';
import { COMPANY, LEGAL_LINKS, SUPPORT_CHAT_URL } from '@/lib/company';
import { relativeDay } from '@/lib/display';
import { DEFAULT_CUSTOM_MESSAGE, LANGUAGES, whatsappTemplateMessage } from '@/lib/outreach';
import { rememberUnanswered } from '@/lib/unanswered';
import { PLANS, type Account, type ImportSummary, type Language } from '@/types';

export default function SettingsPage() {
  const { account, signOut } = useAuth();
  const location = useLocation();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const section = location.hash && document.getElementById(location.hash.slice(1));
    if (!section) return;
    if (section instanceof HTMLDetailsElement) section.open = true;
    section.scrollIntoView();
  }, [location]);

  if (!account) return null;
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <h1 className="page-title">Settings</h1>
        <button onClick={() => signOut().catch((err) => setError(errorText(err)))} className="btn-secondary">
          Sign out
        </button>
      </div>
      <p className="mt-1 text-slate-700">{account.email}</p>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="card mt-5">
      <Section id="business" title="Your business" now={account.businessName}><Business account={account} /></Section>
      <Section id="app" title="Get the app"><InstallSettings /></Section>
      <Section id="reminder" title="Reminders"><ReminderSettings />{account.morningMail !== null && <MorningEmail account={account} />}</Section>
      <Section id="plan" title="Plan" now={PLANS.find(({ id }) => id === account.plan)?.name}><Plans /></Section>
      <Section id="invite" title="Invite another business"><Invite /></Section>
      {account.adsReady ? (
        <Section id="ads" title="Instagram and Facebook ads"><MetaAds /></Section>
      ) : (
        <div id="ads" className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 border-b border-line bg-page px-5 py-3 text-slate-600">
          <h2 className="text-lg font-semibold">Instagram and Facebook ads</h2>
          <span className="text-base">Coming soon</span>
        </div>
      )}
      <Section id="sheet" title="Google Sheet" now={account.sheet ? 'Connected' : undefined}><GoogleSheet account={account} /></Section>
      <Section id="password" title="Password">
        {account.hasPassword ? <Password /> : <p>You sign in with Google. To use a password as well, sign out and choose “Forgot your password?”.</p>}
      </Section>
      <Section id="data" title="Your data"><YourData /></Section>
      <Section id="help" title="Help">
        <p>
          <a className="link" href={SUPPORT_CHAT_URL} target="_blank" rel="noopener noreferrer">WhatsApp {COMPANY.supportWhatsApp}</a>, email <a className="link" href={`mailto:${COMPANY.supportEmail}`}>{COMPANY.supportEmail}</a> or call{' '}
          <a className="link" href={`tel:${COMPANY.supportPhone.replace(/\s/g, '')}`}>{COMPANY.supportPhone}</a>.
        </p>
        <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1">
          {LEGAL_LINKS.map(({ to, label }) => <Link key={to} to={to} className="link">{label}</Link>)}
        </p>
      </Section>
      </div>
    </>
  );
}

/** Closed until tapped, so the page reads as a short menu. */
function Section({ id, title, now, children }: { id: string; title: string; now?: string; children: ReactNode }) {
  return (
    <details id={id} className="group border-b border-line last:border-b-0 scroll-mt-5">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-5 py-3 focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden">
        <h2 className="text-lg font-semibold shrink-0">{title}</h2>
        <span className="min-w-0 flex-1 truncate text-right text-base text-slate-700">{now}</span>
        <ChevronDown className="w-5 h-5 shrink-0 text-slate-500 group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="px-5 pb-5 pt-1">{children}</div>
    </details>
  );
}

function Business({ account }: { account: Account }) {
  const { setAccount } = useAuth();
  const [form, setForm] = useState({
    businessName: account.businessName,
    dailyGoal: String(account.dailyGoal),
    language: account.language,
    customMessage: account.customMessage ?? '',
  });
  const [state, setState] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setState(null);
    setForm({ ...form, [key]: e.target.value });
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      setAccount(await api<Account>('/me', { method: 'PATCH', body: { ...form, dailyGoal: Number(form.dailyGoal) } }));
      setState({ tone: 'success', text: 'Saved.' });
    } catch (err) {
      setState({ tone: 'error', text: errorText(err) });
    }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <div>
        <label htmlFor="set-name" className="field-label">Business name</label>
        <input id="set-name" required maxLength={80} value={form.businessName} onChange={set('businessName')} className="input-field" />
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="set-goal" className="field-label">People to contact each day</label>
          <input id="set-goal" type="number" inputMode="numeric" required min={5} max={100} value={form.dailyGoal} onChange={set('dailyGoal')} className="input-field" />
        </div>
        <div>
          <label htmlFor="set-language" className="field-label">Message language</label>
          <Select
            id="set-language" value={form.language} onChange={(language) => { setState(null); setForm({ ...form, language }); }}
            options={LANGUAGES.map(({ id, label }) => ({ value: id, label }))}
          />
        </div>
      </div>
      <p lang={form.language} className="rounded-xl rounded-tl-none bg-chat-light px-4 py-3 text-green-950">
        {whatsappTemplateMessage(form.customMessage ? 'custom' : 'follow_up', form.language as Language, 'Anjali', form.businessName || 'your business', form.customMessage)}
      </p>
      <div>
        <label htmlFor="set-message" className="field-label">Your own first message (optional)</label>
        <textarea id="set-message" rows={3} maxLength={500} value={form.customMessage} onChange={set('customMessage')} placeholder={DEFAULT_CUSTOM_MESSAGE} className="input-field" />
        <p className="mt-1 text-base text-slate-700">{'{name}'} and {'{business}'} are filled in for you.</p>
      </div>
      {state && <Notice tone={state.tone}>{state.text}</Notice>}
      <button className="btn-primary">Save</button>
    </form>
  );
}

function GoogleSheet({ account }: { account: Account }) {
  const { refresh } = useAuth();
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  if (!account.sheet) {
    return (
      <>
        <p>Connect the Sheet where your enquiries arrive, and new ones join your list by themselves.</p>
        <Link to="/add?way=sheet" className="btn-secondary mt-3">Connect a Sheet</Link>
      </>
    );
  }

  async function run(action: () => Promise<string>) {
    setBusy(true);
    try {
      setState({ tone: 'success', text: await action() });
    } catch (err) {
      setState({ tone: 'error', text: errorText(err) });
    }
    await refresh();
    setBusy(false);
  }
  const sync = () => run(async () => {
    const { added } = await api<ImportSummary>('/sheet/sync', { method: 'POST' });
    return added === 0 ? 'Up to date.' : `${added} new ${added === 1 ? 'person' : 'people'} added.`;
  });
  const disconnect = () => run(async () => {
    await api('/sheet', { method: 'DELETE' });
    return 'Disconnected.';
  });

  return (
    <>
      <p>
        Connected.{account.sheet.syncedAt && ` Last checked ${relativeDay(account.sheet.syncedAt)}.`} Your people stay here if you disconnect.
      </p>
      {state && <div className="mt-3"><Notice tone={state.tone}>{state.text}</Notice></div>}
      {account.sheet.error && account.sheet.error !== state?.text && <div className="mt-3"><Notice tone="error">{account.sheet.error}</Notice></div>}
      <div className="mt-3 flex flex-wrap gap-3">
        <button onClick={() => void sync()} disabled={busy} className="btn-primary">{busy ? 'Checking…' : 'Check for new people'}</button>
        <button onClick={() => void disconnect()} disabled={busy} className="btn-secondary">Disconnect</button>
      </div>
    </>
  );
}

export function Password() {
  const { account, setAccount } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [state, setState] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const problem = passwordProblem(next, account?.email);
    setPasswordError(problem);
    setState(null);
    if (problem) return;
    try {
      setAccount(await api<Account>('/me/password', { method: 'POST', body: { current, next } }));
      setCurrent('');
      setNext('');
      setState({ tone: 'success', text: 'Password changed. Other devices were signed out.' });
    } catch (err) {
      setState({ tone: 'error', text: errorText(err) });
    }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <div className="grid sm:grid-cols-2 gap-4">
        <PasswordInput id="pw-current" label="Current password" value={current} onChange={setCurrent} />
        <PasswordInput id="pw-next" label="New password" isNew error={passwordError} value={next} onChange={setNext} />
      </div>
      {state && <Notice tone={state.tone}>{state.text}</Notice>}
      <button className="btn-secondary">Change password</button>
    </form>
  );
}

function YourData() {
  const { account, setAccount } = useAuth();
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function remove(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api('/me/delete', { method: 'POST', body: { password } });
      // It can hold a customer's name and number.
      rememberUnanswered('', null);
      navigate('/', { replace: true });
      setAccount(null);
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <a href="/api/people/export" download className="btn-secondary">Download everyone as CSV</a>
        {!deleting && <button onClick={() => setDeleting(true)} className="min-h-11 px-2 text-red-700 underline underline-offset-4">Delete my account</button>}
      </div>
      {deleting && (
        <form onSubmit={remove} className="mt-4 space-y-3">
          <p>This deletes your account and everyone on your list. It cannot be undone.</p>
          {error && <Notice tone="error">{error}</Notice>}
          <label htmlFor="delete-password" className="field-label">{account?.hasPassword === false ? 'Type your email address to confirm' : 'Enter your password to confirm'}</label>
          <input id="delete-password" type={account?.hasPassword === false ? 'email' : 'password'} required autoComplete={account?.hasPassword === false ? 'off' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} className="input-field" />
          <div className="flex gap-3">
            <button className="btn-primary !bg-red-700">Delete account</button>
            <button type="button" onClick={() => setDeleting(false)} className="btn-secondary">Keep it</button>
          </div>
        </form>
      )}
    </>
  );
}
