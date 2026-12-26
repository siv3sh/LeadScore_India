import { useEffect, useRef, useState } from 'react';
import { ClipboardPaste, Contact, FileSpreadsheet, Megaphone, QrCode, Table2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import BrandLogo from '@/components/BrandLogo';
import { OutcomeCard, PersonCard } from '@/components/PersonCard';
import { Tally } from '@/components/ui';
import { api } from '@/lib/api';
import { canPickContacts } from '@/lib/contacts';
import { COMPANY, formattedAddress, LEGAL_LINKS } from '@/lib/company';
import { TRIAL_DAYS } from '@/lib/trial';
import { PLANS, type LeadView, type SignInOptions } from '@/types';

const TRIAL = PLANS[0];
const PAID = PLANS.filter((plan) => plan.price > 0);

function demoPerson(person: Pick<LeadView, 'name' | 'city' | 'source' | 'reason'>, daysAgo: number): LeadView {
  return {
    ...person, id: person.name, phone: '', note: '', status: 'new', state: 'ready', followUpAt: null,
    enquiredAt: new Date(Date.now() - daysAgo * 86400000).toISOString(),
    lastContactedAt: null, lastVia: null, attempts: 0, closedAt: null, saleAmount: null, priority: 'high', demo: true,
  };
}

const DEMO: LeadView[] = [
  demoPerson({ name: 'Sneha Pillai', city: 'Thrissur', source: 'referral', reason: '6 of 14 past Referral enquiries bought, more than usual' }, 2),
  demoPerson({ name: 'Imran Khan', city: 'Kochi', source: 'walkin', reason: '5 of 16 past Walk-in enquiries bought, more than usual · recent enquiry' }, 5),
  demoPerson({ name: 'Lakshmi Devi', city: 'Palakkad', source: 'ig', reason: 'Bought from you before' }, 45),
];

function StartFree() {
  return (
    <Link to="/signup" className="btn-primary min-h-14 px-7 text-lg">
      Start free for {TRIAL_DAYS} days
    </Link>
  );
}

/** The real daily list with three made-up people. Using it is the explanation. */
function TryIt() {
  const [index, setIndex] = useState(0);
  const [via, setVia] = useState<'whatsapp' | 'call' | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const lead = DEMO[index];

  function show(person: number, contactedVia: 'whatsapp' | 'call' | null) {
    setIndex(person);
    setVia(contactedVia);
    // The button just pressed is gone, so keyboard users carry on from the new card.
    card.current?.focus({ preventScroll: true });
  }

  const done = index + (via ? 1 : 0);
  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-slate-700">Try it. Nothing is sent.</p>
        <Tally done={done} goal={DEMO.length} />
      </div>
      <div ref={card} tabIndex={-1} role="group" aria-label="Try LeadScore with made-up people" className="outline-none">
        {!lead ? (
          <section className="card p-5 sm:p-6" aria-live="polite">
            <h2 className="text-3xl font-semibold leading-tight">That’s all there is to it</h2>
            <p className="mt-3 text-lg">Now do it with your own people.</p>
            <div className="mt-6"><StartFree /></div>
            <button onClick={() => show(0, null)} className="mt-3 min-h-11 text-slate-700 underline underline-offset-4">
              Try again
            </button>
          </section>
        ) : via ? (
          <OutcomeCard key={index} lead={lead} via={via} onOutcome={() => show(index + 1, null)} onWaiting={() => show(index + 1, null)} />
        ) : (
          <PersonCard
            key={index} lead={lead} onContact={(how) => show(index, how)}
            account={{ businessName: 'Lotus Interiors', language: 'en', customMessage: null }}
          />
        )}
      </div>
    </div>
  );
}

const QUESTIONS = [
  {
    q: 'Is my customer list safe?',
    a: 'Only your account can see it. We do not sell it or share it with other customers, and you can download or delete everything from Settings.',
  },
  {
    q: 'Does it send messages by itself?',
    a: 'No. It opens WhatsApp on your phone with the message ready, and you press send. Messages go from your own number.',
  },
  {
    q: `What happens after ${TRIAL_DAYS} days?`,
    a: 'You keep your list and can carry on contacting everyone on it. To add new people, choose a plan. We never take money by ourselves.',
  },
];

