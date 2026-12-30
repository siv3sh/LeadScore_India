import { cleanPhone, phoneKey } from './phone.js';

export { phoneKey };

export interface RawLead {
  lead_id: string;
  name: string;
  phone: string;
  city: string;
  source: string;
  created_at: string;
  last_contacted_at: string | null;
  order_value: number;
  num_orders: number;
  status: string;
  /** What the person asked for, or anything else written beside them. */
  note?: string;
  /** Status as the file had it, when a sync has since replaced `status`. */
  imported_status?: string;
  snoozed_until?: string | null;
  /** An earlier enquiry from the same person ended in a sale. */
  bought_before?: boolean;
}

export const REQUIRED_COLUMNS = [
  'name',
  'phone',
  'source',
  'created_at',
  'order_value',
  'num_orders',
  'status',
] as const;

export const OPTIONAL_COLUMNS = ['lead_id', 'city', 'last_contacted_at'] as const;

export const ALL_COLUMNS = [...OPTIONAL_COLUMNS, ...REQUIRED_COLUMNS] as const;

// The only source values the model one-hot encodes. Anything else scores as all-zero.
export const SOURCES = [
  'fb',
  'ig',
  'google',
  'referral',
  'walkin',
  'whatsapp',
  'website',
  'justdial',
  'indiamart',
  'other',
];

// Statuses that represent a settled outcome and can therefore be trained on.
// Kept in sync with RESOLVED_STATUSES in ml.ts.
export const RESOLVED_STATUSES = ['won', 'lost', 'no_response', 'junk'];

function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current);
  return result.map((s) => s.trim());
}

/**
 * Statuses are compared against RESOLVED_STATUSES, which are underscored, so
 * separators have to be normalised here. A CRM exporting "No Response" would
 * otherwise be read as an open stage and dropped from training, even though it
 * is a settled outcome the model should learn from.
 */
export function normalizeStatus(value: string): string {
  const key = value.toLowerCase().trim().replace(/[\s-]+/g, '_');
  // Words such as "constructor" exist on every object, so look only at our own.
  if (key in {}) return 'unknown';
  return STATUS_ALIASES[key] ?? (key || 'unknown');
}

/** One of the words people use for where an enquiry stands, rather than a remark. */
function isStage(value: string): boolean {
  const status = normalizeStatus(value);
  return RESOLVED_STATUSES.includes(status) || STAGES.has(status);
}

const STAGES = new Set([
  'new', 'open', 'contacted', 'called', 'follow_up', 'followup', 'pending', 'unknown', 'interested', 'in_progress',
  'hot', 'warm', 'cold', 'qualified', 'quoted', 'quotation_sent', 'negotiation', 'yes', 'no', '-', 'na', 'n/a', 'nil',
]);

/** The words the upload screen tells people to use, mapped to stored values. */
const STATUS_ALIASES: Record<string, string> = {
  // Meta's word for a lead nobody has worked on.
  created: 'new',
  converted: 'won',
  bought: 'won',
  purchased: 'won',
  sold: 'won',
  sale: 'won',
  booked: 'won',
  closed_won: 'won',
  not_converted: 'lost',
  not_interested: 'lost',
  rejected: 'lost',
  closed_lost: 'lost',
  no_answer: 'no_response',
  no_reply: 'no_response',
  not_reachable: 'no_response',
  rnr: 'no_response',
  fake: 'junk',
  fake_lead: 'junk',
  fake_number: 'junk',
  fake_or_wrong_number: 'junk',
  junk_lead: 'junk',
  spam: 'junk',
  invalid: 'junk',
  invalid_number: 'junk',
  wrong_number: 'junk',
  wrong_no: 'junk',
};

