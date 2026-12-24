import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import BrandLogo from '@/components/BrandLogo';
import { Notice } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { Account } from '@/types';

/** Opened from the link in a password email. */
export default function ResetPasswordPage() {
  const { setAccount } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setAccount(await api<Account>('/auth/reset', { method: 'POST', body: { token: params.get('token'), password } }));
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <div className="min-h-dvh grid place-content-center p-4 sm:grid-cols-[minmax(0,26rem)]">
      <div className="mb-6"><BrandLogo size={36} /></div>
      <form onSubmit={submit} className="card p-5 sm:p-7 space-y-4">
        <h1 className="text-2xl font-semibold">Choose a new password</h1>
        {error && (
          <Notice tone="error">
            {error} <Link to="/login" className="font-semibold underline">Sign in or ask for a new link</Link>
          </Notice>
        )}
        <div>
          <label htmlFor="new-password" className="field-label">New password</label>
          <input id="new-password" type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="input-field" />
          <p className="mt-1 text-base text-slate-700">At least 8 characters.</p>
        </div>
        <button disabled={busy} className="btn-primary w-full min-h-12">Save and sign in</button>
      </form>
    </div>
  );
}
