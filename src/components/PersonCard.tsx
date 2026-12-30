import { useState } from 'react';
import { CalendarClock, CalendarCheck, Lightbulb, MessageCircle, Phone } from 'lucide-react';
import { LaterCard } from '@/components/Later';
import { Select } from '@/components/Select';
import { Avatar } from '@/components/ui';
import { formatINR, formatSource, relativeDay, shortDate, telLink, whatsappHref } from '@/lib/display';
import { suggestedTemplate, WA_TEMPLATES, whatsappTemplateMessage, type WaTemplateId } from '@/lib/outreach';
import type { Account, LeadView, Outcome } from '@/types';

export function displayName(lead: Pick<LeadView, 'name' | 'phone'>): string {
  return lead.name || lead.phone;
}

/** What has happened so far, in one sentence. */
export function historyText(lead: LeadView): string {
  if (lead.status === 'won') {
    const amount = lead.saleAmount ? ` for ${formatINR(lead.saleAmount)}` : '';
    return `Bought${amount}${lead.closedAt ? ` ${relativeDay(lead.closedAt)}` : ''}`;
  }
  if (lead.status === 'lost') return 'Not interested';
  if (lead.status === 'junk') return 'Fake or wrong number';
  // Back on the list since then: what matters is that they asked again.
  const askedAgain = lead.state === 'ready' && lead.enquiredAt && lead.lastContactedAt && lead.enquiredAt > lead.lastContactedAt;
  if (lead.lastContactedAt && !askedAgain) {
    const how = lead.lastVia === 'call' ? 'You called' : 'You messaged';
    const result = lead.status === 'no_response' ? ', no answer' : '';
    return `${how} ${relativeDay(lead.lastContactedAt)}${result}`;
  }
  return lead.enquiredAt ? `Enquired ${relativeDay(lead.enquiredAt)}` : 'Not contacted yet';
}

interface PersonCardProps {
  lead: LeadView;
  account: Pick<Account, 'businessName' | 'language' | 'customMessage'>;
  onContact: (via: 'whatsapp' | 'call') => void;
  onSkip?: () => void;
  /** Puts them away until a chosen day, without contacting them now. */
  onLater?: (outcome: Outcome) => void;
}

/** The next person to contact: who, why, the message, and two big buttons. */
export function PersonCard({ lead, account, onContact, onSkip, onLater }: PersonCardProps) {
  const [planning, setPlanning] = useState(false);
  const [template, setTemplate] = useState<WaTemplateId>(() =>
    suggestedTemplate(lead, Boolean(account.customMessage))
  );
  const message = whatsappTemplateMessage(
    template, account.language, lead.name, account.businessName, account.customMessage
  );
  // Sample people have no real number, so their buttons only record the action.
  const chat = lead.demo ? '#' : whatsappHref(lead.phone, message);
  const call = lead.demo ? '#' : telLink(lead.phone);
  const open = (via: 'whatsapp' | 'call') => (e: React.MouseEvent) => {
    if (lead.demo) e.preventDefault();
    onContact(via);
  };

  if (planning && onLater) return <LaterCard name={displayName(lead)} onOutcome={onLater} onBack={() => setPlanning(false)} />;
  return (
    <section aria-label={`Next: ${displayName(lead)}`} className="card p-5 sm:p-6">
      <div className="flex items-center gap-3.5">
        <Avatar name={displayName(lead)} className="h-14 w-14 text-2xl" />
        <div className="min-w-0">
          <h2 className="text-[1.65rem] font-bold leading-tight tracking-tight break-words">{displayName(lead)}</h2>
          <p className="text-slate-700">
            {[formatSource(lead.source), lead.city].filter((part) => part && part !== '—').join(', ')}
            {'. '}
            {historyText(lead)}.
          </p>
        </div>
      </div>
      {lead.planned && lead.followUpAt ? (
        <p className="mt-3 flex gap-2 font-semibold">
          <CalendarCheck className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" aria-hidden="true" />
          You chose to follow up {relativeDay(lead.followUpAt) === 'today' ? 'today' : `on ${shortDate(new Date(lead.followUpAt))}`}
        </p>
      ) : lead.reason && (
        <p className="mt-3 flex gap-2">
          <Lightbulb className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
          <span><span className="sr-only">Why now: </span>{lead.reason.replace(/ · /g, ', ')}</span>
        </p>
      )}
      {lead.note && <p className="mt-2 border-l-4 border-amber-400 pl-3 whitespace-pre-wrap [overflow-wrap:anywhere]">{lead.note}</p>}

      <div className="mt-4">
        <p lang={account.language} className="rounded-2xl rounded-tl-md bg-chat-light px-4 py-3 text-green-950">
          {message}
        </p>
        <div className="mt-2 flex items-center gap-2 text-base text-slate-700">
          <label htmlFor="message-choice" className="shrink-0">Change message</label>
          <Select
            id="message-choice" value={template} onChange={setTemplate}
            options={WA_TEMPLATES.map((option) => ({ value: option.id, label: option.label }))}
            className="min-h-11 min-w-0 rounded font-medium text-ink underline underline-offset-4"
          />
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3">
        {chat && (
          <a href={chat} target="_blank" rel="noopener noreferrer" onClick={open('whatsapp')} className="btn-chat min-h-14 !px-2 min-[360px]:text-lg">
            <MessageCircle className="w-5 h-5 min-[360px]:w-6 min-[360px]:h-6" aria-hidden="true" />
            WhatsApp
          </a>
        )}
        {call && (
          <a href={call} onClick={open('call')} className="btn-secondary min-h-14 !px-2 min-[360px]:text-lg">
            <Phone className="w-5 h-5" aria-hidden="true" />
            Call
          </a>
        )}
      </div>
      {onLater && (
        <button onClick={() => setPlanning(true)} className="btn-secondary mt-3 w-full">
          <CalendarClock className="h-5 w-5" aria-hidden="true" />
          Follow up on another day
        </button>
      )}
      {onSkip && (
        <button onClick={onSkip} className="mt-2 min-h-11 text-slate-700 underline underline-offset-4">
          Skip for now
        </button>
      )}
    </section>
  );
}

