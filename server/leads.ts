import { MongoServerError, ObjectId, type AnyBulkWriteOperation, type Filter } from 'mongodb';
import { cleanPhone } from '../src/lib/phone.js';
import {
  mapRowsToLeadsWithHeaders,
  normalizeSource,
  parseCSV,
  phoneKey,
  splitRepeatLeads,
  SOURCES,
  type ColumnMapping,
  type RawLead,
} from '../src/lib/csvParser.js';
import { formatSource } from '../src/lib/display.js';
import { scoreLeads } from '../src/lib/ml.js';
import type {
  ImportSummary,
  LeadFilter,
  LeadView,
  Outcome,
  ResultsView,
  TodayView,
} from '../src/types/index.js';
import {
  ensureIndexes,
  leads,
  removedLeads,
  users,
  type LeadDoc,
  type LeadProgress,
  type LeadStatus,
  type UserDoc,
} from './db.js';
import { UserError } from './input.js';
import { reservePlaces } from './plan.js';

/** Tries without a reply before someone leaves the daily list. */
const MAX_ATTEMPTS = 3;
const FOLLOW_UP_DAYS = 2;
const MAX_DUE = 50;
const PAGE_SIZE = 50;
/** Closed enquiries kept to learn from. They do not use up the plan. */
const MAX_HISTORY = 5000;
const WRITE_BATCH = 2000;

function startOfToday(): Date {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date;
}

function morningIn(days: number): Date {
  const date = startOfToday();
  date.setDate(date.getDate() + days);
  date.setHours(9);
  return date;
}

function toView(lead: LeadDoc): LeadView {
  return {
    id: lead._id.toHexString(),
    name: lead.name,
    phone: lead.phone,
    city: lead.city,
    source: lead.source,
    note: lead.note,
    enquiredAt: lead.enquiredAt?.toISOString() ?? null,
    status: lead.status,
    state: lead.state,
    followUpAt: lead.followUpAt?.toISOString() ?? null,
    planned: lead.planned ?? false,
    lastContactedAt: lead.lastContactedAt?.toISOString() ?? null,
    lastVia: lead.lastVia,
    attempts: lead.attempts,
    closedAt: lead.closedAt?.toISOString() ?? null,
    saleAmount: lead.saleAmount,
    priority: lead.priority,
    reason: lead.reason,
    demo: lead.demo,
  };
}

// --- Ranking -----------------------------------------------------------------

type RankFields = Pick<
  LeadDoc,
  '_id' | 'source' | 'status' | 'state' | 'enquiredAt' | 'boughtBefore' | 'note' | 'score' | 'priority' | 'reason'
>;

function toRawLead(lead: RankFields): RawLead {
  return {
    lead_id: '',
    name: '',
    phone: '',
    city: '',
    source: lead.source,
    created_at: lead.enquiredAt?.toISOString() ?? '',
    last_contacted_at: null,
    order_value: 0,
    num_orders: 0,
    // Someone still being followed up has no outcome to learn from yet.
    // A fake lead is a lead that did not sell, which counts against its source.
    status: lead.state === 'waiting' ? 'contacted' : lead.status === 'junk' ? 'lost' : lead.status,
    bought_before: lead.boughtBefore,
    note: lead.note,
  };
}

/** Ranks everyone still open, using every outcome this business has recorded. */
export async function rankLeads(userId: ObjectId): Promise<void> {
  const collection = await leads();
  const all = await collection
    .find<RankFields>(
      { userId },
      {
        projection: {
          source: 1, status: 1, state: 1, enquiredAt: 1, boughtBefore: 1, note: 1, score: 1, priority: 1, reason: 1,
        },
      }
    )
    .toArray();
  const open = all.filter((lead) => lead.state !== 'done');
  const closed = all.filter((lead) => lead.state === 'done');

  if (open.length > 0) {
    const { scoredLeads } = scoreLeads(open.map(toRawLead), closed.map(toRawLead), Date.now());
    const updates: AnyBulkWriteOperation<LeadDoc>[] = [];
    scoredLeads.forEach((scored, i) => {
      const before = open[i];
      const score = Math.round(scored.conversion_probability * 10000);
      const { priority, score_reason: reason } = scored;
      if (before.score === score && before.priority === priority && before.reason === reason) return;
      updates.push({ updateOne: { filter: { _id: before._id }, update: { $set: { score, priority, reason } } } });
    });
    await inBatches(updates, (batch) => collection.bulkWrite(batch, { ordered: false }));
  }
  await (await users()).updateOne({ _id: userId }, { $set: { rankedAt: new Date() } });
}

