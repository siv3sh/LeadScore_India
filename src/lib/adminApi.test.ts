import { describe, expect, it } from 'vitest';
import { expiryFromDays, findShops, inGroup, planProblem, type AdminShop, type ShopGroup } from './adminApi';

const NOW = Date.parse('2026-09-17T06:00:00.000Z');
const inDays = (days: number) => new Date(NOW + days * 86400000).toISOString();

function shop(overrides: Partial<AdminShop> = {}): AdminShop {
  return {
    userId: 'u1', email: 'a@b.com', emailConfirmed: true, businessName: 'Lotus', joinedAt: inDays(-60),
    lastOpenedOn: inDays(-1).slice(0, 10), plan: 'free', planGiven: false, active: true, endsAt: inDays(20),
    paused: false, paidTotal: 0, usedThisMonth: 0, limit: 100, ...overrides,
  };
}
const groupsOf = (overrides: Partial<AdminShop>) =>
  (['paying', 'ending', 'ended', 'quiet', 'paused'] as ShopGroup[]).filter((group) => inGroup(shop(overrides), group, NOW));

describe('inGroup', () => {
  it('puts a shop under everything that needs attention', () => {
    expect(groupsOf({})).toEqual([]);
    expect(groupsOf({ endsAt: inDays(3) })).toEqual(['ending']);
    expect(groupsOf({ endsAt: inDays(0) })).toEqual(['ended']);
    expect(groupsOf({ plan: 'starter', endsAt: inDays(6), lastOpenedOn: '2026-09-01' })).toEqual(['paying', 'ending', 'quiet']);
  });
  it('counts as paying only a paid plan that is still running', () => {
    expect(groupsOf({ plan: 'growth' })).toEqual(['paying']);
    expect(groupsOf({ plan: 'growth', planGiven: true })).toEqual([]);
    expect(groupsOf({ plan: 'growth', endsAt: inDays(-1) })).toEqual(['ended']);
  });
  it('does not call a new shop quiet, but does once it has been away a week', () => {
    expect(groupsOf({ lastOpenedOn: null, joinedAt: inDays(-2) })).toEqual([]);
    expect(groupsOf({ lastOpenedOn: null, joinedAt: inDays(-9) })).toEqual(['quiet']);
  });
  it('keeps a paused shop out of the other groups', () => {
    expect(groupsOf({ paused: true, endsAt: inDays(-3), lastOpenedOn: '2026-08-01', plan: 'pro' })).toEqual(['paused']);
  });
  it('copes without an end date', () => expect(groupsOf({ endsAt: null })).toEqual([]));
});

describe('findShops', () => {
  const shops = [
    shop({ userId: '1', businessName: 'Lotus Interiors', email: 'Aarav@Brand.com', endsAt: inDays(6) }),
    shop({ userId: '2', businessName: 'Riya Tuitions', email: 'riya@shop.in', endsAt: inDays(2) }),
  ];
  const ids = (group: ShopGroup, search = '') => findShops(shops, group, search, NOW).map(({ userId }) => userId);
  it('searches names and emails, whatever the case', () => {
    expect(ids('all', ' lotus ')).toEqual(['1']);
    expect(ids('all', 'RIYA@')).toEqual(['2']);
    expect(ids('all', 'nobody')).toEqual([]);
  });
  it('lists the soonest to end first, and leaves the original order alone', () => {
    expect(ids('ending')).toEqual(['2', '1']);
    expect(ids('all')).toEqual(['1', '2']);
  });
});

describe('planProblem', () => {
  const days = (durationDays: number) => planProblem({ plan: 'pro', durationDays, note: '' });
  it('accepts whole days from tomorrow to ten years', () => expect([days(1), days(3650)]).toEqual([null, null]));
  it('refuses anything else', () => {
    for (const wrong of [0, -1, 1.5, NaN, 3651]) expect(days(wrong)).toBeTruthy();
  });
});

it('ends a plan whole days from its start, across a year end', () => {
  expect(expiryFromDays(30, Date.parse('2026-12-15T10:00:00.000Z'))).toBe('2027-01-14T10:00:00.000Z');
});
