import { useEffect, useRef, useState } from 'react';
import { CalendarCheck, ChevronDown, ClipboardPaste, Contact, FileSpreadsheet, Megaphone, MessageCircle, QrCode, Table2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import englishPoster from '@/assets/leadscore-demo-english.jpg';
import englishVideo from '@/assets/leadscore-demo-english.mp4';
import malayalamPoster from '@/assets/leadscore-demo-malayalam.jpg';
import malayalamVideo from '@/assets/leadscore-demo-malayalam.mp4';
import BrandLogo from '@/components/BrandLogo';
import { InstallButton } from '@/components/InstallApp';
import { WhenChoices } from '@/components/Later';
import { OutcomeCard, PersonCard } from '@/components/PersonCard';
import { Morning } from '@/components/Shop';
import { Avatar } from '@/components/ui';
import { api } from '@/lib/api';
import { canPickContacts } from '@/lib/contacts';
import { formatINR } from '@/lib/display';
import { GUIDE_LINKS } from '@/lib/guides';
import { COMPANY, formattedAddress, LEGAL_LINKS, SUPPORT_CHAT_URL } from '@/lib/company';
import { TRIAL_DAYS } from '@/lib/trial';
import { PLANS, PLANS_FOR_SALE, yearSaving, type LeadView, type SignInOptions } from '@/types';

const TRIAL = PLANS[0];

function demoPerson(person: Pick<LeadView, 'name' | 'city' | 'source' | 'reason' | 'note'>, daysAgo: number): LeadView {
  return {
    ...person, id: person.name, phone: '', status: 'new', state: 'ready', followUpAt: null, planned: false,
    enquiredAt: new Date(Date.now() - daysAgo * 86400000).toISOString(),
    lastContactedAt: null, lastVia: null, attempts: 0, closedAt: null, saleAmount: null, priority: 'high', demo: true,
  };
}

const DEMO: LeadView[] = [
  demoPerson({ name: 'Sneha Pillai', city: 'Thrissur', source: 'referral', note: 'Need a dining table this week', reason: 'Wants it soon · 6 of 14 past Referral enquiries bought, more than usual' }, 2),
  demoPerson({ name: 'Imran Khan', city: 'Kochi', source: 'walkin', note: '', reason: '5 of 16 past Walk-in enquiries bought, more than usual · recent enquiry' }, 5),
  demoPerson({ name: 'Lakshmi Devi', city: 'Palakkad', source: 'ig', note: '', reason: 'Bought from you before' }, 45),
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

const VIDEOS = [
  { lang: 'ml', label: 'മലയാളം', name: 'Malayalam', src: malayalamVideo, poster: malayalamPoster },
  { lang: 'en', label: 'English', name: 'English', src: englishVideo, poster: englishPoster },
];

function DemoVideo() {
  const [video, setVideo] = useState(VIDEOS[0]);
  return (
    <div className="grid items-center gap-6 lg:grid-cols-2 lg:gap-16">
      <div>
        <h2 className="text-3xl sm:text-5xl font-bold tracking-tight text-balance">See it work in under a minute</h2>
        <p className="mt-3 max-w-[38ch] text-lg sm:text-xl">Add people, message them and pick the next day. The shop is made up.</p>
        <div role="group" aria-label="Video language" className="mt-5 flex gap-3">
          {VIDEOS.map((choice) => (
            <button
              key={choice.lang} type="button" lang={choice.lang} aria-pressed={choice === video} onClick={() => setVideo(choice)}
              className={choice === video ? 'btn-primary' : 'btn-secondary'}
            >
              {choice.label}
            </button>
          ))}
        </div>
      </div>
      {/* Nothing but the picture is downloaded until someone presses play. */}
      <video
        key={video.lang} controls playsInline preload="none" poster={video.poster} src={video.src} width={720} height={1280}
        aria-label={`LeadScore demo in ${video.name}, with captions`}
        className="mx-auto h-auto w-full max-w-[18rem] rounded-3xl bg-ink"
      />
    </div>
  );
}

/** The app's own choice of days, and what the owner sees when the day comes. */
function TryLater() {
  const [days, setDays] = useState(0);
  const date = new Date();
  date.setDate(date.getDate() + days);
  return (
    <div className="card p-5 sm:p-6">
      <h3 className="text-2xl font-bold">When should Lakshmi come back?</h3>
      <div className="mt-4"><WhenChoices chosen={days} onPick={setDays} /></div>
      <div role="status" className="mt-4 min-h-[5.5rem] rounded-2xl bg-page p-4">
        {days === 0 ? (
          <p className="text-slate-700">Tap a day.</p>
        ) : (
          <>
            <p className="text-slate-700">On {date.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })} you see</p>
            <p className="mt-1 flex items-center gap-3 text-lg font-semibold">
              <Avatar name="Lakshmi Devi" />
              <span>
                Lakshmi Devi
                <span className="flex items-center gap-1.5 text-base font-medium text-blue-700">
                  <CalendarCheck className="h-4 w-4" aria-hidden="true" />
                  You chose to follow up today
                </span>
              </span>
            </p>
          </>
        )}
      </div>
    </div>
  );
}