async function inBatches<T>(items: T[], run: (batch: T[]) => Promise<unknown>): Promise<void> {
  for (let i = 0; i < items.length; i += WRITE_BATCH) await run(items.slice(i, i + WRITE_BATCH));
}

// --- Adding people -------------------------------------------------------------

function importedStatus(status: string): LeadStatus {
  if (status === 'won' || status === 'lost' || status === 'no_response' || status === 'junk') return status;
  return status === 'new' || status === 'open' || status === 'unknown' ? 'new' : 'contacted';
}

const isClosed = (status: LeadStatus) => status === 'won' || status === 'lost' || status === 'junk';

function freshProgress(status: LeadStatus): LeadProgress {
  return {
    status,
    state: isClosed(status) ? 'done' : 'ready',
    followUpAt: null, planned: false,
    lastContactedAt: null,
    lastVia: null,
    attempts: 0,
    closedAt: null,
    saleAmount: null,
  };
}

function newLead(userId: ObjectId, raw: RawLead, key: string, boughtBefore: boolean): LeadDoc {
  const status = importedStatus(raw.status);
  return {
    _id: new ObjectId(),
    userId,
    phoneKey: key,
    phone: raw.phone.slice(0, 30),
    name: raw.name === 'Unknown' ? '' : raw.name.slice(0, 120),
    city: raw.city.slice(0, 80),
    source: raw.source.slice(0, 60),
    note: (raw.note ?? '').slice(0, 1000),
    enquiredAt: raw.created_at ? new Date(raw.created_at) : null,
    boughtBefore,
    importedStatus: status,
    score: 0,
    priority: 'low',
    reason: '',
    undo: null,
    demo: false,
    createdAt: new Date(),
    ...freshProgress(status),
  };
}

/** Someone who enquired again. A sale already made stays in Results. */
function startAgain(lead: LeadDoc): Partial<LeadDoc> {
  const bought = lead.status === 'won';
  return {
    ...freshProgress('new'),
    boughtBefore: lead.boughtBefore || bought,
    ...(bought && { closedAt: lead.closedAt, saleAmount: lead.saleAmount }),
  };
}

/**
 * What a re-imported row changes about someone already on the list. Work done in
 * the app is kept unless the file's own status changed or they enquired again.
 */
function changesFrom(existing: LeadDoc, incoming: LeadDoc): Partial<LeadDoc> {
  const changes: Partial<LeadDoc> = { importedStatus: incoming.importedStatus };
  if (incoming.name && !existing.name) changes.name = incoming.name;
  if (incoming.city && !existing.city) changes.city = incoming.city;
  if (incoming.note && !existing.note) changes.note = incoming.note;

  if (existing.status === 'junk' && incoming.status !== 'won') {
    // The number is still not theirs, however often it is sent in. Only a result
    // that was fake in the file itself, and is corrected there, puts them back.
    if (existing.importedStatus !== 'junk' || incoming.status === 'junk') return changes;
    return { ...changes, ...startAgain(existing), ...(isClosed(incoming.status) && { state: 'done' }), status: incoming.status };
  }

  const enquiredAgain =
    incoming.enquiredAt && existing.enquiredAt && incoming.enquiredAt > existing.enquiredAt;
  if (enquiredAgain) {
    changes.enquiredAt = incoming.enquiredAt;
    changes.source = incoming.source;
  }
  if (enquiredAgain && existing.state === 'done' && !isClosed(incoming.status)) {
    Object.assign(changes, startAgain(existing));
  } else if (incoming.status !== existing.importedStatus && isClosed(incoming.status)) {
    Object.assign(changes, { status: incoming.status, state: 'done', followUpAt: null });
    // A sale first marked in the Sheet belongs in this month's results.
    if (incoming.status !== existing.status) changes.closedAt = new Date();
  } else if (incoming.status !== existing.importedStatus && incoming.status !== 'new' && existing.state !== 'done') {
    changes.status = incoming.status;
  }
  return changes;
}