/** Keys are lowercased with everything but letters and digits removed. */
const SOURCE_ALIASES: Record<string, string> = {
  facebook: 'fb',
  facebookad: 'fb',
  facebookads: 'fb',
  fbads: 'fb',
  instagram: 'ig',
  instagramad: 'ig',
  instagramads: 'ig',
  insta: 'ig',
  googleads: 'google',
  googlesearch: 'google',
  referral: 'referral',
  referred: 'referral',
  reference: 'referral',
  friendreferral: 'referral',
  walkin: 'walkin',
  wa: 'whatsapp',
  whatsapp: 'whatsapp',
  website: 'website',
  web: 'website',
  site: 'website',
  justdial: 'justdial',
  jd: 'justdial',
  indiamart: 'indiamart',
};

/** Unknown sources are kept as typed, so the upload can warn about them. */
export function normalizeSource(value: string): string {
  const cleaned = value.toLowerCase().trim();
  if (cleaned in {}) return 'other';
  const key = cleaned.replace(/[^a-z0-9]/g, '');
  // "constructor!" becomes a word every object has, so look only at our own.
  return (key in {} ? undefined : SOURCE_ALIASES[key]) ?? (cleaned || 'other');
}

const NUMERIC_DATE =
  /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?:[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?$/i;

/**
 * Indian sheets write 05/08/2026 for 5 August, which JavaScript reads as 8 May.
 * Dates are day-first unless the column itself proves otherwise: some value can
 * only be month-first (08/25/2026) and none can only be day-first.
 */
function isMonthFirst(values: string[]): boolean {
  let monthFirstSeen = false;
  for (const value of values) {
    const match = NUMERIC_DATE.exec(value.trim());
    if (!match) continue;
    if (Number(match[1]) > 12) return false;
    if (Number(match[2]) > 12) monthFirstSeen = true;
  }
  return monthFirstSeen;
}

function parseNumericDate(match: RegExpExecArray, monthFirst: boolean): string | null {
  const first = Number(match[1]);
  const second = Number(match[2]);
  const day = monthFirst ? second : first;
  const month = monthFirst ? first : second;
  const year = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]);

  let hour = Number(match[4] ?? 0);
  const meridiem = match[7]?.toLowerCase();
  if (meridiem === 'pm' && hour < 12) hour += 12;
  if (meridiem === 'am' && hour === 12) hour = 0;

  const date = new Date(year, month - 1, day, hour, Number(match[5] ?? 0), Number(match[6] ?? 0));
  // Date rolls 31/02 over into March; an impossible date is unreadable instead.
  if (date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date.toISOString();
}

// created_at and last_contacted_at land in timestamptz columns, so anything
// unparseable has to become null here rather than reaching Postgres.
function normalizeTimestamp(value: string, monthFirst = false): string | null {
  const date = readTimestamp(value, monthFirst);
  if (!date) return null;
  // A typo such as 2206 would otherwise keep that person at the top for good.
  const year = Number(date.slice(0, 4));
  return year >= 2000 && Date.parse(date) < Date.now() + 2 * 86400000 ? date : null;
}

