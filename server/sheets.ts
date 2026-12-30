import { guessColumnMapping, parseCSV, type ColumnMapping } from '../src/lib/csvParser.js';
import { toGoogleSheetCsvExportUrl } from '../src/lib/googleSheet.js';
import type { ImportSummary } from '../src/types/index.js';
import { users, type UserDoc } from './db.js';
import { UserError } from './input.js';
import { importLeads } from './leads.js';

const MAX_SHEET_BYTES = 10 * 1024 * 1024;
const MAX_REDIRECTS = 4;
const NOT_SHARED =
  'Google would not open that Sheet. In the Sheet, tap Share, choose “Anyone with the link”, then try again.';

function isGoogleHost(hostname: string): boolean {
  return (
    hostname === 'docs.google.com' ||
    hostname === 'spreadsheets.google.com' ||
    // Where Google redirects a Sheet's CSV download.
    hostname.endsWith('.googleusercontent.com')
  );
}

/** Follows redirects by hand so every hop is held to the Google-only rule. */
async function fetchFromGoogle(start: URL): Promise<Response | null> {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    // Private Sheets redirect to accounts.google.com, which stops here.
    if (url.protocol !== 'https:' || !isGoogleHost(url.hostname)) return null;
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20_000) }).catch(() => {
      throw new UserError('Google took too long to answer. Please try again.', 502);
    });
    const location = response.headers.get('location');
    if (response.status < 300 || response.status >= 400 || !location) return response;
    await response.body?.cancel();
    url = new URL(location, url);
  }
  return null;
}

export async function downloadSheet(link: string): Promise<string> {
  let url: URL;
  try {
    url = new URL(toGoogleSheetCsvExportUrl(link));
  } catch (err) {
    throw new UserError(err instanceof Error ? err.message : 'That link does not work.');
  }
  const response = await fetchFromGoogle(url);
  if (response?.status === 404 || response?.status === 400) {
    throw new UserError('That Sheet or tab was not found. Open it in Google Sheets and copy the link again.', 502);
  }
  if (!response?.ok) throw new UserError(NOT_SHARED, 502);

  const decoder = new TextDecoder();
  let csv = '';
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_SHEET_BYTES) throw new UserError('That Sheet is over 10 MB. Split it into smaller Sheets.', 413);
    csv += decoder.decode(chunk, { stream: true });
  }
  csv += decoder.decode();
  if (/^\s*<(!doctype )?html/i.test(csv)) throw new UserError(NOT_SHARED, 502);
  if (!csv.trim()) throw new UserError('That Sheet is empty.');
  return csv;
}

const COLUMNS = {
  name: 'Name', phone: 'Phone', city: 'City', source: 'Where they came from', created_at: 'Enquiry date',
  status: 'Result', note: 'Notes', order_value: 'Sale amount',
} as const;
type Column = keyof typeof COLUMNS;
const KEYS = Object.keys(COLUMNS) as Column[];

const seenIn = (headers: string[], mapping: ColumnMapping) => KEYS.filter((key) => headers.includes(mapping[key] ?? ''));

/**
 * The owner's own choice of columns, kept for as long as the Sheet has them. One that
 * was renamed is looked for again, and named in `lost` when it cannot be found.
 */
export function currentColumns(chosen: ColumnMapping, seen: string[], headers: string[], rows: string[][]) {
  const guess = guessColumnMapping(headers, rows);
  const mapping = { ...chosen };
  const kept = seenIn(headers, chosen);
  const used = new Set(kept.map((key) => chosen[key]));
  const lost: string[] = [];
  for (const key of KEYS) {
    // Empty means they said it is not in their Sheet.
    if (!chosen[key] || kept.includes(key)) continue;
    const found = guess[key];
    if (found && headers.includes(found) && !used.has(found)) {
      mapping[key] = found;
      used.add(found);
    } else if (seen.includes(key)) lost.push(COLUMNS[key]);
  }
  return { mapping, lost, seen: [...new Set([...seen, ...seenIn(headers, mapping)])] };
}

export async function connectSheet(user: UserDoc, url: string, mapping: ColumnMapping): Promise<ImportSummary> {
  const csv = await downloadSheet(url);
  const summary = await importLeads(user, csv, mapping);
  await (await users()).updateOne(
    { _id: user._id },
    { $set: { sheet: { url, mapping, seen: seenIn(parseCSV(csv).headers, mapping), syncedAt: new Date(), error: summary.blocked ?? null } } }
  );
  return summary;
}

export async function syncSheet(user: UserDoc): Promise<ImportSummary> {
  if (!user.sheet) throw new UserError('No Google Sheet is connected.');
  const collection = await users();
  try {
    const csv = await downloadSheet(user.sheet.url);
    const { headers, rows } = parseCSV(csv);
    const { mapping, lost, seen } = currentColumns(user.sheet.mapping, user.sheet.seen ?? [], headers, rows);
    const summary = await importLeads(user, csv, mapping, { isSync: true });
    const problem = [
      summary.blocked,
      lost.length > 0 && `These columns are no longer in your Sheet, so they are not read: ${lost.join(', ')}. Connect the Sheet again to choose the new ones.`,
    ].filter(Boolean).join(' ') || null;
    await collection.updateOne(
      // Disconnected meanwhile: setting its parts would bring half of it back.
      { _id: user._id, sheet: { $ne: null } },
      { $set: { 'sheet.syncedAt': new Date(), 'sheet.error': problem, 'sheet.mapping': mapping, 'sheet.seen': seen } }
    );
    return summary;
  } catch (err) {
    const message = err instanceof UserError ? err.message : 'The last sync did not finish.';
    await collection.updateOne({ _id: user._id, sheet: { $ne: null } }, { $set: { 'sheet.error': message } });
    throw err;
  }
}
