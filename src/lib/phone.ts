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
