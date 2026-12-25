import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import BrandLogo from '@/components/BrandLogo';
import { Notice } from '@/components/ui';
import { api, errorText } from '@/lib/api';

/** Asks for a tap, because mail programs open links by themselves to check them. */
export default function StopEmailsPage() {
  const code = useSearchParams()[0].get('code') ?? '';
  const [stopped, setStopped] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="min-h-dvh grid place-content-center p-4 sm:grid-cols-[minmax(0,26rem)]">
      <div className="mb-6"><BrandLogo size={36} /></div>
      <div className="card p-5 sm:p-7 space-y-4">
        <h1 className="text-2xl font-semibold">{stopped ? 'Emails stopped' : 'Stop these emails?'}</h1>
        {error && <Notice tone="error">{error}</Notice>}
        {stopped ? (
          <p>You can turn them on again in Settings. <Link to="/" className="link">Open LeadScore</Link></p>
        ) : (
          <>
          <p>You will get no more morning or new-enquiry emails. Password emails still work.</p>
          <button
            className="btn-primary w-full min-h-12"
            onClick={() =>
              void api(`/mail/stop?code=${encodeURIComponent(code)}`, { method: 'POST', body: {} })
                .then(() => setStopped(true)).catch((err) => setError(errorText(err)))
            }
          >
            Stop emails
          </button>
          </>
        )}
      </div>
    </div>
  );
}