export default function LandingPage() {
  const [ads, setAds] = useState(false);
  useEffect(() => {
    // Only promised where it is switched on.
    api<SignInOptions>('/auth/options').then((options) => setAds(options.meta)).catch(() => undefined);
  }, []);
  const sources = [
    ...(canPickContacts() ? [{ label: 'Phone contacts', icon: Contact }] : []),
    { label: 'Excel', icon: FileSpreadsheet },
    { label: 'Notes or a chat', icon: ClipboardPaste },
    ...(ads ? [{ label: 'Instagram and Facebook ads', icon: Megaphone }] : []),
    { label: 'Google Sheet', icon: Table2 },
    { label: 'A QR code in your shop', icon: QrCode },
  ];

  return (
    <div className="bg-white">
      <header className="max-w-6xl mx-auto px-5 h-16 flex items-center justify-between gap-4">
        <BrandLogo size={32} />
        <nav aria-label="Main" className="flex items-center gap-5 font-medium">
          <a href="#pricing" className="hover:underline underline-offset-4">Pricing</a>
          <Link to="/login" className="hover:underline underline-offset-4">Sign in</Link>
        </nav>
      </header>

      <main>
        <section className="bg-page border-y border-line">
          <div className="max-w-6xl mx-auto px-5 py-7 lg:py-16 grid gap-6 lg:grid-cols-[1fr_27rem] lg:gap-x-16">
            <div className="lg:self-end">
              <h1 className="text-[2.6rem] sm:text-6xl font-semibold leading-[1.05] max-w-[13ch]">
                Know who to message today
              </h1>
              <p className="mt-3 text-xl">Tap WhatsApp. The message is already written.</p>
            </div>
            {/* Straight after the words on a phone, beside them on a wide screen. */}
            <div className="lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:self-center"><TryIt /></div>
            <div>
              <StartFree />
              <p className="mt-3 text-slate-700">{TRIAL.lead_limit} people, no card needed.</p>
            </div>
          </div>
        </section>

        <section className="max-w-6xl mx-auto px-5 py-12 lg:py-20">
          <h2 className="text-3xl sm:text-4xl font-semibold">Your enquiries, from anywhere</h2>
          <ul className="mt-7 grid grid-cols-2 gap-x-5 gap-y-6 sm:flex sm:flex-wrap sm:gap-x-12">
            {sources.map(({ label, icon: Icon }) => (
              <li key={label} className="flex items-center gap-3 text-lg font-medium leading-snug">
                <Icon className="w-7 h-7 shrink-0 text-blue-600" aria-hidden="true" />
                {label}
              </li>
            ))}
          </ul>
        </section>

        <section id="pricing" className="bg-page border-y border-line scroll-mt-4">
          <div className="max-w-3xl mx-auto px-5 py-12 lg:py-20">
            <h2 className="text-3xl sm:text-4xl font-semibold text-balance">Free for {TRIAL_DAYS} days. Then pay only when you want.</h2>
            <ul className="card mt-7 divide-y divide-line">
              {PAID.map((plan) => (
                <li key={plan.id} className="flex items-center justify-between gap-4 px-5 py-4">
                  <span>
                    <span className="block text-xl font-semibold">{plan.name}</span>
                    <span className="block text-slate-700">{plan.lead_limit.toLocaleString('en-IN')} new people a month</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-2xl font-semibold">₹{plan.price.toLocaleString('en-IN')}</span>
                    <span className="block text-slate-700">for 30 days</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-slate-700">
              Pay by UPI or card. Nothing renews by itself. Unused plans can be refunded within {COMPANY.refundWindowDays} days.{' '}
              <Link to="/refunds" className="link">Refund policy</Link>
            </p>
          </div>
        </section>

        <section className="max-w-3xl mx-auto px-5 py-12 lg:py-20">
          <h2 className="sr-only">Questions</h2>
          <div className="divide-y divide-line border-y border-line">
            {QUESTIONS.map(({ q, a }) => (
              <details key={q} className="py-1">
                <summary className="cursor-pointer py-3 text-lg font-semibold">{q}</summary>
                <p className="pb-3 max-w-[65ch] text-slate-700">{a}</p>
              </details>
            ))}
          </div>
          <div className="mt-10"><StartFree /></div>
          <p className="mt-6 text-lg">
            Questions? <a href={`tel:${COMPANY.supportPhone.replace(/\s/g, '')}`} className="link whitespace-nowrap">{COMPANY.supportPhone}</a> or{' '}
            <a href={`mailto:${COMPANY.supportEmail}`} className="link whitespace-nowrap">{COMPANY.supportEmail}</a>
          </p>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="max-w-6xl mx-auto px-5 py-8 grid gap-6 sm:grid-cols-[1fr_auto] sm:gap-12 text-base text-slate-700">
          <div>
            <BrandLogo size={28} />
            <p className="mt-3">Formerly {COMPANY.formerTradeName}.</p>
            <p>{COMPANY.legalName}, {formattedAddress()}</p>
          </div>
          <ul className="space-y-1.5">
            {LEGAL_LINKS.map(({ to, label }) => <li key={to}><Link to={to} className="hover:underline">{label}</Link></li>)}
          </ul>
        </div>
      </footer>
    </div>
  );
}
