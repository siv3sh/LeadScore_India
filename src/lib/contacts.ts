/** Chrome on Android can hand over only the contacts someone picks. Other browsers cannot. */
interface ContactPicker {
  select(fields: ['name', 'tel'], options: { multiple: true }): Promise<{ name?: string[]; tel?: string[] }[]>;
}

const picker = () => (navigator as { contacts?: ContactPicker }).contacts;

export const canPickContacts = () => typeof picker()?.select === 'function';

const cell = (value: string) => `"${value.replace(/"/g, '""')}"`;

/** The picked people as a list ready to check, or null when nobody was picked. */
export async function pickContacts(): Promise<string | null> {
  const picked = await picker()!.select(['name', 'tel'], { multiple: true });
  const rows = picked.filter(({ tel }) => tel?.[0]).map(({ name, tel }) => `${cell(name?.[0] ?? '')},${cell(tel![0])}`);
  return rows.length > 0 ? `name,phone\n${rows.join('\n')}` : null;
}

const NUMBER = /\+?\d(?:[\s-]?\d){9,13}/;

/** The phone number inside something copied from a chat. */
export const numberIn = (text: string) => NUMBER.exec(text)?.[0] ?? null;

/** "Anjali 98470 00000", the way people write in notes and chats, as a name and a number. */
export function separateNumbers(text: string): string {
  if (/[,;\t|]/.test(text)) return text;
  return text
    .split(/\r?\n/)
    .map((line) => {
      const found = NUMBER.exec(line);
      if (!found) return line;
      const name = (line.slice(0, found.index) + line.slice(found.index + found[0].length)).replace(/^[\s:.-]+|[\s:.-]+$/g, '');
      return `${name},${found[0]}`;
    })
    .join('\n');
}
