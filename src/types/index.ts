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
}

export interface ImportSummary {
  added: number;
  updated: number;
  /** Closed enquiries kept only to learn from. */
  history: number;
  noPhone: number;
  repeats: number;
  overLimit: number;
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
  pages: { id: string; name: string; error: string | null; lastLeadAt: string | null }[];
}

export interface AdminAction {
  id: string;
  adminEmail: string;
  businessName: string;
  oldPlan: string;
  newPlan: string;
  note: string;
  createdAt: string;
}

export interface PlanInfo {
  id: PlanType;
  name: string;
  price: number;
  lead_limit: number;
  features: string[];
}

// The monthly lead limit is rendered from `lead_limit` on its own, so it is
// deliberately absent from `features`.
export const PLANS: PlanInfo[] = [
  {
    id: 'free',
    name: 'Free Trial',
    price: 0,
    lead_limit: 100,
    features: ['Daily list', 'WhatsApp and call'],
  },
  {
    id: 'starter',
    name: 'Starter',
    price: 1999,
    lead_limit: 1000,
    features: ['Daily list', 'Live Google Sheet', 'Results by source'],
  },
  {
    id: 'growth',
    name: 'Growth',
    price: 4999,
    lead_limit: 10000,
    features: ['Everything in Starter', 'Bigger lists'],
  },
  {
    id: 'pro',
    name: 'Pro',
    price: 6999,
    lead_limit: 50000,
    features: ['Everything in Growth', 'Priority support'],
  },
];

export function getPlan(planId: PlanType): PlanInfo {
  return PLANS.find((p) => p.id === planId) ?? PLANS[0];
}