function readTimestamp(value: string, monthFirst: boolean): string | null {
  const trimmed = value.trim().replace(/^(\d{1,2})(st|nd|rd|th)\b/i, '$1');
  if (!trimmed) return null;
  // How Excel stores a date when its cell is not formatted as one: days since 1900.
  if (/^[34]\d{4}(\.\d+)?$|^5[0-4]\d{3}(\.\d+)?$/.test(trimmed)) {
    return new Date(1899, 11, 30 + Math.floor(Number(trimmed))).toISOString();
  }
  // Flag columns encoded as 0/1 would otherwise parse as years.
  if (/^\d{1,3}$/.test(trimmed)) return null;
  const numeric = NUMERIC_DATE.exec(trimmed);
  if (numeric) return parseNumericDate(numeric, monthFirst);
  const yearless = readYearless(trimmed, monthFirst);
  if (yearless) return yearless;
  // JavaScript reads "Shop 12" as December 2001, so the rest must look like a date.
  const isoLike = /^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/.test(trimmed);
  const named = (trimmed.match(/[a-z]+/gi) ?? []).some((word) => monthNumber(word) >= 0);
  const hasYear = /(^|\D)(19|20)\d{2}(\D|$)/.test(trimmed) || /^\d{1,2}[\s-]*[a-z]+\.?[\s,-]+\d{2}(\s|,|$)/i.test(trimmed);
  if (!isoLike && !(named && hasYear)) return null;
  const parsed = new Date(trimmed);
  if (isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

const MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december',
];

/** 7 for "Aug" or "August", -1 for any other word. */
function monthNumber(word: string): number {
  return word.length < 3 ? -1 : MONTHS.findIndex((month) => month.startsWith(word.toLowerCase()));
}

/**
 * "5-Aug" is how Excel and Google Sheets show a date by default. It means the latest
 * 5 August that is not still to come. "Aug-26" is their way to show August 2026.
 */
function readYearless(value: string, monthFirst: boolean): string | null {
  const text = value
    .replace(/^(sun|mon|tue|wed|thu|fri|sat)[a-z]*[,\s]+/i, '')
    .replace(/[,\s]+\d{1,2}:\d{2}(:\d{2})?\s*(am|pm)?$/i, '');
  const now = new Date();

  const monthYear = /^([a-z]+)-(\d{2})$/i.exec(text);
  if (monthYear && monthNumber(monthYear[1]) >= 0) {
    return new Date(2000 + Number(monthYear[2]), monthNumber(monthYear[1]), 1).toISOString();
  }

  const dayName = /^(\d{1,2})[\s./-]*([a-z]+)\.?$/i.exec(text);
  const nameDay = /^([a-z]+)\.?\s*(\d{1,2})$/i.exec(text);
  const numbers = /^(\d{1,2})[/-](\d{1,2})$/.exec(text);
  let day: number;
  let month: number;
  if (dayName) [day, month] = [Number(dayName[1]), monthNumber(dayName[2])];
  else if (nameDay) [day, month] = [Number(nameDay[2]), monthNumber(nameDay[1])];
  else if (numbers) [day, month] = monthFirst ? [Number(numbers[2]), Number(numbers[1]) - 1] : [Number(numbers[1]), Number(numbers[2]) - 1];
  else return null;
  if (month < 0 || month > 11) return null;
  // Eight years back always reaches a 29 February.
  for (let year = now.getFullYear(); year >= now.getFullYear() - 8; year--) {
    const date = new Date(year, month, day);
    if (date.getMonth() === month && date.getDate() === day && date <= now) return date.toISOString();
  }
  return null;
}

type Delimiter = ',' | '\t' | ';';

function parseDelimitedLine(line: string, delimiter: Delimiter): string[] {
  if (delimiter !== ',') {
    return line.split(delimiter).map((s) => s.trim());
  }
  return parseCSVLine(line);
}

/** Google Sheets paste is tab-separated, and some versions of Excel save with semicolons. */
function detectDelimiter(lines: string[]): Delimiter {
  // The first line with columns decides, since a title may come before it.
  for (const line of lines.slice(0, TITLE_ROWS)) {
    const commas = parseCSVLine(line).length;
    const tabs = line.split('\t').length;
    const semicolons = line.split(';').length;
    if (Math.max(commas, tabs, semicolons) < 2) continue;
    if (tabs > commas) return '\t';
    return semicolons > commas ? ';' : ',';
  }
  return ',';
}

/** How far down to look for the column names below a title such as "Leads 2026". */
const TITLE_ROWS = 10;
const PHONE_COLUMN = /phone|mobile|whats ?app|contact|number|\bmob\b|\bph\b/i;

/** Drops title rows, so the row naming a phone column comes first. */
function withoutTitle(records: string[][]): string[][] {
  if (records.length === 0 || records[0].some((cell) => PHONE_COLUMN.test(cell) || looksLikePhone(cell))) return records;
  const at = records
    .slice(0, TITLE_ROWS)
    .findIndex((row) => row.filter(Boolean).length > 1 && row.some((cell) => PHONE_COLUMN.test(cell) && !/\d/.test(cell)));
  return at > 0 ? records.slice(at) : records;
}

/**
 * Splits the whole text at once, so a quoted cell may contain line breaks (long
 * notes often do). Returns null when a quote is never closed: read this way, one
 * stray quote would swallow every lead after it.
 */
function parseQuotedText(text: string, delimiter: Delimiter): string[][] | null {
  const records: string[][] = [];
  let record: string[] = [];
  let cell = '';
  let inQuotes = false;

  const endCell = () => {
    record.push(cell.trim());
    cell = '';
  };
  const endRecord = () => {
    endCell();
    if (record.some((value) => value !== '')) records.push(record);
    record = [];
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (inQuotes) {
      if (char !== '"') cell += char === '\r' ? '' : char;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else inQuotes = false;
    } else if (char === '"' && cell.trim() === '') {
      cell = '';
      inQuotes = true;
    } else if (char === delimiter) endCell();
    else if (char === '\n') endRecord();
    else cell += char;
  }
  endRecord();
  return inQuotes ? null : records;
}

function looksLikePhone(value: string): boolean {
  const phone = cleanPhone(value);
  return /^[+\d][\d\s()-]*$/.test(phone) && /^\d{10,13}$/.test(phone.replace(/\D/g, ''));
}

export function parseCSV(text: string): { headers: string[]; rows: string[][] } {
  const lines = text.trim().split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) throw new Error('CSV file is empty');

  const delimiter = detectDelimiter(lines);
  const records = withoutTitle(
    parseQuotedText(text.trim(), delimiter) ?? lines.map((line) => parseDelimitedLine(line, delimiter))
  );
  const [headerRow = [], ...rows] = records;
  // Copied contacts often start straight at the first person, with no header row.
  if (headerRow.some(looksLikePhone)) {
    return { headers: headerRow.map((_, i) => `column ${i + 1}`), rows: records };
  }
  return { headers: headerRow.map((h) => h.replace(/\s*\n\s*/g, ' ').toLowerCase()), rows };
}

