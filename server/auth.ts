import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { MongoServerError, ObjectId } from 'mongodb';
import { INVITED_TRIAL_DAYS, TRIAL_DAYS } from '../src/lib/trial.js';
import { attempts, ensureIndexes, leads, pushDevices, removedLeads, resetTokens, sessions, users, type UserDoc } from './db.js';
import { UserError } from './input.js';

const DAY_MS = 86400000;
export const SESSION_DAYS = 30;
const RESET_MINUTES = 60;

const deriveKey = promisify<string, Buffer, number, { N: number; r: number; p: number; maxmem: number }, Buffer>(scrypt);
// OWASP's scrypt settings for a 32 MB memory budget.
const SCRYPT = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt, 32, SCRYPT);
  return `${salt.toString('base64')}:${key.toString('base64')}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split(':').map((part) => Buffer.from(part, 'base64'));
  return timingSafeEqual(await deriveKey(password, salt, 32, SCRYPT), key);
}

// Checked when an email is unknown, so timing does not reveal who has an account.
const DECOY_HASH = `${Buffer.alloc(16).toString('base64')}:${Buffer.alloc(32).toString('base64')}`;

/** Tokens are stored hashed: a leaked database does not hand out live sessions. */
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function createSession(userId: ObjectId): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await (await sessions()).insertOne({
    _id: hashToken(token),
    userId,
    expiresAt: new Date(Date.now() + SESSION_DAYS * DAY_MS),
  });
  return token;
}

export async function userForSession(token: string | undefined): Promise<UserDoc | null> {
  if (!token) return null;
  const session = await (await sessions()).findOne({
    _id: hashToken(token),
    expiresAt: { $gt: new Date() },
  });
  return session ? (await users()).findOne({ _id: session.userId }) : null;
}

export async function endSession(token: string | undefined): Promise<void> {
  if (token) await (await sessions()).deleteOne({ _id: hashToken(token) });
}

/** Counts tries per key and refuses once there are too many in the window. */
export async function limitAttempts(key: string, max: number, minutes: number): Promise<void> {
  const window = Math.floor(Date.now() / (minutes * 60000));
  const entry = await (await attempts()).findOneAndUpdate(
    { _id: `${key}:${window}` },
    { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((window + 1) * minutes * 60000) } },
    { upsert: true, returnDocument: 'after' }
  );
  if (entry && entry.count > max) {
    throw new UserError(`Too many tries. Wait ${minutes} minutes and try again.`, 429);
  }
}

export async function signUp(email: string, password: string, businessName: string, invitedBy?: ObjectId): Promise<ObjectId> {
  await ensureIndexes();
  const now = new Date();
  const user: UserDoc = {
    _id: new ObjectId(),
    email,
    passwordHash: await hashPassword(password),
    businessName,
    isAdmin: false,
    createdAt: now,
    plan: 'free',
    planStatus: 'active',
    planSource: null,
    trialEndsAt: new Date(now.getTime() + (invitedBy ? INVITED_TRIAL_DAYS : TRIAL_DAYS) * DAY_MS),
    periodEndsAt: null,
    appliedPayments: [],
    usage: { month: '', count: 0 },
    dailyGoal: 20,
    language: 'en',
    customMessage: null,
    sheet: null,
    rankedAt: null,
    ...(invitedBy && { invitedBy }),
  };
  try {
    await (await users()).insertOne(user);
  } catch (err) {
    if (err instanceof MongoServerError && err.code === 11000) {
      throw new UserError('That email already has an account. Sign in instead.', 409);
    }
    throw err;
  }
  return user._id;
}

export async function signIn(email: string, password: string): Promise<ObjectId> {
  const user = await (await users()).findOne({ email });
  const valid = await verifyPassword(password, user?.passwordHash ?? DECOY_HASH);
  if (!user || !valid) throw new UserError('That email and password do not match.', 401);
  return user._id;
}

export async function changePassword(user: UserDoc, current: string, next: string): Promise<void> {
  if (!(await verifyPassword(current, user.passwordHash))) {
    throw new UserError('Your current password is not right.');
  }
  await setPassword(user._id, next);
}

/** Signs out every device and cancels emailed links, since others may have had either. */
async function setPassword(userId: ObjectId, password: string): Promise<void> {
  await (await users()).updateOne({ _id: userId }, { $set: { passwordHash: await hashPassword(password) } });
  await (await sessions()).deleteMany({ userId });
  await (await resetTokens()).deleteMany({ userId });
}

export async function requestReset(email: string): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  const appUrl = process.env.APP_URL?.replace(/\/+$/, '');
  if (!apiKey || !from || !appUrl) {
    throw new UserError('Password emails are not set up yet. Please contact support to reset it.', 500);
  }
  const user = await (await users()).findOne({ email });
  if (!user) return;

  const token = randomBytes(32).toString('base64url');
  await (await resetTokens()).insertOne({
    _id: hashToken(token),
    userId: user._id,
    expiresAt: new Date(Date.now() + RESET_MINUTES * 60000),
  });
  const link = `${appUrl}/reset?token=${token}`;
  const response = await fetch('https://api.resend.com/emails', {
    signal: AbortSignal.timeout(15_000),
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to: email,
      subject: 'Reset your LeadScore password',
      text: `Open this link to set a new password. It works for ${RESET_MINUTES} minutes.\n\n${link}\n\nIf you did not ask for this, ignore this email.`,
    }),
  }).catch((err: unknown) => new Response(String(err), { status: 502 }));
  if (!response.ok) {
    console.error('Reset email failed', response.status, await response.text());
    throw new UserError('The email could not be sent. Please try again.', 502);
  }
}

export async function resetPassword(token: string, password: string): Promise<ObjectId> {
  const entry = await (await resetTokens()).findOneAndDelete({
    _id: hashToken(token),
    expiresAt: { $gt: new Date() },
  });
  if (!entry) throw new UserError('That link has expired. Ask for a new one.', 410);
  await setPassword(entry.userId, password);
  return entry.userId;
}

export async function deleteAccount(user: UserDoc, password: string): Promise<void> {
  if (!(await verifyPassword(password, user.passwordHash))) {
    throw new UserError('That password is not right.');
  }
  await (await leads()).deleteMany({ userId: user._id });
  await (await removedLeads()).deleteMany({ userId: user._id });
  await (await pushDevices()).deleteMany({ userId: user._id });
  await (await sessions()).deleteMany({ userId: user._id });
  await (await resetTokens()).deleteMany({ userId: user._id });
  await (await users()).deleteOne({ _id: user._id });
}
