import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Mail, MapPin, MessageCircle, Phone } from 'lucide-react';
import BrandLogo from '@/components/BrandLogo';
import { COMPANY, LEGAL_LINKS, SUPPORT_CHAT_URL, formattedAddress, hasUnconfirmedDetails } from '@/lib/company';
import { telLink } from '@/lib/display';
import { INVITED_TRIAL_DAYS, TRIAL_DAYS } from '@/lib/trial';
import { getPlan, PLANS_FOR_SALE } from '@/types';

const LAST_UPDATED = '31 December 2026';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-7">
      <h2 className="text-xl font-bold text-ink mb-2">{title}</h2>
      <div className="text-base text-slate-700 leading-relaxed space-y-3">{children}</div>
    </section>
  );
}

function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-page">
      <header className="bg-white border-b border-line">
        <div className="max-w-3xl mx-auto px-5 h-16 flex items-center justify-between">
          <Link to="/" className="min-w-0">
            <BrandLogo size={32} />
          </Link>
          <Link
            to="/"
            className="text-base text-slate-700 hover:text-slate-800 flex items-center gap-1.5 shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </Link>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-5 py-10">
        <h1 className="text-2xl font-bold text-ink tracking-tight">{title}</h1>
        <p className="text-base text-slate-700 mt-1.5">Last updated {LAST_UPDATED}</p>

        {/* Publishing a placeholder address is worse than looking unfinished,
            so this stays visible until the real details are filled in. */}
        {hasUnconfirmedDetails() && (
          <div className="mt-5 flex items-start gap-2 text-base text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>
              This page is not finished: the business details in{' '}
              <code className="code">src/lib/company.ts</code> still need to be filled in.
            </span>
          </div>
        )}

        {children}

        <LegalFooter />
      </main>
    </div>
  );
}

export function LegalFooter() {
  return (
    <footer className="mt-12 pt-5 border-t border-line flex flex-wrap gap-x-5 gap-y-2">
      {LEGAL_LINKS.map((link) => (
        <Link key={link.to} to={link.to} className="text-base text-slate-700 hover:text-slate-800">
          {link.label}
        </Link>
      ))}
    </footer>
  );
}

