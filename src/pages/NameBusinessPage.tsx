import { useState } from 'react';
import BrandLogo from '@/components/BrandLogo';
import { Notice } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { Account } from '@/types';

/** After a first Google sign-in, which does not say what the business is called. */
export default function NameBusinessPage() {
  const { setAccount } = useAuth();
  const [businessName, setBusinessName] = useState('');
  const [error, setError] = useState<string | null>(null);

  function save(e: React.FormEvent) {
    e.preventDefault();
    api<Account>('/me', { method: 'PATCH', body: { businessName } }).then(setAccount).catch((err) => setError(errorText(err)));
  }

  return (
    <div className="min-h-dvh grid place-content-center p-4 sm:grid-cols-[minmax(0,26rem)]">
      <div className="mb-6"><BrandLogo size={36} /></div>
      <form onSubmit={save} className="card p-5 sm:p-7 space-y-4">
        <h1 className="text-2xl font-semibold">What is your business called?</h1>
        {error && <Notice tone="error">{error}</Notice>}
        <div>
          <label htmlFor="business" className="field-label">Business name</label>
          <input id="business" required maxLength={80} autoFocus autoComplete="organization" value={businessName} onChange={(e) => setBusinessName(e.target.value)} className="input-field" />
          <p className="mt-1 text-base text-slate-700">Used to sign your WhatsApp messages.</p>
        </div>
        <button className="btn-primary w-full min-h-12">Continue</button>
      </form>
    </div>
  );
}
