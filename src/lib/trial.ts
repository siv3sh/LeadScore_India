import type { Subscription } from '@/types';

/**
 * Must match the interval in 20260917093000_enforce_free_trial_window.sql. The
 * database is what actually enforces the window; this constant only labels it.
 */
export const TRIAL_DAYS = 14;

export interface TrialState {
  /** Free plan, inside a window the database will enforce. */
  active: boolean;
  expired: boolean;
  /** Whole days remaining, rounded up so the final hours read as "1 day left". */
  daysLeft: number;
  endsAt: Date | null;
}

const NOT_ON_TRIAL: TrialState = { active: false, expired: false, daysLeft: 0, endsAt: null };
const DAY_MS = 86400000;

/**
 * Paid plans and rows without a window are not on trial, so upgrading silences
 * every trial message without needing the stamp cleared.
 */
export function getTrialState(subscription: Subscription | null): TrialState {
  if (!subscription || subscription.plan !== 'free' || !subscription.trial_ends_at) {
    return NOT_ON_TRIAL;
  }

  const endsAt = new Date(subscription.trial_ends_at);
  if (isNaN(endsAt.getTime())) return NOT_ON_TRIAL;

  // Both sides are absolute instants, so no timezone conversion is involved.
  const remaining = endsAt.getTime() - Date.now();
  if (remaining <= 0) return { active: false, expired: true, daysLeft: 0, endsAt };

  return { active: true, expired: false, daysLeft: Math.ceil(remaining / DAY_MS), endsAt };
}

/** Must match the grace interval in 20261222160000_production_hardening.sql. */
export const RENEWAL_GRACE_DAYS = 3;
/** How early the dashboard starts asking for a renewal. */
const RENEWAL_NOTICE_DAYS = 7;

export interface PaidPlanState {
  endsAt: Date | null;
  /** Past its end date. New leads are refused once the grace days are over too. */
  ended: boolean;
  /** Close enough to the end, or past it, to show a reminder. */
  renewSoon: boolean;
}

export function getPaidPlanState(subscription: Subscription | null): PaidPlanState {
  const endsAt = subscription?.current_period_end ? new Date(subscription.current_period_end) : null;
  if (!subscription || subscription.plan === 'free' || !endsAt || isNaN(endsAt.getTime())) {
    return { endsAt: null, ended: false, renewSoon: false };
  }
  const remaining = endsAt.getTime() - Date.now();
  return { endsAt, ended: remaining <= 0, renewSoon: remaining <= RENEWAL_NOTICE_DAYS * DAY_MS };
}

export function formatTrialEnd(endsAt: Date): string {
  return endsAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