export interface ColumnMapping {
  lead_id?: string;
  name: string;
  phone: string;
  source: string;
  city?: string;
  created_at: string;
  last_contacted_at?: string;
  order_value: string;
  num_orders: string;
  status: string;
  note?: string;
}

/** Columns Meta and Google Ads add about the advert, whose names are not the customer's. */
const ADVERT_COLUMN = /^(ad|adset|ad_set|ad_group|campaign|form|page|asset_group)_(id|name)$/;

/** Headings people write by hand. Matched whole, since "place" also sits inside "order placed". */
const HANDWRITTEN: [RegExp, string][] = [
  [/^(place|area|native_place)$/, 'city'],
  [/^((lead|came|heard|enquiry)_from|from_where|how_they_found_us)$/, 'source'],
  [/^(dt|(dt|date)_of_(enquiry|inquiry|lead)|(enquiry|inquiry|lead)_dt)$/, 'enquiry_date'],
];

/** `rows` let the phone column be found by its contents when no header names it. */
export function guessColumnMapping(headers: string[], rows: string[][] = []): ColumnMapping {
  const keys = headers.map((h) => h.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(ADVERT_COLUMN, ''))
    .map((key) => HANDWRITTEN.find(([heading]) => heading.test(key))?.[1] ?? key);

  // Strictest match first, and candidates in priority order within each pass, so
  // "order_value" beats "discount_amount" wherever the columns happen to sit.
  const findCol = (candidates: string[]): string | undefined => {
    const passes: ((key: string, candidate: string) => boolean)[] = [
      (key, candidate) => key === candidate,
      (key, candidate) => `_${key}_`.includes(`_${candidate}_`),
      // "id" sits inside too many words (paid, valid) to match loosely.
      (key, candidate) => candidate.length > 2 && key.includes(candidate),
    ];
    for (const matches of passes) {
      for (const candidate of candidates) {
        const index = keys.findIndex((key) => matches(key, candidate));
        if (index >= 0) return headers[index];
      }
    }
    return undefined;
  };

  const sample = rows.slice(0, 20);
  const phoneLike = headers.findIndex(
    (_, i) => sample.length > 0 && sample.filter((row) => looksLikePhone(row[i] ?? '')).length > sample.length / 2
  );
  const phone =
    findCol(['phone', 'mobile', 'whatsapp', 'number', 'contact', 'mob', 'ph']) ?? headers[phoneLike] ?? headers[1];

  return {
    lead_id: findCol(['lead_id', 'leadid', 'id']),
    name: findCol(['full_name', 'name', 'customer', 'client']) ?? headers.find((h) => h !== phone) ?? headers[0],
    phone,
    city: findCol(['city', 'location', 'town', 'district']),
    source: findCol(['source', 'channel', 'origin', 'platform']) ?? 'source',
    created_at: findCol(['created_at', 'created', 'lead_date', 'enquiry_date', 'inquiry_date', 'date', 'timestamp', 'submit_time']) ?? 'created_at',
    last_contacted_at: findCol(['last_contact', 'last_touch', 'contacted_at', 'contacted_on', 'contact_date']) ?? undefined,
    order_value: findCol(['order_value', 'sale_amount', 'value', 'amount', 'revenue', 'aov']) ?? 'order_value',
    num_orders: findCol(['num_orders', 'orders', 'order_count', 'purchases']) ?? 'num_orders',
    status: findCol(['status', 'stage', 'outcome', 'result', 'remark', 'response', 'feedback']) ?? 'status',
    note: findCol(['note', 'notes', 'remark', 'remarks', 'comment', 'requirement', 'message', 'interested_in', 'looking_for', 'product', 'description']),
  };
}

