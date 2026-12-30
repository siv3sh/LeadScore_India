import type { JsonWebKey } from 'node:crypto';
import { MongoClient, type Collection, type Db, type ObjectId } from 'mongodb';
import type { ColumnMapping } from '../src/lib/csvParser.js';
import type { PlanSource, PlanType, Priority, SubStatus } from '../src/types/index.js';

export interface UserDoc {
  _id: ObjectId;
  email: string;
  /** Null for people who only sign in with Google. */
  passwordHash: string | null;
  googleId?: string;
  businessName: string;
  isAdmin: boolean;
  /** Set while an admin has paused the account: nobody can sign in to it. */
  pausedAt?: Date;
  createdAt: Date;
  plan: PlanType;
  planStatus: SubStatus;
  planSource: PlanSource | null;
  trialEndsAt: Date | null;
  periodEndsAt: Date | null;
  /** Payments already turned into plan time, so each one counts once. */
  appliedPayments: string[];
  /** New people added this calendar month. */
  usage: { month: string; count: number };
  dailyGoal: number;
  language: 'en' | 'hi' | 'ml';
  customMessage: string | null;
  sheet: SheetConnection | null;
  rankedAt: Date | null;
  // Absent until first used.
  formCode?: string | null;
  inviteCode?: string;
  invitedBy?: ObjectId;
  lastEnquiry?: { name: string; at: Date };
  /** The day of the last morning reminder, as 2026-12-24. */
  remindedOn?: string;
  mailedOn?: string;
  /** The last day they opened LeadScore. */
  seenOn?: string;
  enquiryMailedAt?: Date;
  /** Set once they open a link we emailed, or Google vouches for the address. */
  emailConfirmed?: boolean;
  /** Off only when they said so. */
  morningMail?: boolean;
  /** Only ever sent to their own address: confirms it, and stops emails without signing in. */
  mailCode?: string;
}

export interface SheetConnection {
  url: string;
  mapping: ColumnMapping;
  /** Which kinds of column have been seen in the Sheet, to notice when one goes missing. */
  seen?: string[];
  syncedAt: Date | null;
  error: string | null;
}

/**
 * ready: not contacted yet. waiting: contacted, comes back on followUpAt.
 * done: bought, not interested, or no reply after several tries.
 */
export type LeadState = 'ready' | 'waiting' | 'done';
export type LeadStatus = 'new' | 'contacted' | 'no_response' | 'won' | 'lost' | 'junk';

export interface LeadProgress {
  status: LeadStatus;
  state: LeadState;
  followUpAt: Date | null;
  /** The owner chose followUpAt, rather than it being set after no reply. Missing on older records. */
  planned?: boolean;
  lastContactedAt: Date | null;
  lastVia: 'whatsapp' | 'call' | null;
  attempts: number;
  closedAt: Date | null;
  saleAmount: number | null;
  /** Every sale to this person, oldest first. Missing on older records: read it with salesOf. */
  sales?: Sale[];
}

export interface Sale {
  at: Date;
  amount: number | null;
}

export interface LeadDoc extends LeadProgress {
  _id: ObjectId;
  userId: ObjectId;
  /** Last ten digits. One record per person per business. */
  phoneKey: string;
  phone: string;
  name: string;
  city: string;
  source: string;
  note: string;
  enquiredAt: Date | null;
  /** First came through the form or an ad, so marking them fake gives the place in the plan back. */
  cameIn?: boolean;
  /** When they wrote through the form or an ad, rather than being added from a list. */
  arrivedAt?: Date;
  boughtBefore: boolean;
  /** Status as the file or Sheet last had it, to notice when it changes there. */
  importedStatus: LeadStatus | null;
  score: number;
  priority: Priority;
  reason: string;
  /** State before the last action, for Undo. */
  undo: (LeadProgress & { boughtBefore?: boolean }) | null;
  demo: boolean;
  createdAt: Date;
}

export interface SessionDoc {
  _id: string;
  userId: ObjectId;
  expiresAt: Date;
}

export interface PaymentDoc {
  _id: string;
  userId: ObjectId;
  plan: string;
  amountPaise: number;
  createdAt: Date;
}

/** A Facebook Page, by its Facebook id. Belongs to one business at a time. */
export interface MetaPageDoc {
  _id: string;
  userId: ObjectId;
  name: string;
  /** Encrypted. */
  token: string;
  /** Who connected it, by the id Facebook gives this app. Missing on Pages connected before this was kept. */
  facebookUserId?: string;
  connectedAt?: Date;
  checkedAt?: Date;
  /** Lead forms in use. Missing or null if Facebook has not said. */
  forms?: number | null;
  error: string | null;
  lastLeadAt: Date | null;
}

export type AdminActionKind = 'plan' | 'pause' | 'resume' | 'password' | 'delete';

export interface AdminActionDoc {
  _id: ObjectId;
  adminId: ObjectId;
  userId: ObjectId;
  /** Missing on older records, which are all plan changes. */
  kind?: AdminActionKind;
  oldValue: Record<string, unknown>;
  newValue: Record<string, unknown>;
  note: string;
  createdAt: Date;
}

const PROD_DB = 'leadscore';
const DEV_DB = 'leadscore_dev';

