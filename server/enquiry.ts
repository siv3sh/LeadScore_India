import { randomBytes } from 'node:crypto';
import { SOURCES } from '../src/lib/csvParser.js';
import type { Language } from '../src/types/index.js';
import { limitAttempts } from './auth.js';
import { users, type UserDoc } from './db.js';
import { UserError } from './input.js';
import { addEnquiry } from './leads.js';
import { announceEnquiry } from './mail.js';

/** Turning the form off and on again gives a new link, which stops an abused one. */
export async function setForm(user: UserDoc, on: boolean): Promise<string | null> {
  const formCode = on ? user.formCode ?? randomBytes(6).toString('base64url') : null;
  await (await users()).updateOne({ _id: user._id }, { $set: { formCode } });
  return formCode;
}

async function owner(code: string): Promise<UserDoc> {
  const user = /^[\w-]{8}$/.test(code) ? await (await users()).findOne({ formCode: code, pausedAt: { $exists: false } }) : null;
  if (!user) throw new UserError('This enquiry form is no longer in use. Please contact the business directly.', 404);
  return user;
}

export async function describeForm(code: string): Promise<{ businessName: string; language: Language }> {
  const { businessName, language } = await owner(code);
  return { businessName, language };
}

export async function submitForm(
  code: string,
  ip: string,
  input: { name: string; phone: string; note: string; source: string }
): Promise<void> {
  const user = await owner(code);
  // Generous per address, since everyone in a shop shares its Wi-Fi.
  await limitAttempts(`form-ip:${code}:${ip}`, 30, 60);
  await limitAttempts(`form-ip-day:${code}:${ip}`, 60, 1440);
  await limitAttempts(`form:${code}`, 300, 1440);
  if (!input.name) throw new UserError('Enter your name.');
  const source = SOURCES.includes(input.source) ? input.source : 'website';
  let worthTelling: boolean;
  try {
    worthTelling = await addEnquiry(user, { ...input, source });
  } catch (err) {
    // Plan details are between us and the business, not for its customers.
    if (!(err instanceof UserError) || err.status !== 402) throw err;
    throw new UserError(`${user.businessName} cannot take enquiries here right now. Please contact them directly.`, 409);
  }
  if (worthTelling) await announceEnquiry(user).catch((err) => console.error('Enquiry not announced', err));
}
