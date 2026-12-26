import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import BrandLogo from '@/components/BrandLogo';
import { OutcomeCard, PersonCard } from '@/components/PersonCard';
import { Tally } from '@/components/ui';
import { api } from '@/lib/api';
import { COMPANY, formattedAddress, LEGAL_LINKS } from '@/lib/company';
import { TRIAL_DAYS } from '@/lib/trial';
import { PLANS, type LeadView, type SignInOptions } from '@/types';

const TRIAL = PLANS[0];
const PAID = PLANS.filter((plan) => plan.price > 0);
const DEMO_DONE = 7;
const DEMO_GOAL = 20;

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

/** The real daily list, with made-up people, so visitors can try it. */
function TryIt() {
  const [index, setIndex] = useState(0);
  const [via, setVia] = useState<'whatsapp' | 'call' | null>(null);
  const lead = DEMO[index % DEMO.length];
  const done = Math.min(DEMO_GOAL, DEMO_DONE + index + (via ? 1 : 0));
  const next = () => {
    setVia(null);
    setIndex(index + 1);
  };
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tally done={done} goal={DEMO_GOAL} />
        <p>{done} of {DEMO_GOAL} done</p>
      </div>
      {via ? (
        <OutcomeCard key={index} lead={lead} via={via} onOutcome={next} onWaiting={next} />
      ) : (
        <PersonCard
          key={index} lead={lead} onContact={setVia} onSkip={next}
          account={{ businessName: 'Lotus Interiors', language: 'en', customMessage: null }}
        />
      )}
      <p className="mt-3 text-base text-slate-700">Try the buttons. These people are made up, and nothing is sent.</p>
    </div>
  );
}

const QUESTIONS = [
  {
    q: 'Do I need to know anything technical?',
    a: 'No. If you can send a WhatsApp message, you can use it. Upload the list you have, and LeadScore finds the names and phone numbers in it.',
  },
  {
    q: 'How does it choose who comes first?',
    a: 'By where people came from, how recent they are, whether they bought before, and which of your past enquiries turned into sales. It tells you the reason for each person. It cannot promise that anyone will buy.',
  },
  {
    q: 'Does it send messages by itself?',
    a: 'No. It opens WhatsApp on your phone with the message ready, and you press send. Messages go from your own number.',
  },
  {
    q: 'What if I have no record of past sales?',
    a: 'It still works. The list starts from general rules, and gets closer to your business as you mark who bought.',
  },
  {
    q: 'Is my customer list safe?',
    a: 'Only your account can see it. We do not sell it or share it with other customers, and you can download or delete everything from Settings.',
  },
  {
    q: 'Is this a CRM?',
    a: 'No. There are no pipelines or reports to fill in. It gives you today’s people and remembers the follow-ups.',
  },
];

