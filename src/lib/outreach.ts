import type { Language, LeadView } from '../types/index.js';

export type WaTemplateId = 'new_enquiry' | 'follow_up' | 'missed_call' | 'soft_nudge' | 'custom';

export const LANGUAGES: { id: Language; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'हिन्दी' },
  { id: 'ml', label: 'മലയാളം' },
];

export const WA_TEMPLATES: { id: WaTemplateId; label: string }[] = [
  { id: 'new_enquiry', label: 'Thanks for enquiring' },
  { id: 'follow_up', label: 'Follow up' },
  { id: 'missed_call', label: 'Missed call' },
  { id: 'soft_nudge', label: 'Still interested?' },
  { id: 'custom', label: 'My own message' },
];

export const DEFAULT_CUSTOM_MESSAGE =
  'Hi {name}, this is {business}. Are you still interested? Reply here and I will help.';

const NEW_ENQUIRY_MS = 2 * 86400000;
const OLD_ENQUIRY_MS = 30 * 86400000;

/** The message that fits where things stand, so nobody has to choose one. */
export function suggestedTemplate(
  lead: Pick<LeadView, 'attempts' | 'lastVia' | 'enquiredAt' | 'planned'>,
  hasOwnMessage: boolean
): WaTemplateId {
  if (lead.planned) return 'follow_up';
  if (lead.attempts > 0) return lead.lastVia === 'call' ? 'missed_call' : 'soft_nudge';
  if (hasOwnMessage) return 'custom';
  const age = lead.enquiredAt ? Date.now() - Date.parse(lead.enquiredAt) : null;
  if (age === null) return 'follow_up';
  if (age < NEW_ENQUIRY_MS) return 'new_enquiry';
  return age > OLD_ENQUIRY_MS ? 'soft_nudge' : 'follow_up';
}

function who(name: string): string {
  const trimmed = name.trim();
  return trimmed || 'there';
}

/** Prefill text for wa.me — English / Hindi / Malayalam templates, or the user's own. */
export function whatsappTemplateMessage(
  template: WaTemplateId,
  lang: Language,
  name: string,
  business: string,
  customMessage: string | null = null
): string {
  const w = who(name);
  switch (template) {
    case 'custom':
      // Functions, because a plain replacement string would treat $& specially.
      return (customMessage || DEFAULT_CUSTOM_MESSAGE).replace(/\{name\}/gi, () => w).replace(/\{business\}/gi, () => business);
    case 'new_enquiry':
      switch (lang) {
        case 'hi':
          return `नमस्ते ${w}, यह ${business} है। आपकी पूछताछ के लिए धन्यवाद। बात करने का अच्छा समय कब रहेगा?`;
        case 'ml':
          return `ഹായ് ${w}, ഇത് ${business}. നിങ്ങളുടെ അന്വേഷണത്തിന് നന്ദി. സംസാരിക്കാൻ നല്ല സമയം എപ്പോഴാണ്?`;
        case 'en':
          return `Hi ${w}, this is ${business}. Thank you for your enquiry. When would be a good time to talk?`;
        default: {
          const _exhaustive: never = lang;
          return _exhaustive;
        }
      }
    case 'follow_up':
      switch (lang) {
        case 'hi':
          return `नमस्ते ${w}, यह ${business} की ओर से एक छोटा फॉलो-अप है। बात करने का अच्छा समय कब रहेगा?`;
        case 'ml':
          return `ഹായ് ${w}, ഇത് ${business}. ഒരു ചെറിയ ഫോളോ-അപ്പ് ആണ്. സംസാരിക്കാൻ നല്ല സമയം എപ്പോഴാണ്?`;
        case 'en':
          return `Hi ${w}, this is a quick follow-up from ${business}. When would be a good time to talk?`;
        default: {
          const _exhaustive: never = lang;
          return _exhaustive;
        }
      }
    case 'missed_call':
      switch (lang) {
        case 'hi':
          return `नमस्ते ${w}, यह ${business} है। हमने कॉल किया था लेकिन बात नहीं हो पाई। अब बात कर सकते हैं क्या?`;
        case 'ml':
          return `ഹായ് ${w}, ഇത് ${business}. ഞങ്ങൾ കോൾ ചെയ്തിരുന്നു, പക്ഷേ ബന്ധപ്പെടാൻ കഴിഞ്ഞില്ല. ഇപ്പോൾ സംസാരിക്കാമോ?`;
        case 'en':
          return `Hi ${w}, this is ${business}. We tried calling but couldn't reach you. Is now a good time for a quick chat?`;
        default: {
          const _exhaustive: never = lang;
          return _exhaustive;
        }
      }
    case 'soft_nudge':
      switch (lang) {
        case 'hi':
          return `नमस्ते ${w}, यह ${business} है। सिर्फ याद दिलाने के लिए — क्या आप अभी भी दिलचस्पी रखते हैं? एक छोटे जवाब से मदद होगी।`;
        case 'ml':
          return `ഹായ് ${w}, ഇത് ${business}. ഒരു ഓർമ്മപ്പെടുത്തൽ മാത്രം — നിങ്ങൾക്ക് ഇപ്പോഴും താൽപ്പര്യമുണ്ടോ? ഒരു ചെറിയ മറുപടി മതി.`;
        case 'en':
          return `Hi ${w}, this is ${business}, just checking in — are you still interested? A short reply helps us help you faster.`;
        default: {
          const _exhaustive: never = lang;
          return _exhaustive;
        }
      }
    default: {
      const _exhaustive: never = template;
      return _exhaustive;
    }
  }
}
