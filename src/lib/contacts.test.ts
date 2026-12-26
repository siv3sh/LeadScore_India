import { afterEach, describe, expect, it, vi } from 'vitest';
import { canPickContacts, pickContacts, separateNumbers } from './contacts';
import { guessColumnMapping, mapRowsToLeadsWithHeaders, parseCSV } from './csvParser';

const read = (text: string) => {
  const { headers, rows } = parseCSV(text);
  return mapRowsToLeadsWithHeaders(headers, rows, guessColumnMapping(headers, rows)).map(({ name, phone }) => [name, phone.replace(/\D/g, '')]);
};

describe('names and numbers from notes', () => {
  it('are separated however they were written', () => {
    expect(read(separateNumbers('Anjali 98470 00000\nRahul Nair - +91 98950-00000\n9847011111 Meera'))).toEqual([
      ['Anjali', '9847000000'], ['Rahul Nair', '919895000000'], ['Meera', '9847011111'],
    ]);
  });
  it('are left alone when they already have columns', () => {
    const list = 'name,phone\nAsha,98470 11111';
    expect(separateNumbers(list)).toBe(list);
  });
});

describe('phone contacts', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('are offered only where the phone allows it', () => {
    vi.stubGlobal('navigator', {});
    expect(canPickContacts()).toBe(false);
  });
  it('keep odd names whole and leave out people without a number', async () => {
    const select = vi.fn().mockResolvedValue([{ name: ['Asha "Ash", Kochi'], tel: ['+91 98470 11111'] }, { name: ['No number'], tel: [] }]);
    vi.stubGlobal('navigator', { contacts: { select } });
    expect(read((await pickContacts())!)).toEqual([['Asha "Ash", Kochi', '919847011111']]);
    select.mockResolvedValue([]);
    expect(await pickContacts()).toBeNull();
  });
});
