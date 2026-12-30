import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Notice } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { relativeDay } from '@/lib/display';
import type { MetaView } from '@/types';

const AFTER: Record<string, { tone: 'error' | 'success'; text: string }> = {
  connected: { tone: 'success', text: 'Connected. New leads from your ads will join your list by themselves.' },
  none: { tone: 'error', text: 'Facebook did not share a Page. Try again, choose “Edit settings” if Facebook offers it, and tick the Page your ads use. You must be an admin of that Page.' },
  permissions: { tone: 'error', text: 'Facebook did not give LeadScore every permission it needs. Try again, choose “Edit settings” if Facebook offers it, and leave everything switched on.' },
  refused: { tone: 'error', text: 'Facebook shared your Page but would not send its leads here. Check that you have full control of the Page, then try again.' },
  cancelled: { tone: 'error', text: 'Facebook was closed before it finished, so nothing was connected.' },
  failed: { tone: 'error', text: 'Facebook did not finish connecting. Please try again.' },
};

export function MetaAds() {
  const after = AFTER[useSearchParams()[0].get('meta') ?? ''];
  const [meta, setMeta] = useState<MetaView | null>(null);
  const [disconnected, setDisconnected] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<MetaView>('/meta').then(setMeta).catch((err) => setError(errorText(err)));
  }, []);

  async function disconnect() {
    setError(null);
    try {
      setMeta(await api<MetaView>('/meta', { method: 'DELETE' }));
      setDisconnected(true);
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div className="space-y-3">
      {error && <Notice tone="error">{error}</Notice>}
      {after && !disconnected && <Notice tone={after.tone}>{after.text}</Notice>}
      {meta && meta.pages.length === 0 && (
        <p>
          {meta.available
            ? 'If your ads use a Meta lead form, connect your Page once. Each new lead joins your list by itself, ready to call.'
            : 'Automatic leads from Meta ads are coming soon. Until then, create your enquiry form and use its link in your ad.'}
        </p>
      )}
      {meta?.pages.map((page) => (
        <div key={page.id}>
          <p>
            <span className="font-medium">{page.name}</span>{page.error ? '.' : ' is connected.'}{' '}
            {!page.error && page.forms ? `${page.forms} lead ${page.forms === 1 ? 'form' : 'forms'} found. ` : ''}
            {page.lastLeadAt ? `Last lead ${relativeDay(page.lastLeadAt)}.` : 'No leads yet.'}
          </p>
          {!page.error && page.forms === 0 && (
            <div className="mt-2">
              <Notice tone="error">This Page has no lead form in use, so no leads will arrive. Create one in Meta Ads Manager when you make your ad.</Notice>
            </div>
          )}
          {page.error && <div className="mt-2"><Notice tone="error">{page.error}</Notice></div>}
        </div>
      ))}
      {meta && (
        <div className="flex flex-wrap gap-3">
          {meta.available ? (
            // A full page visit, since the next stop is Facebook.
            <a href="/api/meta/connect" className={meta.pages.length > 0 ? 'btn-secondary' : 'btn-primary'}>
              {meta.pages.length > 0 ? 'Connect again or add a Page' : 'Connect Facebook and Instagram'}
            </a>
          ) : (
            <Link to="/add?way=form" className="btn-secondary">Create an enquiry form</Link>
          )}
          {meta.pages.length > 0 && <button onClick={() => void disconnect()} className="btn-secondary">Disconnect</button>}
        </div>
      )}
    </div>
  );
}
