import { ObjectId } from 'mongodb';
import { expiryFromDays, validatePlanOverride, type AdminUserRow, type PlanOverrideInput } from '../src/lib/adminApi.js';
import { getPlan, type AdminAction } from '../src/types/index.js';
import { adminActions, users, type UserDoc } from './db.js';
import { UserError } from './input.js';
import { usedThisMonth } from './plan.js';

export async function listAccounts(): Promise<AdminUserRow[]> {
  const all = await (await users()).find().sort({ createdAt: -1 }).toArray();
  return all.map((user) => ({
    userId: user._id.toHexString(),
    email: user.email,
    isAdmin: user.isAdmin,
    businessName: user.businessName,
    signedUpAt: user.createdAt.toISOString(),
    plan: user.plan,
    status: user.planStatus,
    trialEndsAt: user.trialEndsAt?.toISOString() ?? null,
    periodEndsAt: user.periodEndsAt?.toISOString() ?? null,
    planSource: user.planSource,
    leadsThisMonth: usedThisMonth(user),
    leadLimit: getPlan(user.plan).lead_limit,
  }));
}

export async function overridePlan(admin: UserDoc, userId: ObjectId, input: PlanOverrideInput): Promise<void> {
  const problem = validatePlanOverride(input);
  if (problem) throw new UserError(problem);
  const collection = await users();
  const target = await collection.findOne({ _id: userId, isAdmin: false });
  if (!target) throw new UserError('That customer was not found.', 404);

  const endsAt = new Date(expiryFromDays(input.durationDays));
  const plan = {
    plan: input.plan,
    planStatus: input.status,
    planSource: 'manual' as const,
    ...(input.plan === 'free' ? { trialEndsAt: endsAt, periodEndsAt: null } : { periodEndsAt: endsAt }),
  };
  // Logged first: a change must never happen without its record.
  await (await adminActions()).insertOne({
    _id: new ObjectId(),
    adminId: admin._id,
    userId,
    oldValue: { plan: target.plan, status: target.planStatus, source: target.planSource },
    newValue: plan,
    note: input.note.trim().slice(0, 500),
    createdAt: new Date(),
  });
  await collection.updateOne({ _id: userId }, { $set: plan });
}

export async function listActions(): Promise<AdminAction[]> {
  const actions = await (await adminActions()).find().sort({ createdAt: -1 }).limit(20).toArray();
  const people = await (await users())
    .find({ _id: { $in: actions.flatMap((a) => [a.adminId, a.userId]) } })
    .toArray();
  const byId = new Map(people.map((user) => [user._id.toHexString(), user]));
  return actions.map((action) => ({
    id: action._id.toHexString(),
    adminEmail: byId.get(action.adminId.toHexString())?.email ?? 'Unknown admin',
    businessName: byId.get(action.userId.toHexString())?.businessName ?? 'a deleted account',
    oldPlan: String(action.oldValue.plan ?? ''),
    newPlan: String(action.newValue.plan ?? ''),
    note: action.note,
    createdAt: action.createdAt.toISOString(),
  }));
}
