import { useEffect, useState } from 'react';
import { Bell } from 'lucide-react';
import { Notice } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { Account } from '@/types';
import { isIPhone, reminderState, turnOffReminder, turnOnReminder, type ReminderState } from '@/lib/reminder';

/** The settings for this device's morning reminder and new-enquiry alerts. */
export function ReminderSettings() {
  const [state, setState] = useState<ReminderState | null>(null);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void reminderState().then(setState);
  }, []);

  async function run(action: () => Promise<string | null>) {
    setBusy(true);
    try {
      const text = await action();
      setMessage(text ? { tone: 'success', text } : null);
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(err) });
    }
    setState(await reminderState());
    setBusy(false);
  }

  return (
    <>
      <p>A notification each morning with how many people to contact, and one when a new enquiry arrives through your form.</p>
      {state === 'unsupported' && (
        <p className="mt-3">
          {isIPhone()
            ? 'On iPhone, first tap Share in Safari, choose “Add to Home Screen”, and open LeadScore from there.'
            : 'This browser does not support notifications. Chrome on your phone does.'}
        </p>
      )}
      {state === 'blocked' && (
        <p className="mt-3">Notifications are blocked for this site. Allow them in your browser’s site settings, then come back here.</p>
      )}
      {message && <div className="mt-3"><Notice tone={message.tone}>{message.text}</Notice></div>}
      <div className="mt-3 flex flex-wrap gap-3">
        {state === 'off' && (
          <button
            disabled={busy} className="btn-primary"
            onClick={() => void run(async () => ((await turnOnReminder()) === 'on' ? 'On for this device.' : null))}
          >
            Turn on for this device
          </button>
        )}
        {state === 'on' && (
          <>
            <button
              disabled={busy} className="btn-primary"
              onClick={() => void run(async () => {
                await api('/push/test', { method: 'POST' });
                return 'Sent. It should appear in a few seconds.';
              })}
            >
              Send a test
            </button>
            <button disabled={busy} className="btn-secondary" onClick={() => void run(async () => { await turnOffReminder(); return 'Off for this device.'; })}>
              Turn off
            </button>
          </>
        )}
      </div>
    </>
  );
}

/** The same morning message by email, for people whose phone cannot show notifications. */
export function MorningEmail({ account }: { account: Account }) {
  const { setAccount } = useAuth();
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<string>) {
    setBusy(true);
    try {
      setMessage({ tone: 'success', text: await action() });
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(err) });
    }
    setBusy(false);
  }
  const turn = (morningMail: boolean) => run(async () => {
    setAccount(await api<Account>('/me', { method: 'PATCH', body: { morningMail } }));
    return morningMail ? 'Emails are on.' : 'Emails are off.';
  });

  return (
    <div className="mt-6">
      <h3 className="font-semibold">By email</h3>
      <p>
        {!account.morningMail
          ? 'Emails are off.'
          : account.emailConfirmed
            ? `Sent to ${account.email} on mornings when there is someone to contact, and when an enquiry arrives while no phone has notifications on. Morning emails pause if you have not opened LeadScore for two weeks.`
            : `First confirm that ${account.email} is yours. Tap below, then open the link we send.`}
      </p>
      {message && <div className="mt-3"><Notice tone={message.tone}>{message.text}</Notice></div>}
      <div className="mt-3 flex flex-wrap gap-3">
        {account.morningMail && (
          <button
            disabled={busy} className="btn-secondary"
            onClick={() => void run(async () => {
              await api('/mail/test', { method: 'POST', body: {} });
              return 'Sent. Check your inbox, and Spam if it is not there.';
            })}
          >
            {account.emailConfirmed ? 'Email me now' : 'Send the link'}
          </button>
        )}
        <button disabled={busy} className="btn-secondary" onClick={() => void turn(!account.morningMail)}>
          {account.morningMail ? 'Turn off' : 'Turn on'}
        </button>
      </div>
    </div>
  );
}

/** Offered once the day's work is done, when tomorrow is on their mind. */
export function ReminderOffer() {
  const [state, setState] = useState<ReminderState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [justSet, setJustSet] = useState(false);

  useEffect(() => {
    void reminderState().then(setState);
  }, []);

  if (justSet) return <Notice tone="success">Done. You will get a reminder in the morning.</Notice>;
  if (state !== 'off') return null;
  return (
    <div className="card p-5">
      <p className="flex items-center gap-2 font-semibold"><Bell className="w-5 h-5 text-blue-600" aria-hidden="true" />Want a reminder tomorrow morning?</p>
      {error && <div className="mt-3"><Notice tone="error">{error}</Notice></div>}
      <button
        className="btn-secondary mt-3"
        onClick={() =>
          void turnOnReminder()
            .then((next) => { setState(next); setJustSet(next === 'on'); })
            .catch((err) => setError(errorText(err)))
        }
      >
        Remind me
      </button>
    </div>
  );
}