export async function importLeads(
  user: UserDoc,
  csvText: string,
  mapping: ColumnMapping,
  { isSync = false } = {}
): Promise<ImportSummary> {
  if (!csvText.trim()) throw new UserError('That list is empty.');
  const { headers, rows } = parseCSV(csvText);
  if (rows.length === 0) throw new UserError('No people found. Include at least one row below the column names.');
  const mapped = mapRowsToLeadsWithHeaders(headers, rows, mapping);
  const withPhone = mapped.filter((lead) => phoneKey(lead.phone));
  if (withPhone.length === 0) {
    throw new UserError('None of these rows has a 10-digit phone number. Check which column holds the phone.');
  }
  const { leads: people, repeats } = splitRepeatLeads(withPhone);
  const boughtEarlier = new Set(
    repeats.filter((lead) => lead.status === 'won').map((lead) => phoneKey(lead.phone))
  );

  const junk = new Set(repeats.filter((lead) => lead.status === 'junk').map((lead) => phoneKey(lead.phone)));

  await ensureIndexes();
  const collection = await leads();
  await collection.deleteMany({ userId: user._id, demo: true });

  const incoming = people.map((raw) => {
    const key = phoneKey(raw.phone)!;
    // An earlier row calls this number fake, and a later enquiry does not make it real.
    const status = junk.has(key) && raw.status !== 'won' ? 'junk' : raw.status;
    return newLead(user._id, { ...raw, status }, key, boughtEarlier.has(key));
  });
  const existing = new Map<string, LeadDoc>();
  await inBatches(incoming, async (batch) => {
    const found = collection.find({ userId: user._id, phoneKey: { $in: batch.map((l) => l.phoneKey) } });
    for await (const lead of found) existing.set(lead.phoneKey, lead);
  });

  const removed = new Set<string>();
  if (isSync) {
    for await (const { phoneKey: key } of (await removedLeads()).find({ userId: user._id })) removed.add(key);
  } else {
    // Adding a list by hand is a clear wish to have everyone on it.
    await (await removedLeads()).deleteMany({ userId: user._id, phoneKey: { $in: incoming.map((l) => l.phoneKey) } });
  }

  const updates: AnyBulkWriteOperation<LeadDoc>[] = [];
  const fresh: LeadDoc[] = [];
  for (const lead of incoming) {
    if (removed.has(lead.phoneKey)) continue;
    const before = existing.get(lead.phoneKey);
    if (before) {
      updates.push({ updateOne: { filter: { _id: before._id }, update: { $set: changesFrom(before, lead) } } });
    } else fresh.push(lead);
  }

  const newestFirst = (a: LeadDoc, b: LeadDoc) =>
    (b.enquiredAt?.getTime() ?? 0) - (a.enquiredAt?.getTime() ?? 0);
  const toContact = fresh.filter((lead) => !isClosed(lead.status)).sort(newestFirst);
  const kept = await collection.countDocuments({ userId: user._id, status: { $in: ['won', 'lost', 'junk'] } });
  const history = fresh
    .filter((lead) => isClosed(lead.status))
    .sort(newestFirst)
    .slice(0, Math.max(0, MAX_HISTORY - kept));
  const granted = toContact.length > 0 ? await reservePlaces(user, toContact.length) : 0;

  await inBatches(updates, (batch) => collection.bulkWrite(batch, { ordered: false }));
  // An upsert, so two imports of the same person at once leave one record.
  const inserts = [...toContact.slice(0, granted), ...history].map((lead) => ({
    updateOne: {
      filter: { userId: user._id, phoneKey: lead.phoneKey },
      update: { $setOnInsert: lead },
      upsert: true,
    },
  }));
  await inBatches(inserts, (batch) => collection.bulkWrite(batch, { ordered: false }));
  await rankLeads(user._id);

  return {
    added: granted,
    updated: updates.length,
    history: history.length,
    noPhone: mapped.length - withPhone.length,
    repeats: repeats.length,
    overLimit: toContact.length - granted,
  };
}

const isDuplicate = (err: unknown) => err instanceof MongoServerError && err.code === 11000;

