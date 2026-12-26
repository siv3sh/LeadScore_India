import { expect, it } from 'vitest';
import { litPeople, signText } from './Shop';

it('lights one person per contact when everyone fits', () => {
  expect([0, 1, 2, 3].map((done) => litPeople(done, 3).lit)).toEqual([0, 1, 2, 3]);
});

it('shows the first contact at once and only finishes on the last', () => {
  expect(litPeople(1, 20)).toEqual({ drawn: 7, lit: 1 });
  expect(litPeople(19, 20).lit).toBe(6);
  expect(litPeople(25, 20).lit).toBe(7);
  expect(litPeople(0, 0)).toEqual({ drawn: 0, lit: 0 });
});

it('keeps whole words of a long name on the sign', () => {
  expect(signText('Lotus Interiors')).toBe('Lotus Interiors');
  expect(signText('Sri Venkateshwara Enterprises and Sons Private Limited')).toBe('Sri Venkateshwara');
  expect(signText('A'.repeat(60))).toHaveLength(23);
});
