import { signUp } from './auth.js';
import { databaseName, leads, sessions, users, type UserDoc } from './db.js';
import { addDemoLeads } from './leads.js';

const inDays = (days: number) => new Date(Date.now() + days * 86400000);
const paid = (plan: UserDoc['plan'], days = 30): Partial<UserDoc> => ({
  plan, planSource: 'manual', trialEndsAt: null, periodEndsAt: inDays(days),
});

// example.com is reserved for testing: no mail to it ever reaches a person.
const ACCOUNTS: { email: string; businessName: string; set?: Partial<UserDoc>; empty?: boolean }[] = [
  { email: 'admin@example.com', businessName: 'Test Admin', set: { isAdmin: true } },
  { email: 'new@example.com', businessName: 'Test New Shop', empty: true },
  { email: 'trial@example.com', businessName: 'Test Trial Shop' },
  { email: 'trial-ended@example.com', businessName: 'Test Ended Trial', set: { trialEndsAt: inDays(-2) } },
  { email: 'starter@example.com', businessName: 'Test Starter Shop', set: paid('starter') },
  { email: 'growth@example.com', businessName: 'Test Growth Shop', set: paid('growth') },
  { email: 'pro@example.com', businessName: 'Test Pro Shop', set: paid('pro') },
  { email: 'plan-ended@example.com', businessName: 'Test Ended Plan', set: paid('starter', -10) },
];

/** One test account per role, put back to its starting state each time. */
export async function seedTestAccounts(password: string): Promise<string[]> {
  if (!['leadscore_dev', 'leadscore_test'].includes(databaseName())) {
    throw new Error('Test accounts only belong in the develop database.');
  }
  for (const { email, businessName, set, empty } of ACCOUNTS) {
    const old = await (await users()).findOne({ email });
    if (old) {
      await (await leads()).deleteMany({ userId: old._id });
      await (await sessions()).deleteMany({ userId: old._id });
      await (await users()).deleteOne({ _id: old._id });
    }
    const _id = await signUp(email, password, businessName);
    if (set) await (await users()).updateOne({ _id }, { $set: set });
    if (!empty) await addDemoLeads((await (await users()).findOne({ _id }))!);
  }
  return ACCOUNTS.map(({ email }) => email);
}
