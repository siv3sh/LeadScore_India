import { afterEach, describe, expect, it, vi } from 'vitest';
import { canPickContacts, numberIn, pickContacts, separateNumbers } from './contacts';
import { guessColumnMapping, mapRowsToLeadsWithHeaders, parseCSV } from './csvParser';

const read = (text: string) => {
  const { headers, rows } = parseCSV(text);
  return mapRowsToLeadsWithHeaders(headers, rows, guessColumnMapping(headers, rows)).map(({ name, phone }) => [name, phone.replace(/\D/g, '')]);
};

describe('a number copied from a chat', () => {
  it('is found among the other words', () => {
    expect(numberIn('[10:22, 12/05/2026] +91 98470 00000: Do you have a blue sofa?')).toBe('+91 98470 00000');
    expect(numberIn(' 98470-11111 ')).toBe('98470-11111');
    expect(numberIn('Blue sofa')).toBeNull();
  });
  it('never takes in the quantity, time or size written after it', () => {
    for (const [text, number] of [
      ['98470 00000 2 seater sofa', '98470 00000'], ['9847000000 5pm', '9847000000'], ['9895000000 10 chairs', '9895000000'],
      ['91847 00000 22 chairs', '91847 00000'], ['91 98470 00000 2 sofas', '91 98470 00000'], ['919847000000 2 sofas', '919847000000'],
      ['0 98470 00000 3 BHK', '0 98470 00000'], ['+91-98470-00000 12 pieces', '+91-98470-00000'], ['7 98470 00000', '98470 00000'],
      ['0484 2345678 2 chairs', '0484 2345678'], ['+65 9123 4567 10 chairs', '+65 9123 4567'], ['+33 6 12 34 56 78', '+33 6 12 34 56 78'],
      ['2026-12-05 9847000000', '9847000000'],
    ]) expect(numberIn(text)).toBe(number);
  });
});

describe('names and numbers from notes', () => {
  it('are separated however they were written', () => {
    expect(read(separateNumbers('Anjali 98470 00000\nRahul Nair - +91 98950-00000\n9847011111 Meera'))).toEqual([
      ['Anjali', '9847000000'], ['Rahul Nair', '919895000000'], ['Meera', '9847011111'],
    ]);
  });
  it('keep what comes after the number as a note', () => {
    const rows = (text: string) => {
      const { headers, rows } = parseCSV(separateNumbers(text));
      return mapRowsToLeadsWithHeaders(headers, rows, guessColumnMapping(headers, rows)).map(({ name, phone, note }) => [name, phone, note]);
    };
    expect(rows('Name and number\nAnjali 98470 00000 2 seater sofa\nRahul - 9895000000 - 2BHK Kochi\n9847011111 5pm')).toEqual([
      ['Anjali', '98470 00000', '2 seater sofa'], ['Rahul', '9895000000', '2BHK Kochi'], ['Unknown', '9847011111', '5pm'],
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
