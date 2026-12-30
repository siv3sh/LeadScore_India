export type PlanType = 'free' | 'starter' | 'growth' | 'pro';
export type SubStatus = 'active' | 'inactive' | 'past_due' | 'cancelled';
export type PlanSource = 'razorpay' | 'manual';
export type Priority = 'low' | 'medium' | 'high';
export type Language = 'en' | 'hi' | 'ml';

/** The signed-in person, their business and their plan. Dates are ISO strings. */
export interface Account {
  email: string;
  businessName: string;
  isAdmin: boolean;
  /** False for people who only sign in with Google. */
  hasPassword: boolean;
  /** Nothing but a confirmation or password link is emailed until this is true. */
  emailConfirmed: boolean;
  /** Whether they want the morning email. Null while no email service is set up. */
  morningMail: boolean | null;
  plan: PlanType;
  planStatus: SubStatus;
  trialEndsAt: string | null;
  periodEndsAt: string | null;
  usedThisMonth: number;
  dailyGoal: number;
  language: Language;
  customMessage: string | null;
  sheet: { url: string; syncedAt: string | null; error: string | null } | null;
  /** The end of this business's enquiry form link, while the form is on. */
  formCode: string | null;
  /** False until Meta lets customers connect their Pages. */
  adsReady: boolean;
}

export type LeadState = 'ready' | 'waiting' | 'done';

export interface LeadView {
  id: string;
  name: string;
  phone: string;
  city: string;
  source: string;
  note: string;
  enquiredAt: string | null;
  status: 'new' | 'contacted' | 'no_response' | 'won' | 'lost' | 'junk';
  state: LeadState;
  followUpAt: string | null;
  /** The owner picked that day. */
  planned: boolean;
  lastContactedAt: string | null;
  lastVia: 'whatsapp' | 'call' | null;
  attempts: number;
  closedAt: string | null;
  saleAmount: number | null;
  priority: Priority;
  /** One line on why they are ranked where they are. */
  reason: string;
  /** Sample person: buttons work, but no chat or call is opened. */
  demo: boolean;
}

export type Outcome =
  | { type: 'bought'; amount: number | null }
  | { type: 'not_interested' }
  /** A fake enquiry or a number that is not theirs. */
  | { type: 'junk' }
  | { type: 'no_answer' }
  | { type: 'later'; days: number; note?: string }
  | { type: 'reopen' };

export type LeadFilter = 'all' | 'ready' | 'waiting' | 'bought' | 'closed';

export interface TodayView {
  /** People contacted since midnight. */
  done: number;
  goal: number;
  people: LeadView[];
  /** People not contacted yet beyond today's list. */
  moreReady: number;
  /** Nobody on the list at all. */
  empty: boolean;
  /** Why leads from a connected Facebook Page may be missing. */
  adsProblem: string | null;
}

export interface ImportSummary {
  added: number;
  updated: number;
  /** Closed enquiries kept only to learn from. */
  history: number;
  noPhone: number;
  repeats: number;
  overLimit: number;
  /** Why nobody new could be added, when the rest of the list was still saved. */
  blocked?: string;
}

export interface ResultsView {
  contacted: number;
  sales: number;
  saleValue: number;
  sources: { source: string; total: number; bought: number; junk: number }[];
}

/** One month: what was paid to each source, and what became of the people who enquired. */
export interface CostsView {
  month: string;
  sources: { source: string; total: number; bought: number; junk: number; spent: number }[];
}

/** Which outside services this site has been set up with. */
export interface SignInOptions {
  google: boolean;
  meta: boolean;
}

/** Facebook Pages whose ad leads arrive by themselves. */
export interface MetaView {
  /** False until the app's Meta keys are set. */
  available: boolean;
  /** `forms` is how many lead forms are in use, or null if Facebook has not said. */
  pages: { id: string; name: string; error: string | null; forms: number | null; lastLeadAt: string | null }[];
}

export interface AdminAction {
  id: string;
  adminEmail: string;
  businessName: string;
  /** What was done, ready to read: "Gave Shop until 25 Jan 2027". */
  what: string;
  note: string;
  createdAt: string;
}

export type BillingPeriod = 'month' | 'year';

export interface PlanInfo {
  id: PlanType;
  name: string;
  /** Rupees for 30 days. */
  price: number;
  /** Rupees for 365 days. Null when the plan cannot be bought. */
  yearPrice: number | null;
  lead_limit: number;
}

export const PLANS: PlanInfo[] = [
  { id: 'free', name: 'Free Trial', price: 0, yearPrice: null, lead_limit: 100 },
  { id: 'starter', name: 'Shop', price: 499, yearPrice: 4999, lead_limit: 1000 },
  { id: 'growth', name: 'Business', price: 999, yearPrice: 9999, lead_limit: 10000 },
  // No longer sold. Accounts that have it keep it until it ends, and an admin can still give it.
  { id: 'pro', name: 'Pro', price: 6999, yearPrice: null, lead_limit: 50000 },
];

export const PLANS_FOR_SALE = PLANS.filter((plan): plan is PlanInfo & { yearPrice: number } => plan.yearPrice !== null);

export const PERIOD_DAYS: Record<BillingPeriod, number> = { month: 30, year: 365 };

/** What a year saves against paying twelve times. */
export function yearSaving(plan: PlanInfo & { yearPrice: number }): number {
  return plan.price * 12 - plan.yearPrice;
}

/**
 * How much of the time left on one paid plan carries over to another. A dearer
 * plan uses it up faster; a cheaper one keeps the same days.
 */
export function timeKept(from: PlanType, to: PlanType): number {
  return Math.min(1, getPlan(from).price / getPlan(to).price);
}

export function getPlan(planId: PlanType): PlanInfo {
  return PLANS.find((p) => p.id === planId) ?? PLANS[0];
}
