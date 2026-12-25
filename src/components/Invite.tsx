import { useEffect, useState } from 'react';
import { Notice } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { whatsappShareHref } from '@/lib/display';
import { INVITED_TRIAL_DAYS, TRIAL_DAYS } from '@/lib/trial';

export function Invite() {
  const [invite, setInvite] = useState<{ code: string; joined: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ code: string; joined: number }>('/invite', { method: 'POST', body: {} })
      .then(setInvite)
      .catch((err) => setError(errorText(err)));
  }, []);

  const link = invite ? `${window.location.origin}/signup?invite=${invite.code}` : '';
  const message = `I use LeadScore to know which customers to message each day. This link gives you ${INVITED_TRIAL_DAYS} days free: ${link}`;
  return (
    <>
      <p>
        Know a shop that forgets to follow up? They get {INVITED_TRIAL_DAYS} free days with your link instead of {TRIAL_DAYS}.
      </p>
      {error && <div className="mt-3"><Notice tone="error">{error}</Notice></div>}
      {invite && (
        <>
          <input aria-label="Invite link" readOnly value={link} onFocus={(e) => e.target.select()} className="input-field mt-3" />
          <div className="mt-3 flex flex-wrap gap-3">
            <a href={whatsappShareHref(message)} target="_blank" rel="noopener noreferrer" className="btn-chat">Send on WhatsApp</a>
            <button
              className="btn-secondary"
              onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true)).catch(() => setError('Copying is blocked here. Select the link and copy it.'))}
            >
              {copied ? 'Copied' : 'Copy link'}
            </button>
          </div>
          {invite.joined > 0 && (
            <p className="mt-3">{invite.joined} {invite.joined === 1 ? 'business has' : 'businesses have'} joined with your link.</p>
          )}
        </>
      )}
    </>
  );
}