export async function addLead(
  user: UserDoc,
  input: { name: string; phone: string; city: string; source: string; note: string },
  { rank = true, arrived = false, days = 0 } = {}
): Promise<LeadView> {
  const key = phoneKey(input.phone);
  const phone = cleanPhone(input.phone);
  if (!key) throw new UserError('Enter a 10-digit phone number.');
  await ensureIndexes();
  const collection = await leads();
  const existing = await collection.findOne({ userId: user._id, phoneKey: key });
  if (existing) throw new UserError(`${existing.name || 'This number'} is already on your list.`, 409);
  if ((await reservePlaces(user, 1)) === 0) {
    throw new UserError('You have used this month’s allowance. Choose a bigger plan to add more people.', 402);
  }
  const lead = newLead(
    user._id,
    {
      ...input,
      phone,
      source: normalizeSource(input.source),
      lead_id: '',
      created_at: new Date().toISOString(),
      last_contacted_at: null,
      order_value: 0,
      num_orders: 0,
      status: 'new',
    },
    key,
    false
  );
  lead.note = input.note;
  if (arrived) lead.arrivedAt = lead.createdAt;
  if (days > 0) Object.assign(lead, { status: 'contacted', state: 'waiting', followUpAt: morningIn(days), planned: true });
  await collection.deleteMany({ userId: user._id, demo: true });
  try {
    await collection.insertOne(lead);
  } catch (err) {
    // The same person was added a moment ago, from a double tap or another device.
    if (!isDuplicate(err)) throw err;
    await (await users()).updateOne({ _id: user._id }, { $inc: { 'usage.count': -1 } });
    throw new UserError('This number is already on your list.', 409);
  }
  await (await removedLeads()).deleteOne({ userId: user._id, phoneKey: key });
  if (rank) await rankLeads(user._id);
  return toView((await collection.findOne({ _id: lead._id })) ?? lead);
}

/**
 * From the business's own form or ads. Never tells the sender whether they were
 * already known. False when it needs nobody's attention.
 */
export async function addEnquiry(
  user: UserDoc,
  input: { name: string; phone: string; note: string; source: string }
): Promise<boolean> {
  const key = phoneKey(input.phone);
  if (!key) throw new UserError('Enter a 10-digit phone number.');
  const collection = await leads();
  const now = new Date();
  const existing = await collection.findOne({ userId: user._id, phoneKey: key });
  if (existing) {
    const note = [input.note, existing.note].filter(Boolean).join('\n').slice(0, 1000);
    // Marked fake or wrong: what they wrote is kept, but they stay off the list.
    if (existing.status === 'junk') {
      await collection.updateOne({ _id: existing._id }, { $set: { note } });
      return false;
    }
    await collection.updateOne(
      { _id: existing._id },
      {
        $set: {
          ...startAgain(existing), undo: null, enquiredAt: now, arrivedAt: now, source: input.source, note,
          name: existing.name || input.name,
        },
      }
    );
  } else {
    try {
      await addLead(user, { ...input, city: '' }, { rank: false, arrived: true });
    } catch (err) {
      // Sent twice by a double tap: the first one is saved.
      if (!(err instanceof UserError) || err.status !== 409) throw err;
    }
  }
  // Ranked when the list is next opened, which keeps this public form cheap to serve.
  await (await users()).updateOne(
    { _id: user._id },
    { $set: { rankedAt: null, lastEnquiry: { name: existing?.name || input.name, at: now } } }
  );
  return true;
}

const DEMO_NAMES = [
  'Aarav Sharma', 'Diya Iyer', 'Rahul Nair', 'Sneha Pillai', 'Imran Khan', 'Priya Menon', 'Vikram Rao',
  'Anjali Das', 'Joseph Mathew', 'Fathima Beevi', 'Karthik Raja', 'Meera Joshi', 'Suresh Babu', 'Lakshmi Devi',
  'Arjun Reddy', 'Nisha Thomas', 'Ganesh Kumar', 'Riya Kapoor', 'Deepak Varma', 'Asha George',
];

/** Lets someone try the daily list first. Removed when real people are added. */
export async function addDemoLeads(user: UserDoc): Promise<void> {
  await ensureIndexes();
  const collection = await leads();
  if ((await collection.countDocuments({ userId: user._id }, { limit: 1 })) > 0) {
    throw new UserError('Sample people can only be added to an empty list.');
  }
  const cities = ['Kochi', 'Thrissur', 'Palakkad', 'Bengaluru', 'Chennai'];
  const docs = Array.from({ length: 60 }, (_, i): LeadDoc => {
    const source = SOURCES[(i * 7) % 6];
    // The first 20 are open; the rest are past results the ranking learns from.
    const boughtOneIn = source === 'referral' || source === 'walkin' ? 2 : 6;
    const status = i < 20 ? 'new' : Math.floor(i / 6) % boughtOneIn === 0 ? 'won' : 'lost';
    // Not a dialable number, and the app never opens links for sample people.
    const phone = `00000${String(i).padStart(5, '0')}`;
    const daysAgo = i < 20 ? 1 + i * 3 : 40 + i;
    return {
      ...newLead(
        user._id,
        {
          lead_id: '', name: DEMO_NAMES[i % 20], phone, city: cities[i % 5], source,
          created_at: new Date(Date.now() - daysAgo * 86400000).toISOString(),
          last_contacted_at: null, order_value: 0, num_orders: 0, status,
        },
        phone,
        false
      ),
      demo: true,
    };
  });
  await collection.insertMany(docs);
  await rankLeads(user._id);
}

