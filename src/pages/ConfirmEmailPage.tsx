import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import BrandLogo from '@/components/BrandLogo';
import { Notice } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';

/** Asks for a tap, because mail programs open links by themselves to check them. */
export default function ConfirmEmailPage() {
  const { refresh } = useAuth();
  const code = useSearchParams()[0].get('code') ?? '';
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    try {
      await api(`/mail/confirm?code=${encodeURIComponent(code)}`, { method: 'POST', body: {} });
      setConfirmed(true);
      await refresh();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div className="min-h-dvh grid place-content-center p-4 sm:grid-cols-[minmax(0,26rem)]">
      <div className="mb-6"><BrandLogo size={36} /></div>
      <div className="card p-5 sm:p-7 space-y-4">
        <h1 className="text-2xl font-semibold">{confirmed ? 'Your email is confirmed' : 'Confirm your email'}</h1>
        {error && <Notice tone="error">{error}</Notice>}
        {confirmed ? (
          <Link to="/" className="btn-primary w-full min-h-12">Open LeadScore</Link>
        ) : (
          <>
            <p>You will get your morning list and new-enquiry alerts at this address.</p>
            <button className="btn-primary w-full min-h-12" onClick={() => void confirm()}>Yes, this is my email</button>
          </>
        )}
      </div>
    </div>
  );
}