const EXAMPLE_COSTS = [
  { label: 'Google', paid: 8000, bought: 4, total: 25 },
  { label: 'Instagram', paid: 12000, bought: 2, total: 40 },
];

/** Made-up numbers, worked out the way Results does. */
function CostExample() {
  const most = Math.max(...EXAMPLE_COSTS.map(({ paid, bought }) => paid / bought));
  return (
    <div className="card p-5 sm:p-6">
      <h3 className="text-2xl font-bold">What each buyer cost you</h3>
      <ul className="mt-5 space-y-6">
        {EXAMPLE_COSTS.map(({ label, paid, bought, total }) => (
          <li key={label}>
            <div className="flex items-baseline justify-between gap-4">
              <span className="text-lg font-semibold">{label}</span>
              <span className="text-2xl font-bold">{formatINR(paid / bought)}</span>
            </div>
            <div className="mt-1.5 h-3 rounded-full bg-line" aria-hidden="true">
              <div className="h-full rounded-full bg-blue-600" style={{ width: `${(paid / bought / most) * 100}%` }} />
            </div>
            <p className="mt-1.5 text-slate-700">{formatINR(paid)} paid, {bought} of {total} bought</p>
          </li>
        ))}
      </ul>
      <p className="mt-5 text-base text-slate-700">Example numbers.</p>
    </div>
  );
}

