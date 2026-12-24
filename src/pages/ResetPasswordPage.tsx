import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import BrandLogo from '@/components/BrandLogo';
import { PasswordInput } from '@/components/PasswordInput';
import { Notice } from '@/components/ui';
import { api, ApiError, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { passwordProblem } from '@/lib/password';
import type { Account } from '@/types';

/** Opened from the link in a password email. */
export default function ResetPasswordPage() {
  const { setAccount } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linkFailed, setLinkFailed] = useState(!params.get('token'));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const problem = passwordProblem(password);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      setAccount(await api<Account>('/auth/reset', { method: 'POST', body: { token: params.get('token'), password } }));
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorText(err));
      setLinkFailed(err instanceof ApiError && err.status === 410);
      setBusy(false);
    }
  }

  return (
    <div className="min-h-dvh grid place-content-center p-4 sm:grid-cols-[minmax(0,26rem)]">
      <div className="mb-6"><BrandLogo size={36} /></div>
      <form onSubmit={submit} className="card p-5 sm:p-7 space-y-4">
        <h1 className="text-2xl font-semibold">Choose a new password</h1>
        {(error || linkFailed) && (
          <Notice tone="error">
            {error ?? 'This link is incomplete. Open it from the email again.'}
            {linkFailed && <> <Link to="/login" className="font-semibold underline">Sign in or ask for a new link</Link></>}
          </Notice>
        )}
        <PasswordInput id="new-password" label="New password" isNew value={password} onChange={setPassword} />
        <button disabled={busy || linkFailed} className="btn-primary w-full min-h-12">Save and sign in</button>
      </form>
    </div>
  );
}
