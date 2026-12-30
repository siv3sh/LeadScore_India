import { describe, expect, it } from 'vitest';
import { guessColumnMapping, mapRowsToLeadsWithHeaders, parseCSV } from './csvParser';
import { whatsappNumber } from './display';
import { cleanPhone, isShortened, phoneKey } from './phone';
import { decodeText, selectSheet } from './spreadsheet';

const read = (csv: string) => {
  const { headers, rows } = parseCSV(csv);
  return mapRowsToLeadsWithHeaders(headers, rows, guessColumnMapping(headers, rows));
};

describe('phone numbers', () => {
  it.each([
    ['9847012345.0', '919847012345'],
    ['9.847012345E+09', '919847012345'],
    ['919847012345.00', '919847012345'],
    ['9847012345 / 9895098950', '919847012345'],
    ['9847012345 9895098950', '919847012345'],
    ['9847012345,9895098950', '919847012345'],
    ['9847012345 ext 12', '919847012345'],
    ['Raju 98470-12345 (home)', '919847012345'],
    ['+91 098470 12345', '919847012345'],
    ['(0484) 2345678', '914842345678'],
    ['९८४७०१२३४५', '919847012345'],
    ['൯൮൪൭൦൧൨൩൪൫', '919847012345'],
    ['+971 50 123 4567', '971501234567'],
    ['00971501234567', '971501234567'],
    ['+65 9123 4567', '6591234567'],
  ])('%s reaches the right person', (typed, dialled) => {
    expect(whatsappNumber(cleanPhone(typed))).toBe(dialled);
    expect(phoneKey(typed)).toBe(dialled.slice(-10));
  });
  it.each(['0000000000', '9999999999', '9.85E+09', '12345', 'none', ''])('refuses %s', (typed) => {
    expect(phoneKey(typed)).toBeNull();
  });
  it('knows when digits were lost', () => {
    expect(isShortened('9.85E+09')).toBe(true);
    expect(isShortened('9.847012345E+09')).toBe(false);
  });
});

describe('remarks', () => {
  const notes = (csv: string) => read(csv).map((lead) => [lead.status, lead.note]);
  it('keeps what was written and still reads results', () => {
    expect(notes('name,phone,remarks\nA,9847012345,"Wants blue sofa, call after 6"\nB,9847012346,Purchased\nC,9847012347,\nD,9847012348,Follow up')).toEqual([
      ['wants_blue_sofa,_call_after_6', 'Wants blue sofa, call after 6'], ['won', ''], ['unknown', ''], ['follow_up', ''],
    ]);
  });
  it('joins a notes column with a remark in the status column', () => {
    expect(notes('name,phone,status,requirement\nA,9847012345,Not picking up,3BHK\nB,9847012346,Bought,2BHK')).toEqual([
      ['not_picking_up', '3BHK. Not picking up'], ['won', '2BHK'],
    ]);
  });
});

describe('untidy files', () => {
  it('skips a title above the column names', () => {
    expect(read('Lotus Interiors 2026,,\n,,\nName,Mobile,Source\nAnu,9847012345,FB')).toMatchObject([{ name: 'Anu', phone: '9847012345', source: 'fb' }]);
  });
  it('reads semicolons', () => {
    expect(read('Name;Mobile;Source\nAnu;9847012345;FB')).toMatchObject([{ name: 'Anu', source: 'fb' }]);
  });
  it('is not confused by words JavaScript objects already have', () => {
    expect(read('name,phone,source,status\nAnu,9847012345,constructor,constructor')).toMatchObject([{ source: 'other', status: 'unknown' }]);
  });
  it('reads Excel day numbers and 5th Aug, and ignores impossible years', () => {
    const [serial, ordinal, typo] = read('name,phone,date\nA,9847012345,45917\nB,9847012346,5th Aug 2026\nC,9847012347,05/08/2206');
    expect(new Date(serial.created_at).toDateString()).toBe('Wed Sep 17 2025');
    expect(new Date(ordinal.created_at).toDateString()).toBe('Wed Aug 05 2026');
    expect(typo.created_at).toBe('');
  });
  it('reads UTF-16 and Windows-1252 text', () => {
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x41, 0, 0x05, 0x0d]))).toContain('Aഅ');
    expect(decodeText(new Uint8Array([0x52, 0xe9]))).toBe('Ré');
  });
  it('uses the tab with phone numbers, not a summary in front of it', () => {
    const { chosen, skipped } = selectSheet([{ name: 'Summary', csv: 'Total,40' }, { name: 'Leads', csv: 'name,phone\nAnu,9847012345' }]);
    expect([chosen.name, skipped]).toEqual(['Leads', ['Summary']]);
  });
});

it('does not take a quantity beside the number as part of it', () => {
  expect(cleanPhone('9847000000 5pm')).toBe('9847000000');
  expect(phoneKey('98470 00000 2 sofas')).toBe('9847000000');
});
