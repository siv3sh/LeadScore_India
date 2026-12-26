import { ObjectId } from 'mongodb';
import { expiryFromDays, planProblem, type AdminPayments, type AdminShop, type PlanChange } from '../src/lib/adminApi.js';
import { formatTrialEnd } from '../src/lib/trial.js';
import { getPlan, type AdminAction, type PlanType } from '../src/types/index.js';
import { eraseAccount, limitAttempts, requestReset } from './auth.js';
import { adminActions, payments, sessions, users, type AdminActionDoc, type AdminActionKind, type UserDoc } from './db.js';
import { UserError } from './input.js';
import { disconnectPages } from './meta.js';
import { usedThisMonth } from './plan.js';

/** Every customer. Never who is on their lists: that stays between them and their customers. */
export async function listAccounts(): Promise<AdminShop[]> {
  const [all, totals] = await Promise.all([
    (await users()).find({ isAdmin: false }).sort({ createdAt: -1 }).toArray(),
    (await payments()).aggregate<{ _id: ObjectId; paise: number }>([{ $group: { _id: '$userId', paise: { $sum: '$amountPaise' } } }]).toArray(),
  ]);
  const paid = new Map(totals.map(({ _id, paise }) => [_id.toHexString(), paise / 100]));
  return all.map((user) => ({
    userId: user._id.toHexString(),
    email: user.email,
    emailConfirmed: user.emailConfirmed === true,
    businessName: user.businessName,
    joinedAt: user.createdAt.toISOString(),
    lastOpenedOn: user.seenOn ?? null,
    plan: user.plan,
    planGiven: user.planSource === 'manual',
    active: user.planStatus === 'active',
    endsAt: (user.plan === 'free' ? user.trialEndsAt : user.periodEndsAt)?.toISOString() ?? null,
    paused: user.pausedAt !== undefined,
    paidTotal: paid.get(user._id.toHexString()) ?? 0,
    usedThisMonth: usedThisMonth(user),
    limit: getPlan(user.plan).lead_limit,
  }));
}

async function customer(id: ObjectId): Promise<UserDoc> {
  const user = await (await users()).findOne({ _id: id, isAdmin: false });
  if (!user) throw new UserError('That customer was not found.', 404);
  return user;
}

/** Written before the change itself: nothing may happen without its record. */
async function record(admin: UserDoc, userId: ObjectId, kind: AdminActionKind, change: Pick<AdminActionDoc, 'oldValue' | 'newValue'>, note = '') {
  await (await adminActions()).insertOne({
    _id: new ObjectId(), adminId: admin._id, userId, kind, ...change, note, createdAt: new Date(),
  });
}

export async function changePlan(admin: UserDoc, id: ObjectId, input: PlanChange): Promise<void> {
  const problem = planProblem(input);
  if (problem) throw new UserError(problem);
  const target = await customer(id);
  const endsAt = new Date(expiryFromDays(input.durationDays));
  const plan = {
    plan: input.plan,
    planStatus: 'active' as const,
    planSource: 'manual' as const,
    ...(input.plan === 'free' ? { trialEndsAt: endsAt, periodEndsAt: null } : { periodEndsAt: endsAt }),
  };
  await record(admin, id, 'plan', {
    oldValue: { plan: target.plan, status: target.planStatus, source: target.planSource }, newValue: plan,
  }, input.note);
  await (await users()).updateOne({ _id: id }, { $set: plan });
}

/** A paused account keeps everything, but nobody can sign in to it. */
export async function setPaused(admin: UserDoc, id: ObjectId, paused: boolean, note: string): Promise<void> {
  const target = await customer(id);
  if ((target.pausedAt !== undefined) === paused) return;
  await record(admin, id, paused ? 'pause' : 'resume', { oldValue: {}, newValue: {} }, note);
  await (await users()).updateOne({ _id: id }, paused ? { $set: { pausedAt: new Date() } } : { $unset: { pausedAt: '' } });
  if (paused) await (await sessions()).deleteMany({ userId: id });
}

export async function sendPasswordLink(admin: UserDoc, id: ObjectId): Promise<void> {
  const target = await customer(id);
  await limitAttempts(`forgot:${target.email}`, 5, 60);
  await requestReset(target.email);
  await record(admin, id, 'password', { oldValue: {}, newValue: {} });
}

export async function removeAccount(admin: UserDoc, id: ObjectId, typedEmail: string): Promise<void> {
  const target = await customer(id);
  if (typedEmail.toLowerCase() !== target.email) throw new UserError('Type their email address exactly to delete the account.');
  await record(admin, id, 'delete', { oldValue: {}, newValue: {} });
  await disconnectPages(id);
  await eraseAccount(target);
}

async function named(ids: ObjectId[]): Promise<(id: ObjectId) => UserDoc | undefined> {
  const people = await (await users()).find({ _id: { $in: ids } }).toArray();
  const byId = new Map(people.map((user) => [user._id.toHexString(), user]));
  return (id) => byId.get(id.toHexString());
}

const GONE = 'A deleted account';

export async function listPayments(now = new Date()): Promise<AdminPayments> {
  const collection = await payments();
  const [recent, [month]] = await Promise.all([
    collection.find().sort({ createdAt: -1 }).limit(100).toArray(),
    collection.aggregate<{ paise: number }>([
      { $match: { createdAt: { $gte: new Date(now.getFullYear(), now.getMonth(), 1) } } },
      { $group: { _id: null, paise: { $sum: '$amountPaise' } } },
    ]).toArray(),
  ]);
  const who = await named(recent.map((payment) => payment.userId));
  return {
    thisMonth: (month?.paise ?? 0) / 100,
    payments: recent.map((payment) => ({
      id: payment._id,
      shop: who(payment.userId)?.businessName ?? GONE,
      email: who(payment.userId)?.email ?? '',
      plan: getPlan(payment.plan as PlanType).name,
      amount: payment.amountPaise / 100,
      paidAt: payment.createdAt.toISOString(),
    })),
  };
}

function describe({ kind = 'plan', newValue }: AdminActionDoc): string {
  if (kind === 'pause') return 'Paused the account';
  if (kind === 'resume') return 'Let them sign in again';
  if (kind === 'password') return 'Sent a password link';
  if (kind === 'delete') return 'Deleted the account';
  const endsAt = newValue.periodEndsAt ?? newValue.trialEndsAt;
  return `Gave ${getPlan(newValue.plan as PlanType).name}${endsAt instanceof Date ? ` until ${formatTrialEnd(endsAt)}` : ''}`;
}

export async function listActions(): Promise<AdminAction[]> {
  const actions = await (await adminActions()).find().sort({ createdAt: -1 }).limit(100).toArray();
  const who = await named(actions.flatMap((action) => [action.adminId, action.userId]));
  return actions.map((action) => ({
    id: action._id.toHexString(),
    adminEmail: who(action.adminId)?.email ?? 'Unknown admin',
    businessName: who(action.userId)?.businessName || (who(action.userId)?.email ?? GONE),
    what: describe(action),
    note: action.note,
    createdAt: action.createdAt.toISOString(),
  }));
}
