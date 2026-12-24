import { api } from './api.js';
import { PLANS, type AdminAction, type PlanSource, type PlanType, type SubStatus } from '../types/index.js';

/** One row of the admin user list. */
export interface AdminUserRow {
  userId: string;
  email: string;
  isAdmin: boolean;
  businessName: string;
  signedUpAt: string;
  plan: string;
  status: string;
  trialEndsAt: string | null;
  periodEndsAt: string | null;
  planSource: PlanSource | null;
  leadsThisMonth: number;
  leadLimit: number;
}

export interface AdminUserFilters {
  /** Matched against email, case-insensitively. Empty means no filtering. */
  search: string;
  /** A plan id, or 'all'. */
  plan: string;
}

/** Customer accounts only — admins operate the panel and are not billed users. */
export function customerAdminRows(rows: AdminUserRow[]): AdminUserRow[] {
  return rows.filter((row) => !row.isAdmin);
}

export function filterAdminUsers(
  rows: AdminUserRow[],
  { search, plan }: AdminUserFilters
): AdminUserRow[] {
  const needle = search.trim().toLowerCase();

  return customerAdminRows(rows).filter((row) => {
    if (plan !== 'all' && row.plan !== plan) return false;
    if (needle && !row.email.toLowerCase().includes(needle)) return false;
    return true;
  });
}

export interface AdminStats {
  totalAccounts: number;
  admins: number;
  /** Accounts on anything other than the free plan. */
  paidAccounts: number;
  /** Plans an admin granted rather than a payment. */
  manualGrants: number;
  /** Free accounts whose window has closed, so ingestion is already blocked. */
  expiredTrials: number;
  leadsThisMonth: number;
  byPlan: { plan: string; label: string; count: number }[];
}

/** `now` is injected so the expired-trial count is testable without the clock. */
export function buildAdminStats(rows: AdminUserRow[], now: number = Date.now()): AdminStats {
  // Stats and plan breakdowns are for customer accounts only.
  const customers = customerAdminRows(rows);

  const counts = new Map<string, number>();
  for (const row of customers) {
    counts.set(row.plan, (counts.get(row.plan) ?? 0) + 1);
  }

  // Known plans first and in pricing order, then anything unrecognised, so a
  // stray plan value is visible rather than silently dropped.
  const knownIds = PLANS.map((plan) => plan.id as string);
  const byPlan = [
    ...PLANS.map((plan) => ({ plan: plan.id as string, label: plan.name, count: counts.get(plan.id) ?? 0 })),
    ...[...counts.keys()]
      .filter((plan) => !knownIds.includes(plan))
      .map((plan) => ({ plan, label: plan, count: counts.get(plan) ?? 0 })),
  ];

  const isExpiredTrial = (row: AdminUserRow): boolean => {
    if (row.plan !== 'free' || !row.trialEndsAt) return false;
    const endsAt = new Date(row.trialEndsAt).getTime();
    return !isNaN(endsAt) && endsAt < now;
  };

  return {
    totalAccounts: customers.length,
    admins: rows.filter((row) => row.isAdmin).length,
    paidAccounts: customers.filter((row) => row.plan !== 'free').length,
    manualGrants: customers.filter((row) => row.planSource === 'manual').length,
    expiredTrials: customers.filter(isExpiredTrial).length,
    leadsThisMonth: customers.reduce((total, row) => total + row.leadsThisMonth, 0),
    byPlan,
  };
}

export interface PlanOverrideInput {
  plan: PlanType;
  status: SubStatus;
  /** How long the admin is granting the plan for, in whole days. */
  durationDays: number;
  note: string;
}

const MIN_NOTE_LENGTH = 3;
const MAX_DURATION_DAYS = 3650;

/** Why the override cannot be saved, or null. Checked in the browser and on the server. */
export function validatePlanOverride(input: PlanOverrideInput): string | null {
  if (input.note.trim().length < MIN_NOTE_LENGTH) {
    return `Add a note of at least ${MIN_NOTE_LENGTH} characters explaining why this plan is changing.`;
  }
  if (!Number.isInteger(input.durationDays)) {
    return 'Duration must be a whole number of days.';
  }
  if (input.durationDays < 1) {
    return 'Duration must be at least 1 day.';
  }
  if (input.durationDays > MAX_DURATION_DAYS) {
    return `Duration cannot exceed ${MAX_DURATION_DAYS} days.`;
  }
  return null;
}

/** End of a grant that starts now and runs for `durationDays`. */
export function expiryFromDays(durationDays: number, from: number = Date.now()): string {
  return new Date(from + durationDays * 86400000).toISOString();
}

export const fetchAdminUsers = () => api<AdminUserRow[]>('/admin/accounts');
export const fetchAdminActions = () => api<AdminAction[]>('/admin/actions');
export const applyPlanOverride = (userId: string, input: PlanOverrideInput) =>
  api(`/admin/accounts/${userId}/plan`, { method: 'POST', body: input });