/** Production and develop never share a database, even when MONGODB_DB is missing or copied across. */
export function databaseName(env: NodeJS.ProcessEnv = process.env): string {
  const production = env.VERCEL_ENV === 'production';
  const name = env.MONGODB_DB || (production ? PROD_DB : DEV_DB);
  // VERCEL_ENV is unset on a laptop, where make-admin may target production on purpose.
  if (env.VERCEL_ENV && production !== (name === PROD_DB)) {
    throw new Error(`MONGODB_DB is "${name}" on a ${env.VERCEL_ENV} deployment. Use ${PROD_DB} for production and ${DEV_DB} elsewhere.`);
  }
  return name;
}

// Kept across requests: a warm serverless function reuses its connection.
let connection: Promise<Db> | null = null;

export function getDb(): Promise<Db> {
  if (!connection) {
    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error('MONGODB_URI is not set');
    const name = databaseName();
    connection = new MongoClient(uri, { maxPoolSize: 5, serverSelectionTimeoutMS: 8000 })
      .connect()
      .catch((err) => {
        // With an unescaped @ in the password, the driver reads part of it as the
        // server's address, and its error would write that part to the logs.
        if (err?.code !== 'ENOTFOUND') throw err;
        throw new Error('MONGODB_URI is wrong: its server was not found. Check the password for symbols such as @.');
      })
      .then((client) => client.db(name));
    // A failed connection must not be remembered, or every later request fails too.
    connection.catch(() => {
      connection = null;
    });
  }
  return connection;
}

async function collection<T extends object>(name: string): Promise<Collection<T>> {
  return (await getDb()).collection<T>(name);
}

export const users = () => collection<UserDoc>('users');
export const leads = () => collection<LeadDoc>('leads');
/** People deleted while a Sheet is connected, so the next sync does not bring them back. */
export const removedLeads = () => collection<{ userId: ObjectId; phoneKey: string }>('removedLeads');
export const pushDevices = () =>
  collection<{ _id: string; userId: ObjectId; endpoint: string; createdAt: Date }>('pushDevices');
export const settings = () => collection<{ _id: string; publicKey: string; privateKey: JsonWebKey }>('settings');
export const sessions = () => collection<SessionDoc>('sessions');
export const resetTokens = () => collection<SessionDoc>('resetTokens');
export const payments = () => collection<PaymentDoc>('payments');
/** What a business paid a lead source in one month, in rupees. */
export const costs = () => collection<{ userId: ObjectId; month: string; source: string; amount: number }>('costs');
export const adminActions = () => collection<AdminActionDoc>('adminActions');
export const metaPages = () => collection<MetaPageDoc>('metaPages');
/** Ad leads already added, since Meta may send one twice. */
export const metaLeads = () => collection<{ _id: string; expiresAt: Date; saving?: boolean }>('metaLeads');
export const attempts = () =>
  collection<{ _id: string; count: number; expiresAt: Date }>('attempts');

let indexes: Promise<unknown> | null = null;

/** Awaited before the first writes that rely on uniqueness. */
export function ensureIndexes(): Promise<unknown> {
  indexes ??= createIndexes().catch((err) => {
    indexes = null;
    throw err;
  });
  return indexes;
}

async function createIndexes() {
  const expire = { expireAfterSeconds: 0 };
  await Promise.all([
    (await users()).createIndex({ email: 1 }, { unique: true }),
    (await users()).createIndex({ formCode: 1 }, { unique: true, partialFilterExpression: { formCode: { $type: 'string' } } }),
    (await users()).createIndex({ inviteCode: 1 }, { unique: true, partialFilterExpression: { inviteCode: { $type: 'string' } } }),
    (await users()).createIndex({ googleId: 1 }, { unique: true, partialFilterExpression: { googleId: { $type: 'string' } } }),
    (await users()).createIndex({ mailCode: 1 }, { sparse: true }),
    (await users()).createIndex({ invitedBy: 1 }, { sparse: true }),
    (await pushDevices()).createIndex({ userId: 1 }),
    (await leads()).createIndexes([
      { key: { userId: 1, phoneKey: 1 }, unique: true },
      { key: { userId: 1, state: 1, score: -1, enquiredAt: -1, _id: 1 } },
      { key: { userId: 1, state: 1, followUpAt: 1 } },
      { key: { userId: 1, state: 1, enquiredAt: -1 } },
      { key: { userId: 1, lastContactedAt: -1 } },
      { key: { userId: 1, status: 1, closedAt: -1 } },
    ]),
    (await removedLeads()).createIndex({ userId: 1, phoneKey: 1 }, { unique: true }),
    (await sessions()).createIndex({ expiresAt: 1 }, expire),
    (await sessions()).createIndex({ userId: 1 }),
    (await resetTokens()).createIndex({ expiresAt: 1 }, expire),
    (await attempts()).createIndex({ expiresAt: 1 }, expire),
    (await metaPages()).createIndex({ userId: 1 }),
    (await metaPages()).createIndex({ facebookUserId: 1 }),
    (await metaLeads()).createIndex({ expiresAt: 1 }, expire),
    (await costs()).createIndex({ userId: 1, month: 1, source: 1 }, { unique: true }),
    (await adminActions()).createIndex({ createdAt: -1 }),
  ]);
}