export async function removeDemoLeads(user: UserDoc): Promise<void> {
  await (await leads()).deleteMany({ userId: user._id, demo: true });
}

// --- The daily list ----------------------------------------------------------

export async function getToday(user: UserDoc, extra: number): Promise<Omit<TodayView, 'adsProblem'>> {
  const today = startOfToday();
  // Once a day, so yesterday's results count and the order stays put while people work.
  if (!user.rankedAt || user.rankedAt < today) await rankLeads(user._id);

  const collection = await leads();
  const userId = user._id;
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const goal = user.dailyGoal + extra;

  const [done, fresh, due, ready, readyTotal, total] = await Promise.all([
    collection.countDocuments({ userId, lastContactedAt: { $gte: today } }),
    collection.find({ userId, state: 'ready', enquiredAt: { $gte: today } }).sort({ score: -1, enquiredAt: -1 }).limit(goal).toArray(),
    collection
      .find({ userId, state: 'waiting', followUpAt: { $lt: tomorrow } })
      // Days the owner picked come before the automatic ones.
      .sort({ planned: -1, followUpAt: 1 })
      .limit(MAX_DUE)
      .toArray(),
    collection.find({ userId, state: 'ready' }).sort({ score: -1, enquiredAt: -1, _id: 1 }).limit(goal).toArray(),
    collection.countDocuments({ userId, state: 'ready' }),
    collection.countDocuments({ userId }, { limit: 1 }),
  ]);
  const room = Math.max(0, goal - done - due.length);
  // Whoever enquired today is still thinking about it, so they come first.
  const isFresh = new Set(fresh.map((lead) => lead._id.toHexString()));
  // Someone who wrote in today is shown even once the goal is met.
  const wroteIn = (lead: LeadDoc) => Boolean(lead.arrivedAt && lead.arrivedAt >= today);
  const arrived = fresh.filter(wroteIn);
  const firstReady = [...arrived, ...fresh.filter((lead) => !wroteIn(lead)), ...ready.filter((lead) => !isFresh.has(lead._id.toHexString()))];
  const freshRoom = Math.max(arrived.length, Math.min(room, fresh.length));
  const shown = Math.max(room, freshRoom);
  return {
    done,
    goal,
    people: [...firstReady.slice(0, freshRoom), ...due, ...firstReady.slice(freshRoom, shown)].map(toView),
    moreReady: Math.max(0, readyTotal - shown),
    empty: total === 0,
  };
}

function progressOf(lead: LeadDoc): LeadProgress {
  const { status, state, followUpAt, planned = false, lastContactedAt, lastVia, attempts, closedAt, saleAmount } = lead;
  return { status, state, followUpAt, planned, lastContactedAt, lastVia, attempts, closedAt, saleAmount };
}

async function findLead(user: UserDoc, id: ObjectId): Promise<LeadDoc> {
  const lead = await (await leads()).findOne({ _id: id, userId: user._id });
  if (!lead) throw new UserError('That person is no longer on your list.', 404);
  return lead;
}

async function saveProgress(lead: LeadDoc, changes: Partial<LeadProgress & Pick<LeadDoc, 'note'>>): Promise<LeadView> {
  const update = { ...changes, undo: progressOf(lead) };
  const collection = await leads();
  // Matching the last state means a double tap counts as one try, not two.
  const { matchedCount } = await collection.updateOne(
    { _id: lead._id, userId: lead.userId, attempts: lead.attempts, state: lead.state },
    { $set: update }
  );
  if (matchedCount === 1) return toView({ ...lead, ...update });
  const current = await collection.findOne({ _id: lead._id, userId: lead.userId });
  if (!current) throw new UserError('That person is no longer on your list.', 404);
  return toView(current);
}