export function TermsPage() {
  return (
    <LegalPage title="Terms of Service">
      <Section title="1. Who you are contracting with">
        <p>
          {COMPANY.tradeName} is operated by {COMPANY.legalName}, {formattedAddress()}.
          {COMPANY.gstin ? ` GSTIN ${COMPANY.gstin}.` : ''} By creating an account you agree to
          these terms.
        </p>
      </Section>

      <Section title="2. What the service does">
        <p>
          You add the people who enquired with your business, from a file, a Google Sheet, your own
          enquiry form or your ads. We score how likely each one is to buy, and give you a daily
          list you can call or message.
        </p>
        <p>
          <strong>Scores are predictions, not guarantees.</strong> They come from a
          statistical model and set rules that use the past results, dates, sources and notes on your list. They may be
          wrong, and they are not advice. You remain responsible for every business decision you
          take after reading them. The quality of the scores depends entirely on the quality and
          quantity of the history you provide.
        </p>
      </Section>

      <Section title="3. Your account">
        <p>
          You are responsible for keeping your password secure and for everything done through your
          account. Tell us immediately at {COMPANY.supportEmail} if you believe it has been misused.
          One account is for one business; do not share access outside your team.
        </p>
      </Section>

      <Section title="4. The data you upload">
        <p>
          Your list contains other people's personal information. You confirm that
          you collected it lawfully, that you are entitled to process it, and that you may share it
          with us so we can provide the service. You are the data fiduciary for that information and we
          act on your instructions.
        </p>
        <p>
          When you contact those people using the list we produce, you must follow Indian law on
          unsolicited commercial communication, including TRAI regulations and the national Do Not
          Disturb register, and WhatsApp's own rules. Stop contacting anyone who asks you to. We do not send
          messages or place calls on your behalf; the app only opens your own phone or WhatsApp.
        </p>
      </Section>

      <Section title="5. Plans and limits">
        <p>Each plan allows a set number of new people per calendar month:</p>
        <ul className="list-disc pl-5 space-y-1">
          {[getPlan('free'), ...PLANS_FOR_SALE].map((plan) => (
            <li key={plan.id}>
              <strong>{plan.name}</strong> — {plan.lead_limit.toLocaleString('en-IN')} new people per
              month
              {plan.price > 0 ? `, ₹${plan.price.toLocaleString('en-IN')} for 30 days or ₹${plan.yearPrice?.toLocaleString('en-IN')} for 365 days` : `, free for ${TRIAL_DAYS} days (${INVITED_TRIAL_DAYS} if another customer invited you)`}
            </li>
          ))}
        </ul>
        <p>If we change a price or stop selling a plan, a plan you have already paid for stays as it was until it ends.</p>
        {!COMPANY.gstin && <p>We are not registered for GST, so no GST is added to these prices.</p>}
        <p>
          Nothing renews by itself. If a list would take you past your monthly limit, we add the newest
          enquiries that fit and leave out the rest. You can add those next month or on a larger plan.
          Months follow Indian time.
        </p>
      </Section>

      <Section title="6. Acceptable use">
        <p>
          Do not upload data you have no right to, attempt to access another customer's account,
          resell the scores as your own product, or use the service to break any law. We may suspend
          an account that does, and will tell you why.
        </p>
      </Section>

      <Section title="7. Availability and liability">
        <p>
          We work to keep the service available but do not promise uninterrupted access, and we may
          change features over time. To the extent Indian law allows, our total liability to you for
          any claim is limited to the amount you paid us in the three months before the claim arose.
          We are not liable for lost profits or lost business opportunity. Nothing in these terms takes
          away a right that Indian consumer law gives you.
        </p>
      </Section>

      <Section title="8. Ending the agreement">
        <p>
          You can stop using the service at any time, and delete your account under Your data in Settings. Deleting your account
          removes everyone on your list from our database. See the{' '}
          <Link to="/refunds" className="link">
            refunds and cancellation policy
          </Link>{' '}
          for what happens to a plan you have paid for.
        </p>
      </Section>

      <Section title="9. Governing law">
        <p>
          These terms are governed by the laws of India. The courts of {COMPANY.address.city},{' '}
          {COMPANY.address.state} have exclusive jurisdiction over any dispute, except where the law lets
          you complain elsewhere, such as to a consumer commission.
        </p>
      </Section>

      <Section title="10. Changes">
        <p>
          We may update these terms. If a change materially affects you we will tell you by email
          before it takes effect. Continuing to use the service after that means you accept the
          updated terms.
        </p>
      </Section>

      <Section title="11. Other companies' names">
        <p>
          WhatsApp, Facebook, Instagram, Google and Excel are trademarks of their owners. {COMPANY.tradeName}{' '}
          works with them but is not made or endorsed by them.
        </p>
      </Section>
    </LegalPage>
  );
}

