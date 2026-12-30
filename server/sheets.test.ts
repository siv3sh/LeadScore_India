import { expect, it } from 'vitest';
import type { ColumnMapping } from '../src/lib/csvParser.js';
import { currentColumns } from './sheets.js';

const chosen: ColumnMapping = {
  name: 'name', phone: 'whatsapp', city: '', source: 'source', created_at: 'date', status: 'status', note: '', order_value: '', num_orders: '',
};
const rows = [['Asha', '9847000001', '9895000001', '', 'new']];

it('keeps the owner’s choice, even without a name column', () => {
  const headers = ['whatsapp', 'phone', 'status'];
  const { mapping } = currentColumns({ ...chosen, name: '' }, [], headers, rows);
  expect(mapping).toMatchObject({ name: '', phone: 'whatsapp', status: 'status' });
});
it('follows a renamed column, or says which one it lost', () => {
  const seen = ['name', 'phone', 'status'];
  expect(currentColumns(chosen, seen, ['name', 'whatsapp', 'outcome'], rows)).toMatchObject({ mapping: { status: 'outcome' }, lost: [] });
  expect(currentColumns(chosen, seen, ['name', 'whatsapp', 'kya hua'], rows)).toMatchObject({ mapping: { status: 'status' }, lost: ['Result'] });
  // Never in the Sheet, so nothing is missing.
  expect(currentColumns(chosen, ['name', 'phone'], ['name', 'whatsapp'], rows).lost).toEqual([]);
});