/** Called when WhatsApp or the dialler is opened. */
export async function recordContact(user: UserDoc, id: ObjectId, via: 'whatsapp' | 'call'): Promise<LeadView> {
  const lead = await findLead(user, id);
  const attempts = lead.attempts + 1;
  const lastTry = attempts >= MAX_ATTEMPTS;
  return saveProgress(lead, {
    attempts,
    lastVia: via,
    lastContactedAt: new Date(),
    status: lastTry ? 'no_response' : 'contacted',
    state: lastTry ? 'done' : 'waiting',
    followUpAt: lastTry ? null : morningIn(FOLLOW_UP_DAYS),
    planned: false,
  });
}

export async function recordOutcome(user: UserDoc, id: ObjectId, outcome: Outcome): Promise<LeadView> {
  const lead = await findLead(user, id);
  switch (outcome.type) {
    case 'bought':
      return saveProgress(lead, {
        status: 'won', state: 'done', followUpAt: null, closedAt: new Date(), saleAmount: outcome.amount,
      });
    case 'not_interested':
      return saveProgress(lead, { status: 'lost', state: 'done', followUpAt: null, closedAt: new Date() });
    case 'junk':
      return saveProgress(lead, { status: 'junk', state: 'done', followUpAt: null });
    case 'no_answer': {
      const lastTry = lead.attempts >= MAX_ATTEMPTS;
      return saveProgress(lead, {
        status: 'no_response',
        state: lastTry ? 'done' : 'waiting',
        followUpAt: lastTry ? null : morningIn(1),
        planned: false,
      });
    }
    case 'later':
      return saveProgress(lead, {
        // Already there when the same answer is given again after Undo.
        ...(outcome.note && !lead.note.startsWith(outcome.note) && {
          note: [outcome.note, lead.note].filter(Boolean).join('\n').slice(0, 1000),
        }),
        status: 'contacted', state: 'waiting', followUpAt: morningIn(outcome.days), planned: true,
        // An agreed day is a fresh start, so earlier unanswered tries no longer count.
        attempts: 0, closedAt: null, saleAmount: null,
      });
    case 'reopen':
      return saveProgress(lead, freshProgress('new'));
  }
}

export async function undoLast(user: UserDoc, id: ObjectId): Promise<LeadView> {
  const lead = await findLead(user, id);
  if (!lead.undo) throw new UserError('There is nothing to undo.');
  const restored = { ...lead.undo, undo: null };
  await (await leads()).updateOne({ _id: id, userId: user._id }, { $set: restored });
  return toView({ ...lead, ...restored });
}

// --- All people --------------------------------------------------------------

const FILTERS: Record<LeadFilter, { where: Filter<LeadDoc>; sort: Record<string, 1 | -1> }> = {
  all: { where: {}, sort: { state: -1, score: -1, _id: 1 } },
  ready: { where: { state: 'ready' }, sort: { score: -1, enquiredAt: -1, _id: 1 } },
  waiting: { where: { state: 'waiting' }, sort: { followUpAt: 1, _id: 1 } },
  bought: { where: { status: 'won' }, sort: { closedAt: -1, _id: 1 } },
  closed: { where: { state: 'done', status: { $ne: 'won' } }, sort: { lastContactedAt: -1, _id: 1 } },
};

export function isLeadFilter(value: string): value is LeadFilter {
  return Object.hasOwn(FILTERS, value);
}

export async function listLeads(
  user: UserDoc,
  filter: LeadFilter,
  search: string,
  page: number
): Promise<{ people: LeadView[]; total: number }> {
  const { where, sort } = FILTERS[filter];
  const query: Filter<LeadDoc> = { userId: user._id, ...where };
  if (search) {
    const pattern = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const digits = search.replace(/\D/g, '');
    query.$or = [
      { name: pattern },
      { city: pattern },
      ...(digits.length >= 3 ? [{ phoneKey: new RegExp(digits.slice(-10)) }] : []),
    ];
  }
  const collection = await leads();
  const [people, total] = await Promise.all([
    collection.find(query).sort(sort).skip(page * PAGE_SIZE).limit(PAGE_SIZE).toArray(),
    collection.countDocuments(query),
  ]);
  return { people: people.map(toView), total };
}

