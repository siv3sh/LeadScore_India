import { normalizeSource, SOURCES } from '../src/lib/csvParser.js';
import type { CostsView } from '../src/types/index.js';
import { costs, ensureIndexes, leads, type UserDoc } from './db.js';
import { UserError } from './input.js';
import { currentMonth } from './plan.js';

function monthRange(month: string): { $gte: Date; $lt: Date } {
  if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month) || month > currentMonth()) throw new UserError('Choose a month up to this one.');
  const [year, number] = month.split('-').map(Number);
  return { $gte: new Date(year, number - 1, 1), $lt: new Date(year, number, 1) };
}

/** What each source cost in a month, against the people who enquired in it: those are what the money bought. */
export async function getCosts(user: UserDoc, month: string): Promise<CostsView> {
  const enquiredAt = monthRange(month);
  const count = (status: string) => ({ $sum: { $cond: [{ $eq: ['$status', status] }, 1, 0] } });
  const [found, paid] = await Promise.all([
    (await leads())
      .aggregate<{ _id: string; total: number; bought: number; junk: number }>([
        { $match: { userId: user._id, demo: false, enquiredAt } },
        { $group: { _id: '$source', total: { $sum: 1 }, bought: count('won'), junk: count('junk') } },
      ])
      .toArray(),
    (await costs()).find({ userId: user._id, month }).toArray(),
  ]);
  const sources = new Map(found.map(({ _id, ...counts }) => [_id, { source: _id, ...counts, spent: 0 }]));
  for (const { source, amount } of paid) {
    sources.set(source, { ...(sources.get(source) ?? { source, total: 0, bought: 0, junk: 0 }), spent: amount });
  }
  return { month, sources: [...sources.values()].sort((a, b) => b.spent - a.spent || b.total - a.total) };
}

/** Zero removes the entry. */
export async function setCost(user: UserDoc, month: string, givenSource: string, amount: number): Promise<CostsView> {
  monthRange(month);
  const source = givenSource && normalizeSource(givenSource);
  if (!Number.isFinite(amount) || amount < 0 || amount > 1e9) throw new UserError('Enter the amount in rupees.');
  // Their own lists may use sources we have no name for, but nothing else is stored.
  if (!source || (!SOURCES.includes(source) && !(await (await leads()).findOne({ userId: user._id, source })))) {
    throw new UserError('Choose where the leads came from.');
  }
  await ensureIndexes();
  const key = { userId: user._id, month, source };
  if (Math.round(amount) === 0) await (await costs()).deleteOne(key);
  else await (await costs()).updateOne(key, { $set: { amount: Math.round(amount) } }, { upsert: true });
  return getCosts(user, month);
}
