import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ShopPage } from '@/components/Shop';
import BrandLogo from '@/components/BrandLogo';
import { PasswordInput } from '@/components/PasswordInput';
import { Notice } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { COMPANY, LEGAL_LINKS } from '@/lib/company';
import { isInAppBrowser } from '@/lib/inAppBrowser';
import { passwordProblem } from '@/lib/password';
import { INVITED_TRIAL_DAYS, TRIAL_DAYS } from '@/lib/trial';
import { PLANS, type Account, type SignInOptions } from '@/types';

/** Google's own colours, as its sign-in button rules ask. */
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="w-5 h-5" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

export default function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const { setAccount, expired } = useAuth();
  const [form, setForm] = useState({ businessName: '', email: '', password: '' });
  const [forgot, setForgot] = useState(false);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(() => {
    const google = new URLSearchParams(window.location.search).get('google');
    if (google === 'paused') return `This account is paused. Email ${COMPANY.supportEmail} for help.`;
    return google ? 'Google sign-in did not finish. Please try again.' : null;
  });
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [params] = useSearchParams();
  const invite = params.get('invite') ?? '';
  const [google, setGoogle] = useState(false);
  const [inviter, setInviter] = useState<string | null>(null);

  useEffect(() => {
    // Without an answer, email and password still work.
    api<SignInOptions>('/auth/options').then((options) => setGoogle(options.google)).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (mode !== 'signup' || !invite) return;
    // An old or mistyped link still allows an ordinary trial.
    api<{ businessName: string } | null>(`/invite/${encodeURIComponent(invite)}`)
      .then((found) => setInviter(found?.businessName ?? null))
      .catch(() => undefined);
  }, [mode, invite]);

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const problem = mode === 'signup' ? passwordProblem(form.password, form.email) : null;
    setPasswordError(problem);
    if (problem) return;
    setBusy(true);
    setError(null);
    try {
      if (forgot) {
        await api('/auth/forgot', { method: 'POST', body: { email: form.email } });
        setSent(true);
        setBusy(false);
        return;
      }
      const account = await api<Account>(`/auth/${mode}`, { method: 'POST', body: { ...form, invite } });
      // This page then has nothing to show, so the router goes on to the page they wanted.
      setAccount(account);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  const title = forgot ? 'Reset your password' : mode === 'signup' ? 'Start your free trial' : 'Welcome back';
  const below = (
    <>
      <p className="mt-5 text-center">
        {mode === 'signup' ? 'Already have an account? ' : 'New here? '}
        <Link to={mode === 'signup' ? '/login' : '/signup'} className="link">
          {mode === 'signup' ? 'Sign in' : 'Start a free trial'}
        </Link>
      </p>
      <p className="mt-6 flex flex-wrap justify-center gap-x-5 gap-y-1 text-base text-slate-700">
        {LEGAL_LINKS.map(({ to, label }) => <Link key={to} to={to} className="hover:underline">{label}</Link>)}
      </p>
    </>
  );
  return (
    <ShopPage name={form.businessName || undefined} top={<Link to="/" className="inline-block rounded-lg focus-visible:outline-white"><BrandLogo size={36} variant="onDark" /></Link>} below={below}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <h1 className="page-title">{title}</h1>
          {mode === 'signup' && (
            <p className="mt-1 text-slate-700">
              {inviter && `${inviter} invited you. `}
              {inviter ? INVITED_TRIAL_DAYS : TRIAL_DAYS} days and {PLANS[0].lead_limit} people. No card needed.
            </p>
          )}
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        {expired && mode === 'login' && !forgot && !error && (
          <Notice tone="info">You were signed out because it has been a while. Sign in to carry on. Your list is safe.</Notice>
        )}
        {sent && <Notice tone="success">If that email has an account, a link is on its way. It works for one hour.</Notice>}
        {google && !forgot && (
          <>
            {isInAppBrowser(navigator.userAgent) ? (
              <Notice tone="info">To use Google, open this page in Chrome or Safari. Google does not allow it inside other apps.</Notice>
            ) : (
              // A full page visit, since the next stop is Google.
              <a href={`/api/auth/google${inviter ? `?invite=${encodeURIComponent(invite)}` : ''}`} className="btn-secondary w-full min-h-12">
                <GoogleMark />
                Continue with Google
              </a>
            )}
            <p className="text-center text-slate-700">or use your email</p>
          </>
        )}
        {mode === 'signup' && (
          <div>
            <label htmlFor="business" className="field-label">Business name</label>
            <input id="business" required maxLength={80} autoComplete="organization" value={form.businessName} onChange={set('businessName')} className="input-field" />
            <p className="mt-1 text-base text-slate-700">Used to sign your WhatsApp messages.</p>
          </div>
        )}
        <div>
          <label htmlFor="email" className="field-label">Email</label>
          <input id="email" type="email" required autoComplete="email" value={form.email} onChange={set('email')} className="input-field" />
        </div>
        {!forgot && (
          <PasswordInput
            id="password" label="Password" isNew={mode === 'signup'} error={passwordError}
            value={form.password} onChange={(password) => setForm({ ...form, password })}
          />
        )}
        <button disabled={busy || sent} className="btn-primary w-full min-h-12">
          {forgot ? 'Email me a link' : mode === 'signup' ? 'Create account' : 'Sign in'}
        </button>
        {mode === 'login' && (
          <button type="button" onClick={() => { setForgot(!forgot); setSent(false); setError(null); }} className="link min-h-11">
            {forgot ? 'Back to sign in' : 'Forgot your password?'}
          </button>
        )}
        {/* Google makes an account the first time, even from the sign-in page. */}
        {(mode === 'signup' || (google && !forgot)) && (
          <p className="text-base text-slate-700">
            By creating an account you accept the <Link to="/terms" className="link">terms</Link> and{' '}
            <Link to="/privacy" className="link">privacy policy</Link>.
          </p>
        )}
      </form>
    </ShopPage>
  );
}
