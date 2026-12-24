import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlanType } from '@/types';
import { formatTrialEnd, getPaidPlanState, getTrialState } from './trial';

const NOW = '2026-09-17T12:00:00.000Z';

function subscription(plan: PlanType, trialEndsAt: string | null) {
  return { plan, trialEndsAt, periodEndsAt: null as string | null };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(NOW));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('getTrialState', () => {
  it('reports no trial when there is no subscription yet', () => {
    expect(getTrialState(null)).toEqual({
      active: false,
      expired: false,
      daysLeft: 0,
      endsAt: null,
    });
  });

  // Upgrading has to silence every trial message without the stamp being cleared.
  it('reports no trial on a paid plan even if a stamp is left behind', () => {
    const state = getTrialState(subscription('starter', '2026-10-01T12:00:00.000Z'));
    expect(state.active).toBe(false);
    expect(state.expired).toBe(false);
  });

  it('reports no trial on a free plan with no window set', () => {
    expect(getTrialState(subscription('free', null)).active).toBe(false);
  });

  it('reports no trial when the stored date is unparseable', () => {
    const state = getTrialState(subscription('free', 'not-a-date'));
    expect(state).toEqual({ active: false, expired: false, daysLeft: 0, endsAt: null });
  });

  it('is active with the full window remaining on a fresh signup', () => {
    const state = getTrialState(subscription('free', '2026-10-01T12:00:00.000Z'));
    expect(state.active).toBe(true);
    expect(state.expired).toBe(false);
    expect(state.daysLeft).toBe(14);
    expect(state.endsAt?.toISOString()).toBe('2026-10-01T12:00:00.000Z');
  });

  // Rounded up so the last hours read as "1 day left" rather than "0 days left".
  it('rounds a part-day up', () => {
    expect(getTrialState(subscription('free', '2026-09-18T00:00:00.000Z')).daysLeft).toBe(1);
    expect(getTrialState(subscription('free', '2026-09-17T12:00:01.000Z')).daysLeft).toBe(1);
  });

  it('is expired once the window has passed', () => {
    const state = getTrialState(subscription('free', '2026-09-10T12:00:00.000Z'));
    expect(state.active).toBe(false);
    expect(state.expired).toBe(true);
    expect(state.daysLeft).toBe(0);
    expect(state.endsAt).toBeInstanceOf(Date);
  });

  // The database rejects inserts at trialEndsAt < now(), so the boundary
  // instant must not still read as active here.
  it('is expired at exactly the boundary instant', () => {
    const state = getTrialState(subscription('free', NOW));
    expect(state.active).toBe(false);
    expect(state.expired).toBe(true);
  });
});

describe('formatTrialEnd', () => {
  it('formats the end date for an Indian audience', () => {
    expect(formatTrialEnd(new Date('2026-10-01T12:00:00.000Z'))).toBe('1 Oct 2026');
  });
});

describe('getPaidPlanState', () => {
  const paid = (days: number, plan: PlanType = 'growth') =>
    getPaidPlanState({
      plan,
      trialEndsAt: null,
      periodEndsAt: new Date(Date.now() + days * 86400000).toISOString(),
    });

  it('stays quiet until a week before the end, then reminds, then reports the end', () => {
    expect(paid(20)).toMatchObject({ ended: false, renewSoon: false });
    expect(paid(5)).toMatchObject({ ended: false, renewSoon: true });
    expect(paid(-1)).toMatchObject({ ended: true, renewSoon: true });
  });

  it('never applies to the free plan', () => {
    expect(paid(-1, 'free')).toEqual({ endsAt: null, ended: false, renewSoon: false });
  });
});
