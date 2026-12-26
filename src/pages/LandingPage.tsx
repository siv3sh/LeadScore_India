import { useEffect, useRef, useState } from 'react';
import { ClipboardPaste, Contact, FileSpreadsheet, Megaphone, QrCode, Table2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import BrandLogo from '@/components/BrandLogo';
import { OutcomeCard, PersonCard } from '@/components/PersonCard';
import { Morning } from '@/components/Shop';
import { api } from '@/lib/api';
import { canPickContacts } from '@/lib/contacts';
import { COMPANY, formattedAddress, LEGAL_LINKS } from '@/lib/company';
import { TRIAL_DAYS } from '@/lib/trial';
import { PLANS, type LeadView, type SignInOptions } from '@/types';

const TRIAL = PLANS[0];
const PAID = PLANS.filter((plan) => plan.price > 0);

function demoPerson(person: Pick<LeadView, 'name' | 'city' | 'source' | 'reason'>, daysAgo: number): LeadView {
  return {
    ...person, id: person.name, phone: '', note: '', status: 'new', state: 'ready', followUpAt: null, planned: false,
    enquiredAt: new Date(Date.now() - daysAgo * 86400000).toISOString(),
    lastContactedAt: null, lastVia: null, attempts: 0, closedAt: null, saleAmount: null, priority: 'high', demo: true,
  };
}

const DEMO: LeadView[] = [
  demoPerson({ name: 'Sneha Pillai', city: 'Thrissur', source: 'referral', reason: '6 of 14 past Referral enquiries bought, more than usual' }, 2),
  demoPerson({ name: 'Imran Khan', city: 'Kochi', source: 'walkin', reason: '5 of 16 past Walk-in enquiries bought, more than usual · recent enquiry' }, 5),
  demoPerson({ name: 'Lakshmi Devi', city: 'Palakkad', source: 'ig', reason: 'Bought from you before' }, 45),
];

function StartFree({ onSky = false }: { onSky?: boolean }) {
  return (
    <Link to="/signup" className={`${onSky ? 'btn-secondary !bg-white hover:!bg-blue-50' : 'btn-primary'} min-h-14 px-7 text-lg`}>
      Start free for {TRIAL_DAYS} days
    </Link>
  );
}

/** The real daily list with three made-up people. Using it is the explanation. */
function TryIt({ onDone }: { onDone: (done: number) => void }) {
  const [index, setIndex] = useState(0);
  const [via, setVia] = useState<'whatsapp' | 'call' | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const lead = DEMO[index];

  function show(person: number, contactedVia: 'whatsapp' | 'call' | null) {
    setIndex(person);
    setVia(contactedVia);
    onDone(person + (contactedVia ? 1 : 0));
    // The button just pressed is gone, so keyboard users carry on from the new card.
    card.current?.focus({ preventScroll: true });
  }

  return (
    <div>
      <div ref={card} tabIndex={-1} role="group" aria-label="Try LeadScore with made-up people" className="outline-none">
        {!lead ? (
          <section className="card p-5 sm:p-6" aria-live="polite">
            <h2 className="text-3xl font-bold leading-tight">That’s all there is to it</h2>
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
  const [done, setDone] = useState(0);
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
      <Morning
        name="Lotus Interiors" done={done} goal={DEMO.length}
        className="h-[22rem] sm:h-[30rem] lg:h-[42rem]"
        shopClass="inset-x-3 h-[122px] sm:h-[200px] lg:left-0 lg:right-auto lg:w-[max(34rem,50vw)] lg:h-[250px]"
      >
        <header className="max-w-6xl mx-auto px-5 h-16 flex items-center justify-between gap-4 [&_:focus-visible]:outline-white">
          <BrandLogo size={32} variant="onDark" />
          <nav aria-label="Main" className="flex items-center gap-1 font-semibold">
            <a href="#pricing" className="inline-flex min-h-11 items-center rounded-full px-3 hover:bg-white/15">Pricing</a>
            <Link to="/login" className="inline-flex min-h-11 items-center rounded-full bg-white/15 px-4 hover:bg-white/25">Sign in</Link>
          </nav>
        </header>
        <div className="max-w-6xl mx-auto px-5 pt-2 lg:pt-10">
          <h1 className="text-[2.5rem] sm:text-6xl lg:text-7xl font-bold leading-[1.02] tracking-tight max-w-[13ch]">Know who to message today</h1>
          <p className="mt-3 text-lg sm:text-xl max-w-[36ch] lg:max-w-none">Tap WhatsApp. The message is already written.</p>
          <div className="mt-5 hidden items-center gap-4 lg:flex">
            <StartFree onSky />
            <p>{TRIAL.lead_limit} people, no card needed.</p>
          </div>
        </div>
      </Morning>

      <main>
        <section className="bg-page">
          <div className="relative max-w-6xl mx-auto px-3 sm:px-5 pb-12 lg:pb-0 grid gap-6 lg:grid-cols-[1fr_27rem] lg:gap-x-16">
            <div className="relative -mt-5 mx-auto w-full max-w-[30rem] lg:col-start-2 lg:-mt-[34rem]">
              <TryIt onDone={setDone} />
              <div className="mt-3 flex items-center justify-between gap-3 px-2 text-slate-700 lg:rounded-full lg:bg-white/90 lg:px-5 lg:py-1.5">
                <p>Try it. Nothing is sent.</p>
                <p>{done} of {DEMO.length} done</p>
              </div>
            </div>
            <div className="px-2 lg:hidden">
              <StartFree />
              <p className="mt-3 text-slate-700">{TRIAL.lead_limit} people, no card needed.</p>
            </div>
          </div>
        </section>

        <section className="max-w-6xl mx-auto px-5 py-12 lg:py-20">
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight">Your enquiries, from anywhere</h2>
          <ul className="mt-7 grid grid-cols-2 gap-x-5 gap-y-6 sm:flex sm:flex-wrap sm:gap-x-12">
            {sources.map(({ label, icon: Icon }) => (
              <li key={label} className="flex items-center gap-3 text-lg font-medium leading-snug">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-blue-50 text-blue-700"><Icon className="h-6 w-6" aria-hidden="true" /></span>
                {label}
              </li>
            ))}
          </ul>
        </section>

        <section id="pricing" className="bg-page scroll-mt-4">
          <div className="max-w-3xl mx-auto px-5 py-12 lg:py-20">
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-balance">Free for {TRIAL_DAYS} days. Then pay only when you want.</h2>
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
