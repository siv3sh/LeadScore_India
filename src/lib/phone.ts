/** Sent by the server and matched by the forms, which show it next to the phone box. */
export const PHONE_ERROR = 'Enter a 10-digit phone number.';

/** For the phone box: marks it wrong and points to the message under it. */
export const phoneProblem = (error: string | null, id: string) =>
  error === PHONE_ERROR ? { 'aria-invalid': true, 'aria-describedby': `${id}-error` } : {};

const SCIENTIFIC = /^(\d(?:\.\d+)?)e\+?(\d{1,2})$/i;

/** True for 9.85E+09, where the program that saved the file dropped digits. */
export function isShortened(value: string): boolean {
  const match = SCIENTIFIC.exec(value.trim());
  return match !== null && match[1].replace('.', '').length < Number(match[2]) + 1;
}

/**
 * Ways a number is written, surest first. An Indian mobile has exactly ten digits, so
 * whatever follows it ("2 seater", "5pm") is never taken as part of the number.
 */
const NUMBERS = [
  // +91 or 0091, a separate 91, 91 joined to a number written in one or two halves, 0, or none.
  /(?<!\d)(?:(?:\+|00)91[\s-]?|91[\s-]|91(?=[6-9]\d{4}[\s-]?\d{5}(?!\d))|0[\s-]?)?[6-9](?:[\s-]?\d){9}(?!\d)/,
  // A landline with its area code.
  /(?<!\d)0(?:[\s-]?\d){10}(?!\d)/,
];
const FOREIGN = /\+(?!91)\d(?:[\s-]?\d){9,13}(?!\d)/;
const ANY_NUMBER = /\+?\d(?:[\s-]?\d){9,13}/;

/** "+65 9123 4567 10" is a number and a quantity: a short last group after longer ones. */
function withoutQuantity(found: string): string {
  const shorter = /^(.*\d{3})[\s-]\d{1,2}$/.exec(found)?.[1];
  return shorter && shorter.replace(/\D/g, '').length >= 10 ? shorter : found;
}

/** The first phone number inside a sentence, exactly as it is written there. */
export function findNumber(text: string): { text: string; index: number } | null {
  const foreign = FOREIGN.exec(text);
  if (foreign) return { text: withoutQuantity(foreign[0]), index: foreign.index };
  for (const pattern of NUMBERS) {
    const found = pattern.exec(text);
    if (found) return { text: found[0], index: found.index };
  }
  const found = ANY_NUMBER.exec(text);
  return found && { text: withoutQuantity(found[0]), index: found.index };
}

/**
 * One dialable number from a phone cell. Spreadsheets hold 9847012345.0,
 * 9.847012345E+09, two numbers with a slash, or a name beside the number.
 * Reading digits straight from those would give somebody else's number.
 */
export function cleanPhone(value: string): string {
  // Devanagari and Malayalam digits.
  let phone = value.trim().replace(/[०-९൦-൯]/g, (d) => String((d.charCodeAt(0) - 0x66) % 0x80 % 10));
  if (isShortened(phone)) return '';
  if (SCIENTIFIC.test(phone)) phone = String(Number(phone));
  phone = phone.replace(/^(\+?\d+)\.0+$/, '$1');

  const digits = phone.replace(/\D/g, '');
  if (digits.length <= 13 && /^[+\d\s().-]*$/.test(phone)) return phone;
  // More than one number, or words around it: keep the first that is long enough.
  const beside = /\p{L}/u.test(phone) ? findNumber(phone)?.text : null;
  if (beside) return beside;
  const parts = phone.match(/\+?\d[\d\s().-]*/g) ?? [];
  const first = parts.find((part) => part.replace(/\D/g, '').length >= 10)?.trim() ?? phone;
  if (first.replace(/\D/g, '').length <= 15) return first;
  return /(?:\+?91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}/.exec(first)?.[0] ?? first;
}

/** Last ten digits, so +91, 0 and spacing variants of a number match. */
export function phoneKey(phone: string | null): string | null {
  const digits = cleanPhone(phone ?? '').replace(/\D/g, '');
  const key = digits.slice(-10);
  // 0000000000 and 9999999999 are typed when there is no number.
  return digits.length >= 10 && !/^(\d)\1{9}$/.test(key) ? key : null;
}