export async function editLead(
  user: UserDoc,
  id: ObjectId,
  changes: { name: string; phone: string; city: string; note: string }
): Promise<LeadView> {
  const lead = await findLead(user, id);
  // Sample people have numbers that would not pass as real ones.
  const key = changes.phone === lead.phone ? lead.phoneKey : phoneKey(changes.phone);
  if (!key) throw new UserError('Enter a 10-digit phone number.');
  const collection = await leads();
  if (key !== lead.phoneKey && (await collection.findOne({ userId: user._id, phoneKey: key }))) {
    throw new UserError('Someone else on your list has that number.', 409);
  }
  const update = { ...changes, phone: cleanPhone(changes.phone), phoneKey: key };
  try {
    await collection.updateOne({ _id: id, userId: user._id }, { $set: update });
  } catch (err) {
    if (isDuplicate(err)) throw new UserError('Someone else on your list has that number.', 409);
    throw err;
  }
  if (key !== lead.phoneKey) await rememberRemoved(user, lead.phoneKey);
  // Their words count in the ranking, which runs again when the list is next opened.
  if (changes.note !== lead.note) await (await users()).updateOne({ _id: user._id }, { $set: { rankedAt: null } });
  return toView({ ...lead, ...update });
}

export async function deleteLead(user: UserDoc, id: ObjectId): Promise<void> {
  const lead = await (await leads()).findOneAndDelete({ _id: id, userId: user._id });
  if (lead) await rememberRemoved(user, lead.phoneKey);
}

/** The Sheet still has this number, and would otherwise add it again. */
async function rememberRemoved(user: UserDoc, key: string): Promise<void> {
  if (!user.sheet) return;
  await (await removedLeads()).updateOne({ userId: user._id, phoneKey: key }, { $set: { phoneKey: key } }, { upsert: true });
}

const STATUS_LABELS: Record<LeadStatus, string> = {
  new: 'new',
  contacted: 'contacted',
  no_response: 'no answer',
  won: 'bought',
  lost: 'not interested',
  junk: 'fake or wrong number',
};

function csvCell(value: unknown): string {
  let cell = String(value ?? '');
  // Excel runs a cell that starts like a formula. A whole phone number such as
  // +91 98470 00000 also starts with a sign, so those are left alone.
  if (/^\s*[=@+-]/.test(cell) && !/^\+[\d\s()-]+$/.test(cell)) cell = `'${cell}`;
  return /[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
}

/** Written so the file can be imported again as it is. */
export async function* exportCsv(user: UserDoc): AsyncGenerator<string> {
  // Without this mark, Excel garbles Hindi and Malayalam names.
  yield '\uFEFFname,phone,city,source,enquiry date,status,last contacted,sale amount,note\n';
  const day = (date: Date | null) => (date ? date.toLocaleDateString('en-GB') : '');
  for await (const lead of (await leads()).find({ userId: user._id, demo: false })) {
    yield [
      lead.name, lead.phone, lead.city, formatSource(lead.source), day(lead.enquiredAt),
      STATUS_LABELS[lead.status], day(lead.lastContactedAt), lead.saleAmount, lead.note,
    ].map(csvCell).join(',') + '\n';
  }
}

// --- Results -------------------------------------------------------------------

export async function getResults(user: UserDoc): Promise<ResultsView> {
  const collection = await leads();
  const month = startOfToday();
  month.setDate(1);
  const userId = user._id;
  const [contacted, sales, sources] = await Promise.all([
    collection.countDocuments({ userId, lastContactedAt: { $gte: month } }),
    collection
      .aggregate<{ count: number; value: number }>([
        { $match: { userId, closedAt: { $gte: month }, $or: [{ status: 'won' }, { boughtBefore: true, status: { $ne: 'lost' } }] } },
        { $group: { _id: null, count: { $sum: 1 }, value: { $sum: { $ifNull: ['$saleAmount', 0] } } } },
      ])
      .toArray(),
    collection
      .aggregate<{ _id: string; total: number; bought: number; junk: number }>([
        { $match: { userId, state: 'done' } },
        { $group: { _id: '$source', total: { $sum: 1 }, bought: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, 1, 0] } }, junk: { $sum: { $cond: [{ $eq: ['$status', 'junk'] }, 1, 0] } } } },
        { $sort: { total: -1 } },
        { $limit: 12 },
      ])
      .toArray(),
  ]);
  return {
    contacted,
    sales: sales[0]?.count ?? 0,
    saleValue: sales[0]?.value ?? 0,
    sources: sources.map(({ _id, ...counts }) => ({ source: _id, ...counts })),
  };
}
