import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ShopPage } from '@/components/Shop';
import { FieldError, Notice, Spinner } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { PHONE_ERROR, phoneProblem } from '@/lib/phone';
import type { Language } from '@/types';

const TEXT: Record<Language, Record<'ask' | 'name' | 'phone' | 'note' | 'send' | 'privacy' | 'thanks' | 'soon', string>> = {
  en: {
    ask: 'Send an enquiry', name: 'Your name', phone: 'Phone number', note: 'What are you looking for?', send: 'Send enquiry',
    privacy: 'They will use your number to call or WhatsApp you about this enquiry. Your details are saved for them in LeadScore.', thanks: 'Thank you', soon: 'Your enquiry has reached them. They will contact you soon.',
  },
  hi: {
    ask: 'पूछताछ भेजें', name: 'आपका नाम', phone: 'फ़ोन नंबर', note: 'आपको क्या चाहिए?', send: 'भेजें',
    privacy: 'इस पूछताछ के बारे में आपको इस नंबर पर कॉल या WhatsApp किया जाएगा। आपकी जानकारी उनके लिए LeadScore में सेव होगी।', thanks: 'धन्यवाद', soon: 'आपकी पूछताछ मिल गई है। जल्द ही आपसे संपर्क किया जाएगा।',
  },
  ml: {
    ask: 'അന്വേഷണം അയയ്ക്കുക', name: 'നിങ്ങളുടെ പേര്', phone: 'ഫോൺ നമ്പർ', note: 'എന്താണ് വേണ്ടത്?', send: 'അയയ്ക്കുക',
    privacy: 'ഈ അന്വേഷണത്തെക്കുറിച്ച് ഈ നമ്പറിൽ വിളിക്കുകയോ WhatsApp ചെയ്യുകയോ ചെയ്യും. നിങ്ങളുടെ വിവരങ്ങൾ അവർക്കായി LeadScore-ൽ സൂക്ഷിക്കും.', thanks: 'നന്ദി', soon: 'നിങ്ങളുടെ അന്വേഷണം ലഭിച്ചു. ഉടൻ ബന്ധപ്പെടും.',
  },
};

/** The page a business's own customers fill in. No account needed. */
export default function EnquiryPage() {
  const { code } = useParams();
  const [params] = useSearchParams();
  const [form, setForm] = useState<{ businessName: string; language: Language } | null>(null);
  const [values, setValues] = useState({ name: '', phone: '', note: '', website: '' });
  const [state, setState] = useState<'open' | 'sending' | 'sent'>('open');
  const [error, setError] = useState<string | null>(null);
  const set = (key: keyof typeof values) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setValues({ ...values, [key]: e.target.value });

  useEffect(() => {
    api<{ businessName: string; language: Language }>(`/form/${code}`)
      .then((found) => { setForm(found); document.title = found.businessName; })
      .catch((err) => setError(errorText(err)));
  }, [code]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState('sending');
    setError(null);
    try {
      await api(`/form/${code}`, { method: 'POST', body: { ...values, source: params.get('s') } });
      setState('sent');
    } catch (err) {
      setError(errorText(err));
      setState('open');
    }
  }

  if (!form && !error) return <Spinner full />;
  const words = TEXT[form?.language ?? 'en'];
  return (
    <ShopPage
      name={form?.businessName} lang={form?.language}
      below={
        <p className="mt-5 text-center text-base text-slate-700">
          Form by <Link to="/" className="link">LeadScore</Link>
        </p>
      }
    >
        <h1 className="page-title break-words">{form ? form.businessName : 'Enquiry form'}</h1>
        {state === 'sent' ? (
          <div role="status" className="mt-4">
            <p className="text-xl font-semibold text-green-800">{words.thanks}</p>
            <p className="mt-1">{words.soon}</p>
          </div>
        ) : (
          <>
            {form && <p className="mt-1 text-slate-700">{words.ask}</p>}
            {error && error !== PHONE_ERROR && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
            {form && (
              <form onSubmit={submit} className="mt-4 space-y-4">
                <div>
                  <label htmlFor="your-name" className="field-label">{words.name}</label>
                  <input id="your-name" required maxLength={120} autoComplete="name" value={values.name} onChange={set('name')} className="input-field" />
                </div>
                <div>
                  <label htmlFor="your-phone" className="field-label">{words.phone}</label>
                  <input id="your-phone" type="tel" required maxLength={30} autoComplete="tel" value={values.phone} onChange={set('phone')} className="input-field" {...phoneProblem(error, 'your-phone')} />
                  {error === PHONE_ERROR && <FieldError id="your-phone-error">{error}</FieldError>}
                </div>
                <div>
                  <label htmlFor="your-note" className="field-label">{words.note}</label>
                  <textarea id="your-note" rows={3} maxLength={500} value={values.note} onChange={set('note')} className="input-field" />
                </div>
                {/* People never see this box; programs that fill in every form do. */}
                <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={values.website} onChange={set('website')} className="absolute -left-[9999px]" />
                <p className="text-base text-slate-700">{words.privacy} <Link to="/privacy" lang="en" className="link">Privacy</Link></p>
                <button disabled={state === 'sending'} className="btn-primary w-full min-h-12">{words.send}</button>
              </form>
            )}
          </>
        )}
    </ShopPage>
  );
}
