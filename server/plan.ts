import { formatTrialEnd, RENEWAL_GRACE_DAYS } from '../src/lib/trial.js';
import { getPlan } from '../src/types/index.js';
import { users, type UserDoc } from './db.js';
import { UserError } from './input.js';

const DAY_MS = 86400000;

export function currentMonth(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/** An inactive subscription grants nothing beyond the free plan. */
function effectivePlan(user: UserDoc) {
  return getPlan(user.planStatus === 'active' ? user.plan : 'free');
}

export function usedThisMonth(user: UserDoc): number {
  return user.usage.month === currentMonth() ? user.usage.count : 0;
}

/** Why no new people can be added right now, or null. */
export function planBlock(user: UserDoc): string | null {
  const plan = effectivePlan(user);
  if (plan.id === 'free') {
    return user.trialEndsAt && user.trialEndsAt.getTime() < Date.now()
      ? `Your free trial ended on ${formatTrialEnd(user.trialEndsAt)}. Choose a plan to add more people.`
      : null;
  }
  const lastDay = user.periodEndsAt && user.periodEndsAt.getTime() + RENEWAL_GRACE_DAYS * DAY_MS;
  return lastDay && lastDay < Date.now()
    ? `Your plan ended on ${formatTrialEnd(user.periodEndsAt!)}. Renew it to add more people.`
    : null;
}

/** Gives places back, or takes one again after a correction. Only this month's count can change. */
export async function returnPlaces(userId: UserDoc['_id'], places: number): Promise<void> {
  if (places === 0) return;
  await (await users()).updateOne(
    { _id: userId, 'usage.month': currentMonth(), 'usage.count': { $gte: places } },
    { $inc: { 'usage.count': -places } }
  );
}

/**
 * Takes up to `wanted` places from this month's allowance and returns how many
 * were granted. The count is matched in the update, so two imports running at
 * once cannot both use the same places.
 */
export async function reservePlaces(user: UserDoc, wanted: number): Promise<number> {
  const block = planBlock(user);
  if (block) throw new UserError(block, 402);

  const month = currentMonth();
  const limit = effectivePlan(user).lead_limit;
  const collection = await users();
  await collection.updateOne(
    { _id: user._id, 'usage.month': { $ne: month } },
    { $set: { usage: { month, count: 0 } } }
  );
  for (;;) {
    const fresh = await collection.findOne({ _id: user._id }, { projection: { usage: 1 } });
    if (!fresh) throw new UserError('Sign in again.', 401);
    const granted = Math.min(wanted, Math.max(0, limit - fresh.usage.count));
    if (granted === 0) return 0;
    const { modifiedCount } = await collection.updateOne(
      { _id: user._id, 'usage.month': month, 'usage.count': fresh.usage.count },
      { $inc: { 'usage.count': granted } }
    );
    if (modifiedCount === 1) return granted;
  }
}