export default function LandingPage() {
  const [ads, setAds] = useState(false);
  useEffect(() => {
    // Only promised where it is switched on.
    api<SignInOptions>('/auth/options').then((options) => setAds(options.meta)).catch(() => undefined);
  }, []);
  const ways = [
    ...(ads ? [['Instagram and Facebook ads', 'Connect your Page once. Each lead from your ad’s form joins your list by itself.']] : []),
    ['Excel or CSV file', 'Upload the list you already have, including files downloaded from Meta or Google Ads.'],
    ['Google Sheet', 'Connect the Sheet where enquiries arrive, and new rows join your list.'],
    ['Your own enquiry form', 'Share a link or print a QR poster. People fill it in and land on your list.'],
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
          <div className="max-w-6xl mx-auto px-5 py-10 lg:py-16 grid gap-10 lg:grid-cols-[1fr_27rem] lg:gap-16 lg:items-center">
            <div>
              <h1 className="text-[2.6rem] sm:text-6xl font-semibold leading-[1.05] max-w-[13ch]">
                Know who to message today
              </h1>
              <p className="mt-5 text-xl leading-relaxed max-w-[46ch]">
                Add the enquiries sitting in your Excel sheet. LeadScore picks today’s people, writes the WhatsApp
                message, and brings back anyone who needs a follow-up.
              </p>
              <Link to="/signup" className="btn-primary min-h-14 px-7 text-lg mt-7">
                Start free for {TRIAL_DAYS} days
              </Link>
              <p className="mt-3 text-slate-700">{TRIAL.lead_limit} people, no card needed.</p>
            </div>
            <TryIt />
          </div>
        </section>

        <section className="max-w-6xl mx-auto px-5 py-14 lg:py-20">
          <h2 className="text-3xl sm:text-4xl font-semibold">How a day goes</h2>
          <ol className="mt-8 grid gap-8 md:grid-cols-3 md:gap-10">
            {[
              ['Open today’s list', 'Twenty people, likeliest first, with the reason next to each name. You choose the number.'],
              ['Message or call', 'One tap opens WhatsApp with the message written in English, Hindi or Malayalam.'],
              ['Say what happened', 'Bought, not interested, no answer or later. Anyone unfinished comes back on the right day.'],
            ].map(([title, text], i) => (
              <li key={title} className="border-t-[3px] border-blue-600 pt-4">
                <h3 className="text-xl font-semibold">{i + 1}. {title}</h3>
                <p className="mt-2 text-slate-700">{text}</p>
              </li>
            ))}
          </ol>
          <p className="mt-10 max-w-[60ch] text-lg">
            At the end of the month you see how many people you reached, what they bought, and which source your buyers
            really come from.
          </p>
        </section>

        <section className="border-t border-line">
          <div className="max-w-6xl mx-auto px-5 py-14 lg:py-20">
            <h2 className="text-3xl sm:text-4xl font-semibold">Bring in your enquiries</h2>
            <dl className="mt-8 grid gap-x-10 gap-y-6 sm:grid-cols-2">
              {ways.map(([title, text]) => (
                <div key={title}>
                  <dt className="text-xl font-semibold">{title}</dt>
                  <dd className="mt-1 text-slate-700">{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section id="pricing" className="bg-page border-y border-line scroll-mt-4">
          <div className="max-w-3xl mx-auto px-5 py-14 lg:py-20">
            <h2 className="text-3xl sm:text-4xl font-semibold">Pricing</h2>
            <p className="mt-3 text-lg">
              Start with {TRIAL_DAYS} free days. Then pay for 30 days at a time by UPI or card. Nothing renews by itself.
            </p>
            <table className="mt-6 w-full text-left text-lg">
              <thead className="text-base text-slate-700">
                <tr>
                  <th scope="col" className="py-2 font-medium">Plan</th>
                  <th scope="col" className="py-2 font-medium">New people a month</th>
                  <th scope="col" className="py-2 font-medium text-right">30 days</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line border-y border-line">
                {PAID.map((plan) => (
                  <tr key={plan.id}>
                    <th scope="row" className="py-4 font-semibold">{plan.name}</th>
                    <td className="py-4">{plan.lead_limit.toLocaleString('en-IN')}</td>
                    <td className="py-4 text-right font-semibold">₹{plan.price.toLocaleString('en-IN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-4 text-slate-700">
              Past results you add to improve the ranking are free. An unused plan can be refunded within{' '}
              {COMPANY.refundWindowDays} days. <Link to="/refunds" className="link">Refund policy</Link>
            </p>
            <Link to="/signup" className="btn-primary min-h-14 px-7 text-lg mt-6">Start free for {TRIAL_DAYS} days</Link>
          </div>
        </section>

        <section className="max-w-3xl mx-auto px-5 py-14 lg:py-20">
          <h2 className="text-3xl sm:text-4xl font-semibold">Questions</h2>
          <div className="mt-6 divide-y divide-line border-y border-line">
            {QUESTIONS.map(({ q, a }) => (
              <details key={q} className="py-4">
                <summary className="cursor-pointer text-lg font-semibold">{q}</summary>
                <p className="mt-2 max-w-[65ch] text-slate-700">{a}</p>
              </details>
            ))}
          </div>
          <p className="mt-8 text-lg">
            LeadScore is built and supported by {COMPANY.legalName} in Palakkad, Kerala. Ask anything at{' '}
            <a href={`mailto:${COMPANY.supportEmail}`} className="link">{COMPANY.supportEmail}</a> or{' '}
            <a href={`tel:${COMPANY.supportPhone.replace(/\s/g, '')}`} className="link whitespace-nowrap">{COMPANY.supportPhone}</a>.
          </p>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="max-w-6xl mx-auto px-5 py-8 grid gap-6 sm:grid-cols-[1fr_auto_auto] sm:gap-12 text-base text-slate-700">
          <div>
            <BrandLogo size={28} />
            <p className="mt-3">Formerly {COMPANY.formerTradeName}.</p>
            <p>{COMPANY.legalName}, {formattedAddress()}</p>
          </div>
          <ul className="space-y-1.5">
            <li><Link to="/guides/whatsapp-lead-list-india" className="hover:underline">WhatsApp lead list guide</Link></li>
            <li><Link to="/guides/rank-leads-google-sheet" className="hover:underline">Google Sheet guide</Link></li>
            <li><Link to="/guides/call-list-from-excel-india" className="hover:underline">Excel call list guide</Link></li>
          </ul>
          <ul className="space-y-1.5">
            {LEGAL_LINKS.map(({ to, label }) => <li key={to}><Link to={to} className="hover:underline">{label}</Link></li>)}
          </ul>
        </div>
      </footer>
    </div>
  );
}
