import { describe, expect, it } from 'vitest';
import { databaseName } from './db.js';

describe('databaseName', () => {
  it('separates production from everything else when MONGODB_DB is missing', () => {
    expect(databaseName({ VERCEL_ENV: 'production' })).toBe('leadscore');
    expect(databaseName({ VERCEL_ENV: 'preview' })).toBe('leadscore_dev');
    expect(databaseName({})).toBe('leadscore_dev');
  });

  it('refuses a deployment pointed at the other database', () => {
    expect(() => databaseName({ VERCEL_ENV: 'preview', MONGODB_DB: 'leadscore' })).toThrow();
    expect(() => databaseName({ VERCEL_ENV: 'production', MONGODB_DB: 'leadscore_dev' })).toThrow();
  });

  it('lets a laptop choose, for make-admin and tests', () => {
    expect(databaseName({ MONGODB_DB: 'leadscore' })).toBe('leadscore');
    expect(databaseName({ MONGODB_DB: 'leadscore_test' })).toBe('leadscore_test');
  });
});
