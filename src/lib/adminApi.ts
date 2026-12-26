import { api } from './api.js';
import type { AdminAction, PlanType } from '../types/index.js';

/** One customer, as an admin sees them. */
export interface AdminShop {
  userId: string;
  email: string;
  emailConfirmed: boolean;
  businessName: string;
  joinedAt: string;
  /** The last day they opened LeadScore, as 2026-12-24. */
  lastOpenedOn: string | null;
  plan: PlanType;
  /** An admin gave this plan, rather than a payment. */
  planGiven: boolean;
  active: boolean;
  /** When the trial or plan ends. */
  endsAt: string | null;
  paused: boolean;
  /** Rupees. */
  paidTotal: number;
  usedThisMonth: number;
  limit: number;
}

export interface AdminPayments {
  /** Rupees received since the 1st. */
  thisMonth: number;
  payments: { id: string; shop: string; email: string; plan: string; amount: number; paidAt: string }[];
}

const DAY_MS = 86400000;
const SOON_DAYS = 7;
export const QUIET_DAYS = 7;

export type ShopGroup = 'all' | 'paying' | 'ending' | 'ended' | 'quiet' | 'paused';

const timeLeft = (shop: AdminShop, now: number) => (shop.endsAt ? Date.parse(shop.endsAt) - now : Infinity);

const RULES: Record<ShopGroup, (shop: AdminShop, now: number) => boolean> = {
  all: () => true,
  paying: (shop, now) => shop.plan !== 'free' && !shop.planGiven && !shop.paused && timeLeft(shop, now) > 0,
  ending: (shop, now) => !shop.paused && timeLeft(shop, now) > 0 && timeLeft(shop, now) <= SOON_DAYS * DAY_MS,
  ended: (shop, now) => !shop.paused && timeLeft(shop, now) <= 0,
  // Someone who joined yesterday and has not come back yet is not quiet.
  quiet: (shop, now) => !shop.paused && now - Date.parse(shop.lastOpenedOn ?? shop.joinedAt) >= (QUIET_DAYS + 1) * DAY_MS,
  paused: (shop) => shop.paused,
};

export const inGroup = (shop: AdminShop, group: ShopGroup, now = Date.now()) => RULES[group](shop, now);

/** Matches a name or an email. The soonest to end comes first where that is the point. */
export function findShops(shops: AdminShop[], group: ShopGroup, search: string, now = Date.now()): AdminShop[] {
  const wanted = search.trim().toLowerCase();
  const found = shops.filter(
    (shop) => inGroup(shop, group, now) && `${shop.businessName}\n${shop.email}`.toLowerCase().includes(wanted)
  );
  return group === 'ending' ? found.sort((a, b) => timeLeft(a, now) - timeLeft(b, now)) : found;
}

export interface PlanChange {
  plan: PlanType;
  /** From now, in whole days. */
  durationDays: number;
  note: string;
}

const MAX_DURATION_DAYS = 3650;

/** Why the change cannot be saved, or null. Checked in the browser and on the server. */
export function planProblem({ durationDays }: PlanChange): string | null {
  if (!Number.isInteger(durationDays) || durationDays < 1) return 'Choose a day after today.';
  return durationDays > MAX_DURATION_DAYS ? 'Choose a day within ten years.' : null;
}

/** End of a plan that starts now and runs for `durationDays`. */
export function expiryFromDays(durationDays: number, from: number = Date.now()): string {
  return new Date(from + durationDays * DAY_MS).toISOString();
}

const act = (userId: string, what: string, body: unknown = {}) =>
  api(`/admin/accounts/${userId}/${what}`, { method: 'POST', body });

export const admin = {
  shops: () => api<AdminShop[]>('/admin/accounts'),
  payments: () => api<AdminPayments>('/admin/payments'),
  actions: () => api<AdminAction[]>('/admin/actions'),
  changePlan: (userId: string, change: PlanChange) => act(userId, 'plan', change),
  setPaused: (userId: string, paused: boolean, note = '') => act(userId, 'pause', { paused, note }),
  sendPasswordLink: (userId: string) => act(userId, 'password'),
  remove: (userId: string, email: string) => act(userId, 'delete', { email }),
};
