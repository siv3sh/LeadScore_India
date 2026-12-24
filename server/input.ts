import { ObjectId } from 'mongodb';

/** A message that is safe and useful to show the person using the app. */
export class UserError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 401 | 402 | 403 | 404 | 409 | 413 | 429 | 500 | 502 = 400
  ) {
    super(message);
  }
}

/**
 * Request bodies are untyped. Reading every value through these also keeps
 * objects such as {"$ne": null} out of database queries.
 */
export function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

export function email(value: unknown): string {
  const address = text(value, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw new UserError('Enter a valid email address.');
  return address;
}

export function password(value: unknown): string {
  if (typeof value !== 'string' || value.length < 8) {
    throw new UserError('Use a password with at least 8 characters.');
  }
  if (value.length > 200) throw new UserError('That password is too long.');
  return value;
}

export function objectId(value: unknown): ObjectId {
  if (typeof value !== 'string' || !/^[0-9a-f]{24}$/i.test(value)) {
    throw new UserError('That item was not found.', 404);
  }
  return new ObjectId(value);
}