const QUESTIONS = [
  {
    q: 'What is LeadScore?',
    a: 'A web app for small businesses in India. You add your enquiries from Excel, a Google Sheet or a chat. Each day it shows you who to message or call, with the WhatsApp message already written.',
  },
  {
    q: 'How does it choose who comes first?',
    a: 'People you promised to get back to come first. Then it looks at where each person came from, how recent the enquiry is and what they wrote. As you record who bought, it learns what works for your business.',
  },
  {
    q: 'What does it cost?',
    a: `Free for ${TRIAL_DAYS} days with up to ${TRIAL.lead_limit} people, and no card needed. After that, ${PLANS_FOR_SALE.map((plan) => `${plan.name} is ${formatINR(plan.price)}`).join(' and ')} for 30 days. Paying for a year costs less.`,
  },
  {
    q: 'Is my customer list safe?',
    a: 'No other customer can see it, and we do not sell it. The companies that host LeadScore store it for us. You can download or delete everything from Settings.',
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
      <main>
      <Morning
        name="Lotus Interiors" done={done} goal={DEMO.length}
        className="h-[22rem] sm:h-[30rem] lg:h-[42rem]"
        shopClass="inset-x-3 h-[122px] sm:h-[200px] lg:left-0 lg:right-auto lg:w-[max(34rem,50vw)] lg:h-[250px]"
      >
        <header className="max-w-6xl mx-auto px-4 sm:px-5 h-16 flex items-center justify-between gap-2 sm:gap-4 [&_:focus-visible]:outline-white">
          <BrandLogo size={32} variant="onDark" />
          <nav aria-label="Main" className="flex shrink-0 items-center gap-1 whitespace-nowrap font-semibold">
            <a href="#pricing" className="inline-flex min-h-11 items-center rounded-full px-2 hover:bg-white/15 sm:px-3">Pricing</a>
            <Link to="/login" className="inline-flex min-h-11 items-center rounded-full bg-white/15 px-3 hover:bg-white/25 sm:px-4">Sign in</Link>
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

        <section className="bg-page">
          <div className="relative max-w-6xl mx-auto px-3 sm:px-5 pb-12 lg:pb-0 grid gap-6 lg:grid-cols-[1fr_27rem] lg:gap-x-16">
            <div className="relative -mt-5 mx-auto w-full max-w-[30rem] lg:col-start-2 lg:-mt-[34rem]">
              <TryIt onDone={setDone} />
              <div className="mt-3 flex items-center justify-between gap-3 px-2 text-slate-700 lg:rounded-full lg:bg-white/90 lg:px-5 lg:py-1.5">
                <p>Made-up people. Nothing is sent.</p>
                <p>{done} of {DEMO.length} done</p>
              </div>
            </div>
            <div className="px-2 lg:hidden">
              <StartFree />
              <p className="mt-3 text-slate-700">{TRIAL.lead_limit} people, no card needed.</p>
              <InstallButton className="btn-secondary mt-4" />
            </div>
          </div>
        </section>

        <section className="max-w-6xl mx-auto px-5 py-12 lg:py-20">
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight">Your enquiries, from anywhere</h2>
          <ul className="mt-7 grid grid-cols-2 gap-x-5 gap-y-6 sm:grid-cols-3 lg:flex lg:justify-between">
            {sources.map(({ label, icon: Icon }) => (
              <li key={label} className="flex items-center gap-3 text-lg font-semibold leading-snug lg:max-w-[12rem]">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-blue-50 text-blue-700"><Icon className="h-6 w-6" aria-hidden="true" /></span>
                {label}
              </li>
            ))}
          </ul>
        </section>

        <section className="bg-page">
          <div className="max-w-6xl mx-auto px-5 py-14 lg:py-24 grid gap-14 lg:gap-24">
            <DemoVideo />
            <div className="grid items-center gap-6 lg:grid-cols-2 lg:gap-16">
              <div>
                <h2 className="text-3xl sm:text-5xl font-bold tracking-tight text-balance hang-quote">“Call me after two months”</h2>
                <p className="mt-3 max-w-[38ch] text-lg sm:text-xl">Pick the day. They are on your list that morning, with your note.</p>
              </div>
              <TryLater />
            </div>
            <div className="grid items-center gap-6 lg:grid-cols-2 lg:gap-16">
              <div className="lg:order-2">
                <h2 className="text-3xl sm:text-5xl font-bold tracking-tight text-balance">See which ads bring buyers</h2>
                <p className="mt-3 max-w-[38ch] text-lg sm:text-xl">Enter what you paid. You see what each buyer cost, so you know where to spend next month.</p>
              </div>
              <CostExample />
            </div>
          </div>
        </section>

        <section id="pricing" className="scroll-mt-4">
          <div className="max-w-6xl mx-auto px-5 py-12 lg:py-20">
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-balance">Free for {TRIAL_DAYS} days. Then pay only when you want.</h2>
            <ul className="mt-8 grid gap-4 md:grid-cols-2">
              {PLANS_FOR_SALE.map((plan) => (
                <li key={plan.id} className="card p-5 md:p-7">
                  <span className="flex items-center justify-between gap-4 md:block">
                  <span>
                    <span className="block text-xl font-bold">{plan.name}</span>
                    <span className="block text-slate-700">{plan.lead_limit.toLocaleString('en-IN')} new people a month</span>
                  </span>
                  <span className="block shrink-0 text-right md:mt-6 md:text-left">
                    <span className="block text-3xl font-bold tracking-tight md:text-5xl">₹{plan.price.toLocaleString('en-IN')}</span>
                    <span className="block text-slate-700">for 30 days</span>
                  </span>
                  </span>
                  <span className="mt-4 block border-t border-line pt-4">
                    Or <span className="font-bold">₹{plan.yearPrice.toLocaleString('en-IN')} for a year</span>. Save ₹{yearSaving(plan).toLocaleString('en-IN')}.
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-5 text-slate-700">
              Pay by UPI or card. Nothing renews by itself. Unused plans can be refunded within {COMPANY.refundWindowDays} days.{' '}
              <Link to="/refunds" className="link">Refund policy</Link>
            </p>
            <p className="mt-2 text-slate-700">
              More than {PLANS_FOR_SALE.at(-1)!.lead_limit.toLocaleString('en-IN')} new people a month?{' '}
              <a href={`mailto:${COMPANY.supportEmail}`} className="link">Ask us</a>
            </p>
          </div>
        </section>

        <section className="bg-page">
          <div className="max-w-6xl mx-auto px-5 py-14 lg:py-24 grid gap-6 lg:grid-cols-[1fr_1.6fr] lg:gap-16">
            <div>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight">Questions</h2>
              <p className="mt-3 text-lg">
                Or ask us: <a href={`tel:${COMPANY.supportPhone.replace(/\s/g, '')}`} className="link whitespace-nowrap">{COMPANY.supportPhone}</a>
                <br />
                <a href={`mailto:${COMPANY.supportEmail}`} className="link whitespace-nowrap">{COMPANY.supportEmail}</a>
              </p>
              <a href={SUPPORT_CHAT_URL} target="_blank" rel="noopener noreferrer" className="btn-chat mt-5">
                <MessageCircle className="h-5 w-5" aria-hidden="true" />
                Chat on WhatsApp
              </a>
            </div>
            <div className="card divide-y divide-line">
              {QUESTIONS.map(({ q, a }) => (
                <details key={q} className="group">
                  <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-lg font-semibold focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden">
                    {q}
                    <ChevronDown className="h-5 w-5 shrink-0 text-slate-500 group-open:rotate-180" aria-hidden="true" />
                  </summary>
                  <p className="px-5 pb-5 max-w-[65ch] text-slate-700">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* The same shop at closing time, with everyone contacted. */}
        <Morning
          evening name="Lotus Interiors" done={DEMO.length} goal={DEMO.length}
          className="h-[27rem] lg:h-[32rem]" shopClass="inset-x-3 h-[150px] sm:h-[200px] lg:right-[max(1.25rem,calc(50vw-36rem))] lg:h-[270px]"
        >
          <div className="max-w-6xl mx-auto px-5 pt-14 lg:pt-20">
            <h2 className="text-4xl sm:text-6xl font-bold leading-[1.05] tracking-tight max-w-[14ch]">Close the shop with nobody forgotten</h2>
            <div className="mt-6"><StartFree onSky /></div>
          </div>
        </Morning>
      </main>

      <footer>
        <div className="max-w-6xl mx-auto px-5 py-8 grid gap-6 sm:grid-cols-[1fr_auto_auto] sm:gap-12 text-base text-slate-700">
          <div>
            <BrandLogo size={28} />
            <p className="mt-3">Formerly {COMPANY.formerTradeName}.</p>
            <p>{COMPANY.legalName}, {formattedAddress()}</p>
          </div>
          <ul className="space-y-1.5">
            {GUIDE_LINKS.map(({ to, label }) => <li key={to}><Link to={to} className="hover:underline">{label}</Link></li>)}
          </ul>
          <ul className="space-y-1.5">
            {LEGAL_LINKS.map(({ to, label }) => <li key={to}><Link to={to} className="hover:underline">{label}</Link></li>)}
          </ul>
        </div>
      </footer>
    </div>
  );
}
