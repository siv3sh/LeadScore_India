import { findNumber } from './phone';

/** Chrome on Android can hand over only the contacts someone picks. Other browsers cannot. */
interface ContactPicker {
  select(fields: ['name', 'tel'], options: { multiple: true }): Promise<{ name?: string[]; tel?: string[] }[]>;
}

const picker = () => (typeof navigator === 'undefined' ? undefined : (navigator as { contacts?: ContactPicker }).contacts);

export const canPickContacts = () => typeof picker()?.select === 'function';

const cell = (value: string) => `"${value.replace(/"/g, '""')}"`;

/** The picked people as a list ready to check, or null when nobody was picked. */
export async function pickContacts(): Promise<string | null> {
  const picked = await picker()!.select(['name', 'tel'], { multiple: true });
  const rows = picked.filter(({ tel }) => tel?.[0]).map(({ name, tel }) => `${cell(name?.[0] ?? '')},${cell(tel![0])}`);
  return rows.length > 0 ? `name,phone\n${rows.join('\n')}` : null;
}

/** The phone number inside something copied from a chat. */
export const numberIn = (text: string) => findNumber(text)?.text ?? null;

/**
 * "Anjali 98470 00000 2 seater sofa", the way people write in notes and chats, as a
 * name, a number and a note.
 */
export function separateNumbers(text: string): string {
  if (/[,;\t|]/.test(text)) return text;
  const tidy = (part: string) => part.replace(/^[\s:.-]+|[\s:.-]+$/g, '');
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  const found = lines.map(findNumber);
  const first = found.findIndex(Boolean);
  if (first < 0) return text;
  // Lines above the first number are a title or column names.
  const rows = lines.slice(first).map((line, i) => {
    const number = found[first + i];
    if (!number) return [tidy(line), '', ''];
    const before = tidy(line.slice(0, number.index));
    const after = tidy(line.slice(number.index + number.text.length));
    // With nothing in front, what follows is the name, unless it is "2 seater" or "5pm".
    return before || /^\d/.test(after) ? [before, number.text, after] : [after, number.text, ''];
  });
  return ['name,phone,note', ...rows.map((row) => row.map(cell).join(','))].join('\n');
}
