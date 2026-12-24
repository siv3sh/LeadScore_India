import { ObjectId } from 'mongodb';
import { passwordProblem } from '../src/lib/password.js';

/** A message that is safe and useful to show the person using the app. */
export class UserError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 401 | 402 | 403 | 404 | 409 | 410 | 413 | 429 | 500 | 502 = 400
  ) {
    super(message);
  }
}

/**
 * Request bodies are untyped. Reading every value through these also keeps
 * objects such as {"$ne": null} out of database queries.
 */
export function text(value: unknown, max: number): string {
  // The database refuses to search for text holding a null character.
  return typeof value === 'string' ? value.replaceAll('\0', '').trim().slice(0, max) : '';
}

export function email(value: unknown): string {
  const address = text(value, 254).toLowerCase();
  if (!/^[^\s@]+@([a-z0-9-]+\.)+[a-z]{2,}$/.test(address)) throw new UserError('Enter a valid email address.');
  return address;
}

/** A password being chosen, held to the same rules the form shows. */
export function newPassword(value: unknown, forEmail?: string): string {
  const chosen = typeof value === 'string' ? value : '';
  const problem = passwordProblem(chosen, forEmail);
  if (problem) throw new UserError(problem);
  return chosen;
}

/** A password being checked. Never trimmed: spaces can be part of it. */
export function givenPassword(value: unknown): string {
  return typeof value === 'string' ? value.slice(0, 200) : '';
}

export function objectId(value: unknown): ObjectId {
  if (typeof value !== 'string' || !/^[0-9a-f]{24}$/i.test(value)) {
    throw new UserError('That item was not found.', 404);
  }
  return new ObjectId(value);
}