export function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <Section title="1. Summary">
        <p>
          {COMPANY.tradeName} is run by {COMPANY.legalName}, {formattedAddress()}. We keep your account details and the list
          of people you add, so we can tell you who to contact. We do not sell this data, we do not use it for
          advertising, and we never see your card details.
        </p>
      </Section>

      <Section title="2. What we collect">
        <p>
          <strong>Your account:</strong> your email address, business name, password (stored hashed), plan, settings, your own
          message text, and the last day you opened {COMPANY.tradeName}. If you sign in with Google, it tells us your email
          address and an account number, and nothing else. If you joined through another business's invite, we note which one.
        </p>
        <p>
          <strong>People on your list:</strong> name, phone number, city, where the enquiry came from, its date, your notes, and
          its result. We also keep what you record in the app: when you called or messaged, follow-up days and sale
          amounts, plus the score we work out. If you enter what you paid a lead source, we store that too.
        </p>
        <p>
          When you add a file, its rows are sent to our server to be read, but only the details above are saved. The same goes
          for a Google Sheet. If you connect one, we also store its link and read it again when you open the app.
          From your phone's contacts we get only the people you pick.
        </p>
        <p>
          <strong>Enquiry forms:</strong> when someone fills in a business's form, their name, phone
          number and message are saved to that business's list only. The business decides how to use
          them and is who to ask about them.
        </p>
        <p>
          <strong>Facebook and Instagram ads:</strong> if you connect a Facebook Page, Meta sends us the leads from your ad forms:
          the name, phone number and answers each person gave. We do not save the email address. We keep the Page's name, how many lead
          forms it has, an account number for the person who connected it, and an encrypted access key, until you press Disconnect in
          Settings or delete your account.
        </p>
        <p>
          <strong>Notifications:</strong> if you turn them on, an address for your browser from
          Google, Apple, Mozilla or Microsoft. The signal sent through them carries no names or numbers.
        </p>
        <p>
          <strong>Payments:</strong> your plan, the amount, the date and the payment reference from
          Razorpay. Card and UPI details are handled entirely by Razorpay and never reach our
          systems.
        </p>
        <p>
          <strong>Security:</strong> to stop password guessing and form spam, we count tries by email address or IP address.
          Counts that hold either one are deleted within about a day. The companies that run our servers keep
          their own technical logs, which can include IP addresses.
        </p>
      </Section>

      <Section title="3. Why we use it">
        <p>
          Account details let you sign in, and let us run your plan, help you and email you. People on your list are used only to
          give you your own ranked list, reminders and results. We do not use one customer's data to build
          anything for another customer.
        </p>
        <p>
          We email password links when you ask for one. Morning and new-enquiry emails are sent only after you confirm your address. You can stop them
          in Settings or from the link in each one.
        </p>
      </Section>

      <Section title="4. Who else is involved">
        <p>These companies handle data so that {COMPANY.tradeName} can work:</p>
        <ul className="list-disc pl-5 space-y-1">
          <li>MongoDB Atlas stores the database, and Vercel runs the app.</li>
          <li>Brevo or Resend sends our emails. They get your email address and business name, never the people on your list.</li>
          <li>Razorpay takes payments. It gets your email address and business name when you pay.</li>
          <li>Google handles Google sign-in and Google Sheets, and Meta handles Facebook Pages, if you use them.</li>
          <li>Google, Apple, Mozilla or Microsoft delivers notifications, if you turn them on.</li>
        </ul>
        <p>
          Some of them are based outside India and may handle data in other countries. When you tap WhatsApp, the person's number and
          your message open in WhatsApp, under WhatsApp's own terms. We may also have to give data to a court or authority when the law requires it.
        </p>
      </Section>

      <Section title="5. Cookies and browser storage">
        <p>We use only what the app needs to work. There are no advertising or analytics cookies.</p>
        <ul className="list-disc pl-5 space-y-1">
          <li><strong>leadscore_session</strong> (cookie) keeps you signed in for 30 days, and renews while you use the app.</li>
          <li>
            <strong>leadscore_google_state</strong> and <strong>leadscore_meta_state</strong> (cookies) protect you while you sign in with Google or
            connect Facebook. They last up to 10 minutes.
          </li>
          <li><strong>leadscore.signedIn</strong> (browser storage) remembers that you are signed in, until you sign out.</li>
          <li>
            <strong>leadscore.unanswered</strong> (browser storage) holds the person you just called or messaged, so you can say how it went. It
            is used for up to 3 hours, and cleared once you answer or sign out.
          </li>
        </ul>
        <p>
          Razorpay's payment window opens only when you choose to pay, and may set its own cookies. You can clear cookies and storage in your browser, which
          signs you out.
        </p>
      </Section>

      <Section title="6. How it is protected">
        <p>
          Data is sent over encrypted connections. Every request is limited to the signed-in account, so a customer can only reach their own
          records. Passwords are stored hashed, so we cannot read them. No system is perfectly secure, so please use a password you use nowhere else.
        </p>
      </Section>

      <Section title="7. How long we keep it">
        <p>
          We keep your data while your account exists. You can delete one person at any time, or your whole account under Your data in Settings.
          Deleting your account removes it and everyone on your list from our database, along with any connected Facebook Page.
        </p>
        <p>
          We keep records of payments, and of changes we made to an account, after it is deleted. If you delete someone while a Google Sheet is connected, we keep their
          number so that the Sheet does not add them again.
        </p>
      </Section>

      <Section title="8. Your rights">
        <p>
          You may ask us to show you the personal data we hold about you, correct it, or erase it, and you may withdraw
          consent. India's Digital Personal Data Protection Act is bringing in these rights in stages, and we follow them now. Write to{' '}
          {COMPANY.supportEmail} and we will respond within {COMPANY.supportResponseDays} working
          days.
        </p>
        <p>
          If a business has your details in {COMPANY.tradeName}, ask that business first, since it decides how they are used. You can also
          write to us and we will help.
        </p>
      </Section>

      <Section title="9. Children">
        <p>{COMPANY.tradeName} is made for businesses, not children. We do not ask anyone's age.</p>
      </Section>

      <Section title="10. Contact and changes">
        <p>
          For any privacy question or complaint, contact {COMPANY.grievanceOfficer}, our Grievance Officer: email {COMPANY.supportEmail}, call {COMPANY.supportPhone}, or write to{' '}
          {formattedAddress()}. If we change this policy, we will change the date at the top.
        </p>
      </Section>
    </LegalPage>
  );
}

