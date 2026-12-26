import type { Account } from '../types/index.js';

export const TRIAL_DAYS = 30;
/** For a business that joins through another customer's invite link. */
export const INVITED_TRIAL_DAYS = 45;

export interface TrialState {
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
export function getTrialState(account: Pick<Account, 'plan' | 'trialEndsAt' | 'periodEndsAt'> | null): TrialState {
  if (!account || account.plan !== 'free' || !account.trialEndsAt) {
    return NOT_ON_TRIAL;
  }

  const endsAt = new Date(account.trialEndsAt);
  if (isNaN(endsAt.getTime())) return NOT_ON_TRIAL;

  // Both sides are absolute instants, so no timezone conversion is involved.
  const remaining = endsAt.getTime() - Date.now();
  if (remaining <= 0) return { active: false, expired: true, daysLeft: 0, endsAt };

  return { active: true, expired: false, daysLeft: Math.ceil(remaining / DAY_MS), endsAt };
}

/** Days after a paid plan ends during which people can still be added. */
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

export function getPaidPlanState(account: Pick<Account, 'plan' | 'trialEndsAt' | 'periodEndsAt'> | null): PaidPlanState {
  const endsAt = account?.periodEndsAt ? new Date(account.periodEndsAt) : null;
  if (!account || account.plan === 'free' || !endsAt || isNaN(endsAt.getTime())) {
    return { endsAt: null, ended: false, renewSoon: false };
  }
  const remaining = endsAt.getTime() - Date.now();
  return { endsAt, ended: remaining <= 0, renewSoon: remaining <= RENEWAL_NOTICE_DAYS * DAY_MS };
}

export function formatTrialEnd(endsAt: Date): string {
  return endsAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