export function mapRowsToLeadsWithHeaders(
  headers: string[],
  rows: string[][],
  mapping: ColumnMapping
): RawLead[] {
  const getIndex = (colName: string | undefined): number => {
    if (!colName) return -1;
    return headers.indexOf(colName);
  };

  const idx = {
    lead_id: getIndex(mapping.lead_id),
    name: getIndex(mapping.name),
    phone: getIndex(mapping.phone),
    city: getIndex(mapping.city),
    source: getIndex(mapping.source),
    created_at: getIndex(mapping.created_at),
    last_contacted_at: getIndex(mapping.last_contacted_at),
    order_value: getIndex(mapping.order_value),
    num_orders: getIndex(mapping.num_orders),
    status: getIndex(mapping.status),
    note: getIndex(mapping.note),
  };

  const columnIsMonthFirst = (index: number): boolean =>
    index >= 0 && isMonthFirst(rows.map((row) => row[index] ?? ''));
  const createdMonthFirst = columnIsMonthFirst(idx.created_at);
  const contactedMonthFirst = columnIsMonthFirst(idx.last_contacted_at);

  return rows.map((row, i) => {
    // Our own export puts ' before a cell that Excel would run as a formula.
    const getText = (i: number): string => (i >= 0 && i < row.length ? row[i].replace(/^'(?=\s*[=@+-])/, '') : '');
    /** On one line. Only a note keeps its line breaks. */
    const getVal = (i: number): string => getText(i).replace(/\s*\n\s*/g, ' ');
    const parseNum = (s: string, def = 0): number => {
      const n = parseFloat(s.replace(/[^0-9.-]/g, ''));
      return isNaN(n) ? def : n;
    };

    return {
      lead_id: getVal(idx.lead_id) || `lead_${i + 1}`,
      name: getVal(idx.name) || 'Unknown',
      phone: cleanPhone(getVal(idx.phone)),
      city: getVal(idx.city).trim(),
      source: normalizeSource(getVal(idx.source)),
      // Empty when missing or unreadable: guessing "today" would rank an old lead first.
      created_at: normalizeTimestamp(getVal(idx.created_at), createdMonthFirst) ?? '',
      last_contacted_at: normalizeTimestamp(getVal(idx.last_contacted_at), contactedMonthFirst),
      order_value: parseNum(getVal(idx.order_value)),
      num_orders: parseInt(getVal(idx.num_orders)) || 0,
      status: normalizeStatus(getVal(idx.status)),
      // A result column often holds remarks instead: "wants blue sofa, call after 6".
      note: [...new Set([idx.note, idx.status])]
        .map(getText)
        .filter((value) => value && !(getVal(idx.status) === value && isStage(value)))
        .join('. '),
    };
  });
}

/**
 * Keeps the newest enquiry for each phone number, so nobody is called twice and
 * repeats do not use up the plan. The older rows come back separately because
 * their outcomes are still worth learning from.
 */
export function splitRepeatLeads(leads: RawLead[]): { leads: RawLead[]; repeats: RawLead[] } {
  const newest = new Map<string, RawLead>();
  for (const lead of leads) {
    const key = phoneKey(lead.phone);
    if (!key) continue;
    const current = newest.get(key);
    // On the same date the lower row wins: sheets are filled in downwards.
    if (!current || lead.created_at >= current.created_at) newest.set(key, lead);
  }
  const isKept = (lead: RawLead) => {
    const key = phoneKey(lead.phone);
    return !key || newest.get(key) === lead;
  };
  return { leads: leads.filter(isKept), repeats: leads.filter((lead) => !isKept(lead)) };
}

/** Rows whose lead date is missing or unreadable. */
export function countUnreadableDates(
  headers: string[],
  rows: string[][],
  mapping: ColumnMapping
): number {
  const index = headers.indexOf(mapping.created_at);
  if (index < 0) return rows.length;
  const values = rows.map((row) => row[index] ?? '');
  const monthFirst = isMonthFirst(values);
  return values.filter((value) => normalizeTimestamp(value, monthFirst) === null).length;
}

export interface StatusBreakdown {
  /** Settled outcomes, which the model can learn from. */
  trainable: { value: string; count: number }[];
  /** Open pipeline stages: scored, but excluded from training. */
  open: { value: string; count: number }[];
  wonCount: number;
}

/**
 * Lets the mapping step show which of the file's own status values count as
 * outcomes, instead of letting the user discover after scoring that a CRM
 * export of New / Contacted / Follow Up gave the model nothing to learn from.
 */
export function summarizeStatuses(
  headers: string[],
  rows: string[][],
  statusColumn: string | undefined
): StatusBreakdown {
  const empty: StatusBreakdown = { trainable: [], open: [], wonCount: 0 };
  if (!statusColumn) return empty;

  const index = headers.indexOf(statusColumn);
  if (index < 0) return empty;

  const counts = new Map<string, number>();
  for (const row of rows) {
    // Shares normalizeStatus with mapRowsToLeadsWithHeaders, or the preview
    // would disagree with what actually gets scored.
    const value = normalizeStatus(index < row.length ? row[index] : '');
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }

  const byCountDesc = [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count);

  return {
    trainable: byCountDesc.filter((entry) => RESOLVED_STATUSES.includes(entry.value)),
    open: byCountDesc.filter((entry) => !RESOLVED_STATUSES.includes(entry.value)),
    wonCount: counts.get('won') ?? 0,
  };
}

export interface LeadValidation {
  warnings: string[];
}

/** Whether there are enough outcomes to learn from is judged by scoreLeads, which also sees past uploads. */
export function validateLeadsForScoring(leads: RawLead[]): LeadValidation {
  const warnings: string[] = [];

  const unrecognizedSources: string[] = [];
  for (const lead of leads) {
    if (!SOURCES.includes(lead.source)) {
      unrecognizedSources.push(lead.source);
    }
  }

  if (unrecognizedSources.length > 0) {
    const percent = Math.round((unrecognizedSources.length / leads.length) * 100);
    const examples: string[] = [];
    const seen = new Set<string>();
    for (const value of unrecognizedSources) {
      const label = value.trim() === '' ? '(blank)' : value;
      if (seen.has(label)) continue;
      seen.add(label);
      examples.push(label);
      if (examples.length === 3) break;
    }
    const exampleText = examples.length > 0 ? ` Examples: ${examples.join(', ')}.` : '';
    warnings.push(
      `${unrecognizedSources.length} of ${leads.length} leads (${percent}%) have a source ` +
        `that is not ${SOURCES.join(', ')}, so those rows are scored without a source signal.` +
        exampleText
    );
  }

  return { warnings };
}

/**
 * The column order both generated files use. Rows are written from objects
 * keyed by these names, so a row can never silently drift out of alignment
 * with the header.
 */
const CSV_COLUMNS = [
  'lead_id',
  'name',
  'phone',
  'city',
  'source',
  'created_at',
  'last_contacted_at',
  'order_value',
  'num_orders',
  'status',
] as const;

type CSVRow = Partial<Record<(typeof CSV_COLUMNS)[number], string | number>>;

function toCSV(rows: CSVRow[]): string {
  const escape = (value: string | number | undefined): string => {
    const text = String(value ?? '');
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };

  return [
    CSV_COLUMNS.join(','),
    ...rows.map((row) => CSV_COLUMNS.map((column) => escape(row[column])).join(',')),
  ].join('\n');
}

const SAMPLE_CITIES = ['Mumbai', 'Delhi NCR', 'Bengaluru', 'Chennai', 'Hyderabad', 'Pune', 'Kolkata', 'Kochi', 'Chandigarh', 'Jaipur'];

/**
 * The header row on its own, for pasting real data underneath. Deliberately
 * carries no example rows, so nothing has to be deleted before use and no
 * invented lead can reach the scorer by accident.
 *
 * The accepted `source` and `status` values are therefore not visible in the
 * file; the upload step states them instead. generateSampleCSV is the one that
 * carries data, for trying the product out.
 */
export function generateTemplateCSV(): string {
  return toCSV([]);
}

export function generateSampleCSV(): string {
  const statuses = [...RESOLVED_STATUSES, 'unknown'];
  const names = ['Aarav Sharma', 'Vivaan Gupta', 'Aditya Verma', 'Vihaan Reddy', 'Arjun Singh', 'Sai Patel', 'Reyansh Kumar', 'Ayaan Mehta', 'Krishna Nair', 'Ishaan Joshi', 'Ananya Rao', 'Diya Iyer', 'Saanvi Menon', 'Aadhya Pillai', 'Kiara Nair', 'Myra Sharma', 'Anika Reddy', 'Pari Gupta', 'Riya Das', 'Sara Khan'];

  const now = Date.now();
  const rows: CSVRow[] = [];
  for (let i = 0; i < 50; i++) {
    const hasContact = Math.random() > 0.4;
    rows.push({
      lead_id: `L${i + 1}`,
      name: names[i % names.length],
      phone: `+91${Math.floor(60000 + Math.random() * 39999)}${Math.floor(10000 + Math.random() * 89999)}`,
      city: SAMPLE_CITIES[Math.floor(Math.random() * SAMPLE_CITIES.length)],
      source: SOURCES[Math.floor(Math.random() * SOURCES.length)],
      created_at: new Date(now - Math.floor(Math.random() * 60) * 86400000).toISOString(),
      last_contacted_at: hasContact
        ? new Date(now - Math.floor(Math.random() * 30) * 86400000).toISOString()
        : '',
      order_value: Math.random() > 0.5 ? Math.floor(Math.random() * 5000) + 200 : 0,
      num_orders: Math.random() > 0.6 ? Math.floor(Math.random() * 5) + 1 : 0,
      status: statuses[Math.floor(Math.random() * statuses.length)],
    });
  }
  return toCSV(rows);
}
