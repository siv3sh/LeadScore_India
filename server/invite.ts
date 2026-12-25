import { randomBytes } from 'node:crypto';
import { ensureIndexes, users, type UserDoc } from './db.js';

export async function findInviter(code: string): Promise<UserDoc | null> {
  return /^[\w-]{8}$/.test(code) ? (await users()).findOne({ inviteCode: code }) : null;
}

/** This business's invite code, made the first time it is asked for, and how many joined with it. */
export async function getInvite(user: UserDoc): Promise<{ code: string; joined: number }> {
  await ensureIndexes();
  const collection = await users();
  // Matching a missing code keeps the first one when two devices ask at once.
  await collection.updateOne(
    { _id: user._id, inviteCode: { $exists: false } },
    { $set: { inviteCode: randomBytes(6).toString('base64url') } }
  );
  const [fresh, joined] = await Promise.all([
    collection.findOne({ _id: user._id }, { projection: { inviteCode: 1 } }),
    collection.countDocuments({ invitedBy: user._id }),
  ]);
  return { code: fresh?.inviteCode ?? '', joined };
}