interface OutcomeCardProps {
  lead: LeadView;
  via: 'whatsapp' | 'call';
  onOutcome: (outcome: Outcome) => void;
  /** Leaves the automatic follow-up in place. */
  onWaiting: () => void;
  /** They opened WhatsApp or the dialler but did nothing there. */
  onCancel?: () => void;
}

/** Asked right after a call or message. One tap moves to the next person. */
export function OutcomeCard({ lead, via, onOutcome, onWaiting, onCancel }: OutcomeCardProps) {
  const [step, setStep] = useState<'ask' | 'bought' | 'later'>('ask');
  const [amount, setAmount] = useState('');
  const name = displayName(lead);

  if (step === 'bought') {
    return (
      <form
        className="card p-5 sm:p-6"
        onSubmit={(e) => {
          e.preventDefault();
          onOutcome({ type: 'bought', amount: amount ? Number(amount) : null });
        }}
      >
        <h2 className="text-2xl font-bold">{name} bought</h2>
        <label htmlFor="amount" className="field-label mt-4">
          How much was the sale? (optional)
        </label>
        <div className="flex items-center gap-2">
          <span className="text-xl">₹</span>
          <input
            id="amount" type="number" inputMode="decimal" step="0.01" min={0} max={1000000000} autoFocus
            value={amount} onChange={(e) => setAmount(e.target.value)} className="input-field text-xl"
          />
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <button type="button" onClick={() => setStep('ask')} className="btn-secondary">
            Back
          </button>
          <button className="btn-primary">Save sale</button>
        </div>
      </form>
    );
  }

  if (step === 'later') return <LaterCard name={name} onOutcome={onOutcome} onBack={() => setStep('ask')} />;

  return (
    <section className="card p-5 sm:p-6" aria-live="polite">
      <h2 className="text-2xl font-bold leading-tight">
        {via === 'call' ? `How did the call with ${name} go?` : `Message sent to ${name}?`}
      </h2>
      <div className="mt-4 grid grid-cols-2 gap-3">
        {via === 'call' ? (
          <button onClick={() => onOutcome({ type: 'no_answer' })} className="btn-secondary min-h-14">
            No answer
          </button>
        ) : (
          <button onClick={onWaiting} className="btn-secondary min-h-14">
            No reply yet
          </button>
        )}
        <button onClick={() => setStep('later')} className="btn-secondary min-h-14">
          Talk later
        </button>
        <button onClick={() => setStep('bought')} className="btn-primary min-h-14">
          Bought
        </button>
        <button onClick={() => onOutcome({ type: 'not_interested' })} className="btn-secondary min-h-14">
          Not interested
        </button>
        <button onClick={() => onOutcome({ type: 'junk' })} className="btn-secondary min-h-14 col-span-2">
          Fake or wrong number
        </button>
      </div>
      <p className="mt-3 text-base text-slate-700">
        {lead.state === 'done'
          ? 'That was the third try, so they will not come back on their own.'
          : via === 'call'
            ? 'With no answer, they come back tomorrow.'
            : 'With no reply, they come back in 2 days.'}
      </p>
      {onCancel && (
        <button onClick={onCancel} className="mt-1 min-h-11 underline underline-offset-4">
          {via === 'call' ? 'I did not call' : 'I did not send it'}
        </button>
      )}
    </section>
  );
}
