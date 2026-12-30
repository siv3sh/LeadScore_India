import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { MongoServerError, ObjectId } from 'mongodb';
import { COMPANY } from '../src/lib/company.js';
import { INVITED_TRIAL_DAYS, TRIAL_DAYS } from '../src/lib/trial.js';
import { attempts, costs, ensureIndexes, leads, pushDevices, removedLeads, resetTokens, sessions, users, type UserDoc } from './db.js';
import type { GooglePerson } from './google.js';
import { newPassword, UserError } from './input.js';
import { mailSite, sendMail } from './mail.js';
import { emailContent } from './messages.js';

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
  if (await (await users()).findOne({ _id: userId, pausedAt: { $exists: true } }, { projection: { _id: 1 } })) {
    throw new UserError(`This account is paused. Email ${COMPANY.supportEmail} for help.`, 403);
  }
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
  return session ? (await users()).findOne({ _id: session.userId, pausedAt: { $exists: false } }) : null;
}

/** Keeps people who use LeadScore signed in. True when the session was extended. */
export async function extendSession(token: string): Promise<boolean> {
  const { modifiedCount } = await (await sessions()).updateOne(
    { _id: hashToken(token), expiresAt: { $gt: new Date(), $lt: new Date(Date.now() + (SESSION_DAYS / 2) * DAY_MS) } },
    { $set: { expiresAt: new Date(Date.now() + SESSION_DAYS * DAY_MS) } }
  );
  return modifiedCount === 1;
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

/** With Google there is no password. */
export async function signUp(email: string, login: string | GooglePerson, businessName: string, invitedBy?: ObjectId): Promise<ObjectId> {
  await ensureIndexes();
  const now = new Date();
  const user: UserDoc = {
    _id: new ObjectId(),
    email,
    passwordHash: typeof login === 'string' ? await hashPassword(login) : null,
    ...(typeof login !== 'string' && { googleId: login.id, emailConfirmed: true }),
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

/** Signs in with Google, making an account the first time. */
export async function signInWithGoogle(person: GooglePerson, invitedBy?: ObjectId): Promise<ObjectId> {
  const collection = await users();
  const known = await collection.findOne({ googleId: person.id });
  if (known) return known._id;
  const sameEmail = await collection.findOne({ email: person.email });
  if (!sameEmail) return signUp(person.email, person, '', invitedBy);
  // We never checked that whoever chose this account's password owns the address,
  // and Google just did. So that password and its open sessions stop working.
  await collection.updateOne({ _id: sameEmail._id }, { $set: { googleId: person.id, passwordHash: null, emailConfirmed: true } });
  await (await sessions()).deleteMany({ userId: sameEmail._id });
  await (await resetTokens()).deleteMany({ userId: sameEmail._id });
  return sameEmail._id;
}

export async function changePassword(user: UserDoc, current: string, next: string): Promise<void> {
  if (!user.passwordHash || !(await verifyPassword(current, user.passwordHash))) {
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
  const site = mailSite();
  if (!site) throw new UserError('Password emails are not set up yet. Please contact support to reset it.', 500);
  const user = await (await users()).findOne({ email });
  if (!user) return;

  const token = randomBytes(32).toString('base64url');
  await (await resetTokens()).insertOne({
    _id: hashToken(token),
    userId: user._id,
    expiresAt: new Date(Date.now() + RESET_MINUTES * 60000),
  });
  const sent = await sendMail({
    to: email,
    subject: 'Reset your LeadScore password',
    ...emailContent({
      title: 'Set a new password', lines: [`This link works once, for ${RESET_MINUTES} minutes.`],
      button: { label: 'Set a new password', url: `${site}/reset?token=${token}` },
      footer: 'If you did not ask for this, ignore this email. Your password stays the same.',
    }),
  });
  if (!sent) throw new UserError('The email could not be sent. Please try again.', 502);
}

export async function resetPassword(token: string, password: string): Promise<ObjectId> {
  const link = { _id: hashToken(token), expiresAt: { $gt: new Date() } };
  const owner = await (await resetTokens()).findOne(link);
  // Checked before the link is used up, so they can choose another password.
  if (owner) newPassword(password, (await (await users()).findOne({ _id: owner.userId }))?.email);
  const entry = await (await resetTokens()).findOneAndDelete(link);
  if (!entry) throw new UserError('That link has expired. Ask for a new one.', 410);
  await setPassword(entry.userId, password);
  // Only the owner of the address could have opened the link.
  await (await users()).updateOne({ _id: entry.userId }, { $set: { emailConfirmed: true } });
  return entry.userId;
}

export async function deleteAccount(user: UserDoc, given: string): Promise<void> {
  if (user.passwordHash === null) {
    if (given.trim().toLowerCase() !== user.email) throw new UserError('Type your email address to confirm.');
  } else if (!(await verifyPassword(given, user.passwordHash))) {
    throw new UserError('That password is not right.');
  }
  await eraseAccount(user);
}

/** Removes the account and everyone on its list. Payment records stay, for the accounts. */
export async function eraseAccount(user: UserDoc): Promise<void> {
  await (await leads()).deleteMany({ userId: user._id });
  await (await removedLeads()).deleteMany({ userId: user._id });
  await (await costs()).deleteMany({ userId: user._id });
  await (await pushDevices()).deleteMany({ userId: user._id });
  await (await sessions()).deleteMany({ userId: user._id });
  await (await resetTokens()).deleteMany({ userId: user._id });
  await (await users()).deleteOne({ _id: user._id });
}