export function RefundsPage() {
  return (
    <LegalPage title="Refunds and Cancellation">
      <Section title="1. Cancelling">
        <p>
          You can stop using {COMPANY.tradeName} at any time. There is no lock-in and no notice
          period. To close your account entirely, open Settings, then Your data, and choose Delete my account. This also deletes
          everyone on your list. If you cannot sign in, email {COMPANY.supportEmail} from your registered address and we will do it
          for you. If you want a refund, ask for it before you delete the account.
        </p>
      </Section>

      <Section title="2. How billing works">
        <p>
          Paid plans are bought as a single payment through Razorpay for the plan you choose. We do
          not store a payment mandate and we do not take money from you automatically. Nothing is
          charged again unless you choose to pay again.
        </p>
        <p>
          Each payment covers 30 days or 365 days, whichever you choose. After that you can still view, work through and export your
          leads, but adding new ones needs a renewal. Renewing the same plan early adds to
          the time you have left. If you move to another plan, the new one starts at once and the
          time you have left is kept: day for day on a cheaper plan, and for fewer days on a dearer
          one, in proportion to their 30-day prices. The exact number is shown before you pay.
        </p>
      </Section>

      <Section title="3. Refunds">
        <p>
          If you have paid for a plan and have not used it, write to us within{' '}
          {COMPANY.refundWindowDays} days of the payment and we will refund it in full.
        </p>
        <p>
          After that period, or once you have uploaded and scored leads under the plan, the payment
          is generally non-refundable, because the service has been delivered. If something went
          wrong on our side — the service was unavailable, or it did not do what this site says it
          does — tell us and we will put it right or refund you. We would rather refund an unhappy
          customer than argue.
        </p>
      </Section>

      <Section title="4. Duplicate or failed payments">
        <p>
          If you were charged twice, or money left your account but your plan did not activate,
          email {COMPANY.supportEmail} with the payment reference. We will verify it with Razorpay
          and refund the extra amount in full.
        </p>
      </Section>

      <Section title="5. How refunds are paid">
        <p>
          Approved refunds are sent back to the original payment method through Razorpay. We start
          the refund within {COMPANY.supportResponseDays} working days of approving it; your bank
          then typically takes 5 to 7 working days to show it.
        </p>
      </Section>

      <Section title="6. How to ask">
        <p>
          Email {COMPANY.supportEmail} from your registered email address with your payment
          reference and a line about what went wrong. We reply within{' '}
          {COMPANY.supportResponseDays} working days.
        </p>
      </Section>
    </LegalPage>
  );
}

export function ContactPage() {
  const rows = [
    { icon: Mail, label: 'Email', value: COMPANY.supportEmail, href: `mailto:${COMPANY.supportEmail}` },
    { icon: Phone, label: 'Phone (calls)', value: COMPANY.supportPhone, href: telLink(COMPANY.supportPhone) },
    { icon: MessageCircle, label: 'WhatsApp', value: COMPANY.supportWhatsApp, href: SUPPORT_CHAT_URL },
    { icon: MapPin, label: 'Address', value: formattedAddress(), href: null },
  ];

  return (
    <LegalPage title="Contact Us">
      <Section title="Get in touch">
        <p>
          Questions about the product, your plan, a payment, or your data — any of these reach a
          person, not a queue. We reply within {COMPANY.supportResponseDays} working days.
        </p>
      </Section>

      <div className="mt-5 space-y-3">
        {rows.map((row) => (
          <div key={row.label} className="flex items-start gap-3 bg-white border border-line rounded-lg px-4 py-3">
            <row.icon className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
            <div className="min-w-0">
              <p className="text-base text-slate-700">{row.label}</p>
              <p className="text-base text-slate-800 break-words">
                {row.href ? <a href={row.href} className="link">{row.value}</a> : row.value}
              </p>
            </div>
          </div>
        ))}
      </div>

      <a href={SUPPORT_CHAT_URL} target="_blank" rel="noopener noreferrer" className="btn-chat mt-5">
        <MessageCircle className="h-5 w-5" aria-hidden="true" />
        Chat on WhatsApp
      </a>

      <Section title="Complaints">
        <p>
          {COMPANY.grievanceOfficer}, the owner, is our Grievance Officer. Use the email, phone or address above and
          say it is a complaint. You will get a reply within {COMPANY.supportResponseDays} working days.
        </p>
      </Section>

      <Section title="Operated by">
        <p>
          {COMPANY.legalName}
          {COMPANY.gstin ? `, GSTIN ${COMPANY.gstin}` : ''}
        </p>
      </Section>
    </LegalPage>
  );
}
