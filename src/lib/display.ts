/** Friendly names for the sources the ranking knows. */
const SOURCE_LABELS: Record<string, string> = {
  fb: 'Facebook',
  ig: 'Instagram',
  google: 'Google',
  referral: 'Referral',
  walkin: 'Walk-in',
  whatsapp: 'WhatsApp',
  website: 'Website',
  justdial: 'Justdial',
  indiamart: 'IndiaMART',
  other: 'Other',
};

export function formatSource(source: string | null): string {
  if (!source) return '—';
  const key = source.toLowerCase();
  const known = key in {} ? undefined : SOURCE_LABELS[key];
  if (known) return known;
  // An unrecognised source still needs to read like a label, not a slug.
  return source
    .split(/[_\s-]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/** Whole rupees — sale values are never precise enough to warrant paise. */
export function formatINR(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

/** "today", "2 days ago", "in 3 days", or a date once it is further away. */
export function relativeDay(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(date) - midnight(now)) / 86400000);
  if (Math.abs(days) <= 30) return new Intl.RelativeTimeFormat('en-IN', { numeric: 'auto' }).format(days, 'day');
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * wa.me needs a country code and digits only. Returns null when the number
 * cannot be trusted, so the caller can disable the button instead of opening a
 * broken chat.
 */
export function whatsappNumber(phone: string | null): string | null {
  if (!phone) return null;
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  // +65 9123 4567 has ten digits too, but its code is already there.
  if (/^\s*\+(?!91)/.test(phone)) return digits.length >= 8 && digits.length <= 15 ? digits : null;
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  if (digits.length === 13 && digits.startsWith('910')) return `91${digits.slice(3)}`;
  // Any other length is either an international number we cannot infer a code
  // for, or junk.
  return digits.length >= 11 && digits.length <= 15 ? digits : null;
}

/** tel: URIs must not contain spaces or formatting characters. */
export function telLink(phone: string | null): string | null {
  if (!phone) return null;
  let cleaned = phone.replace(/[^\d+]/g, '');
  // Spreadsheets often drop the + from +91, and phones do not dial 91 98470 00000 without it.
  if (/^91\d{10}$/.test(cleaned)) cleaned = `+${cleaned}`;
  else if (/^910\d{10}$/.test(cleaned)) cleaned = `+91${cleaned.slice(3)}`;
  return cleaned.replace(/\D/g, '').length >= 6 ? `tel:${cleaned}` : null;
}

/** Wa.me URL; optional prefilled message for one-tap outreach. */
export function whatsappHref(phone: string | null, message?: string): string | null {
  const digits = whatsappNumber(phone);
  if (!digits) return null;
  if (!message?.trim()) return `https://wa.me/${digits}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message.trim())}`;
}

/** Opens WhatsApp to choose who to send it to. */
export function whatsappShareHref(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

/** Whole days from today to a date picked as 2026-12-31. */
export function daysUntil(date: string, now = new Date()): number {
  const [year, month, day] = date.split('-').map(Number);
  return Math.round((Date.UTC(year, month - 1, day) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
}

export function inDays(days: number): Date {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date;
}

/** The same day of the month, or its last day when that month is shorter. */
export function inMonths(months: number, now = new Date()): Date {
  const lastDay = new Date(now.getFullYear(), now.getMonth() + months + 1, 0).getDate();
  return new Date(now.getFullYear(), now.getMonth() + months, Math.min(now.getDate(), lastDay));
}

/** "26 Feb", with the year only when it is a different one. */
export function shortDate(date: Date, now = new Date()): string {
  return date.toLocaleDateString('en-IN', {
    day: 'numeric', month: 'short', ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' as const }),
  });
}

/** The heading a follow-up is listed under. */
export function followUpGroup(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(date) - midnight(now)) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days <= 7) return 'Next 7 days';
  const month = date.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  return date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear() ? 'Later this month' : month;
}
