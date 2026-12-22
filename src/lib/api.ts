import { supabase } from '@/lib/supabase';
import type { Upload, Lead } from '@/types';
import { scoreLeads, type TrainingMetrics } from '@/lib/ml';
import {
  countUnreadableDates,
  mapRowsToLeadsWithHeaders,
  normalizeStatus,
  parseCSV,
  phoneKey,
  RESOLVED_STATUSES,
  splitRepeatLeads,
  validateLeadsForScoring,
  type ColumnMapping,
  type RawLead,
} from '@/lib/csvParser';
import {
  isSheetSyncUploadName,
  SHEET_SYNC_FILE_PREFIX,
  toGoogleSheetCsvExportUrl,
} from '@/lib/googleSheet';

export interface UploadResult {
  metrics: TrainingMetrics;
  /** False when the order comes from the simple rule rather than past results. */
  predictive: boolean;
  leadCount: number;
  warnings: string[];
}

const BATCH_SIZE = 500;
/**
 * Supabase returns at most 1,000 rows per request by default, so anything larger
 * has to be read in pages or the rest silently goes missing.
 */
const PAGE_SIZE = 1000;
/** Recent results say more about the next lead than old ones, and cost less to load. */
const MAX_HISTORY = 5000;

interface PreparedLeads {
  leads: RawLead[];
  /** Older rows for people who appear again; used as past results only. */
  repeats: RawLead[];
  warnings: string[];
}

/** Everything that can reject or clean a file, before anything is written. */
function prepareLeads(csvText: string, mapping: ColumnMapping): PreparedLeads {
  const { headers, rows } = parseCSV(csvText);
  const mapped = mapRowsToLeadsWithHeaders(headers, rows, mapping);
  if (mapped.length === 0) throw new Error('No leads found in the CSV file.');

  const { leads, repeats } = splitRepeatLeads(mapped);
  const { warnings } = validateLeadsForScoring(leads);

  const unreadableDates = countUnreadableDates(headers, rows, mapping);
  if (unreadableDates > 0) {
    warnings.push(
      `${unreadableDates} of ${rows.length} leads have no readable date, so they are treated as ` +
        'new today and may rank too high. Use a format like 15/08/2026, and check the Created At column.'
    );
  }
  if (repeats.length > 0) {
    warnings.push(
      `${repeats.length} repeat ${repeats.length === 1 ? 'enquiry was' : 'enquiries were'} merged by phone number, keeping the newest.`
    );
  }
  const noPhone = leads.filter((lead) => !phoneKey(lead.phone)).length;
  if (noPhone > 0) {
    warnings.push(
      `${noPhone} of ${leads.length} leads have no usable phone number, so they cannot be called or messaged from here.`
    );
  }
  return { leads, repeats, warnings };
}

function assertFitsPlan(incoming: number, used: number, planLimit: number): void {
  if (used + incoming <= planLimit) return;
  const format = (n: number) => n.toLocaleString('en-IN');
  throw new Error(
    `This has ${format(incoming)} leads, which would exceed your plan limit (${format(planLimit)}/month). ` +
      `You've used ${format(used)} this month. Please upgrade your plan or import fewer leads.`
  );
}

function toRawLead(lead: Lead): RawLead {
  return {
    lead_id: lead.lead_id ?? '',
    name: lead.name ?? '',
    phone: lead.phone ?? '',
    city: lead.city ?? '',
    source: lead.source ?? 'other',
    created_at: lead.created_at_lead ?? lead.created_at,
    last_contacted_at: lead.last_contacted_at,
    order_value: lead.order_value,
    num_orders: lead.num_orders,
    status: normalizeStatus(lead.status ?? ''),
  };
}

/**
 * Settled leads from the workspace's other uploads. People in `current` are left
 * out, because the list being ranked already holds their latest status.
 */
async function fetchHistory(
  workspaceId: string,
  excludeUploadIds: string[],
  current: RawLead[]
): Promise<RawLead[]> {
  const settled: RawLead[] = [];
  for (let from = 0; from < MAX_HISTORY; from += PAGE_SIZE) {
    let query = supabase
      .from('leads')
      .select('*')
      .eq('workspace_id', workspaceId)
      .in('status', RESOLVED_STATUSES);
    if (excludeUploadIds.length > 0) {
      query = query.not('upload_id', 'in', `(${excludeUploadIds.join(',')})`);
    }
    const { data, error } = await query
      .order('created_at_lead', { ascending: false })
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(`Could not load your past results: ${error.message}`);
    settled.push(...(data as Lead[]).map(toRawLead));
    if (data.length < PAGE_SIZE) break;
  }

  const seen = new Set(current.map((lead) => phoneKey(lead.phone)).filter(Boolean));
  return settled.filter((lead) => {
    const key = phoneKey(lead.phone);
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function conversionRateOf(leads: RawLead[]): number {
  // Matches the model's target exactly, so the headline rate and the thing the
  // model predicts can never drift apart.
  return leads.filter((lead) => lead.status === 'won').length / leads.length;
}

/**
 * Writes leads even if 20261222160000_production_hardening.sql has not been run
 * yet: PGRST204 means a column is missing, so the two it adds are left out. They
 * only hold extra detail. Can go once every environment has that migration.
 */
async function writeLeadRows(
  method: 'insert' | 'upsert',
  rows: Record<string, unknown>[]
): Promise<{ message: string } | null> {
  const { error } = await supabase.from('leads')[method](rows);
  if (error?.code !== 'PGRST204') return error;

  const reduced = rows.map((row) => {
    const copy = { ...row };
    delete copy.imported_status;
    delete copy.score_reason;
    return copy;
  });
  return (await supabase.from('leads')[method](reduced)).error;
}

async function insertLeadRows(rows: Record<string, unknown>[]): Promise<void> {
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const error = await writeLeadRows('insert', rows.slice(i, i + BATCH_SIZE));
    if (error) throw new Error(`Failed to save leads: ${error.message}`);
  }
}

async function scoreAndSave(
  workspaceId: string,
  fileName: string,
  { leads, repeats, warnings }: PreparedLeads,
  history: RawLead[]
): Promise<UploadResult> {
  const result = scoreLeads(leads, [...repeats, ...history]);

  const { data: upload, error: uploadError } = await supabase
    .from('uploads')
    .insert({
      workspace_id: workspaceId,
      file_name: fileName,
      row_count: leads.length,
      status: 'completed',
      // Null marks a list that is not based on past results; see isPredictive.
      model_auc: result.predictive ? result.metrics.auc : null,
      conversion_rate: conversionRateOf(leads),
    })
    .select()
    .single();

  if (uploadError || !upload) {
    throw new Error('Failed to create upload record.');
  }

  try {
    await insertLeadRows(
      result.scoredLeads.map((lead) => ({
        upload_id: upload.id,
        workspace_id: workspaceId,
        lead_id: lead.lead_id,
        name: lead.name,
        phone: lead.phone,
        city: lead.city || null,
        source: lead.source,
        created_at_lead: lead.created_at,
        last_contacted_at: lead.last_contacted_at,
        order_value: lead.order_value,
        num_orders: lead.num_orders,
        status: lead.status,
        imported_status: lead.imported_status ?? lead.status,
        snoozed_until: lead.snoozed_until ?? null,
        conversion_probability: lead.conversion_probability,
        score_0_100: lead.score_0_100,
        priority: lead.priority,
        suggested_action: lead.suggested_action,
        score_reason: lead.score_reason,
      }))
    );
  } catch (err) {
    // Otherwise the upload row survives as 'completed' with only some of its leads.
    await supabase.from('uploads').delete().eq('id', upload.id);
    throw err;
  }

  return {
    metrics: result.metrics,
    predictive: result.predictive,
    leadCount: leads.length,
    warnings: [...warnings, ...result.warnings],
  };
}

export async function processCSVUpload(
  workspaceId: string,
  fileName: string,
  csvText: string,
  mapping: ColumnMapping,
  planLimit: number
): Promise<UploadResult> {
  const prepared = prepareLeads(csvText, mapping);
  assertFitsPlan(prepared.leads.length, await getMonthlyLeadCount(workspaceId), planLimit);
  const history = await fetchHistory(workspaceId, [], prepared.leads);
  return scoreAndSave(workspaceId, fileName, prepared, history);
}

/**
 * Ranks an existing list again using the results marked since it was uploaded.
 * Only the scoring columns change.
 */
export async function rerankUpload(workspaceId: string, uploadId: string): Promise<UploadResult> {
  const leads = await fetchLeads(workspaceId, uploadId);
  if (leads.length === 0) throw new Error('This list has no leads to rank.');

  const raw = leads.map(toRawLead);
  const result = scoreLeads(raw, await fetchHistory(workspaceId, [uploadId], raw));

  // An upsert on existing ids is a bulk update. upload_id and workspace_id are
  // repeated because the row must be valid as an insert too.
  const rows = result.scoredLeads.map((scored, i) => ({
    id: leads[i].id,
    upload_id: leads[i].upload_id,
    workspace_id: leads[i].workspace_id,
    conversion_probability: scored.conversion_probability,
    score_0_100: scored.score_0_100,
    priority: scored.priority,
    suggested_action: scored.suggested_action,
    score_reason: scored.score_reason,
  }));
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const error = await writeLeadRows('upsert', rows.slice(i, i + BATCH_SIZE));
    if (error) throw new Error(`Could not update the ranking: ${error.message}`);
  }

  const { error } = await supabase
    .from('uploads')
    .update({
      model_auc: result.predictive ? result.metrics.auc : null,
      conversion_rate: conversionRateOf(raw),
    })
    .eq('id', uploadId);
  if (error) throw new Error(`Could not update the ranking: ${error.message}`);

  return {
    metrics: result.metrics,
    predictive: result.predictive,
    leadCount: leads.length,
    warnings: result.warnings,
  };
}

export async function fetchUploads(workspaceId: string): Promise<Upload[]> {
  const { data, error } = await supabase
    .from('uploads')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data as Upload[];
}

export async function fetchLeads(
  workspaceId: string,
  uploadId?: string
): Promise<Lead[]> {
  const leads: Lead[] = [];

  for (;;) {
    let query = supabase
      .from('leads')
      .select('*')
      .eq('workspace_id', workspaceId)
      .order('score_0_100', { ascending: false })
      // Many leads share a score; without a tie-break, pages could overlap.
      .order('id', { ascending: true });

    if (uploadId) {
      query = query.eq('upload_id', uploadId);
    }

    const { data, error } = await query.range(leads.length, leads.length + PAGE_SIZE - 1);
    if (error) throw error;
    leads.push(...(data as Lead[]));
    if (data.length < PAGE_SIZE) return leads;
  }
}

/** Updates outreach fields on a single lead (status / last contact / snooze). */
export async function updateLeadOutreach(
  leadId: string,
  patch: {
    status?: string | null;
    last_contacted_at?: string | null;
    snoozed_until?: string | null;
  }
): Promise<void> {
  const { error } = await supabase.from('leads').update(patch).eq('id', leadId);
  if (error) throw error;
}

export async function deleteUpload(uploadId: string): Promise<void> {
  const { error } = await supabase.from('uploads').delete().eq('id', uploadId);
  if (error) throw error;
}

/**
 * Carries calls, results and snoozes over to the re-imported Sheet, matched by
 * phone number. A status edited in the Sheet since the last sync wins; otherwise
 * the one set in the app does.
 */
export function mergeOutreach(incoming: RawLead[], previous: Lead[]): RawLead[] {
  const byPhone = new Map<string, Lead>();
  for (const lead of previous) {
    const key = phoneKey(lead.phone);
    if (key) byPhone.set(key, lead);
  }

  return incoming.map((lead) => {
    const before = byPhone.get(phoneKey(lead.phone) ?? '');
    if (!before) return lead;

    const contacted = [lead.last_contacted_at, before.last_contacted_at]
      .filter((value): value is string => Boolean(value))
      .sort((a, b) => Date.parse(a) - Date.parse(b));
    // Rows synced before imported_status existed: trust the app only if it was used.
    const usedInApp = Boolean(before.last_contacted_at || before.snoozed_until);
    const sheetUnchanged =
      before.imported_status == null ? usedInApp : before.imported_status === lead.status;

    return {
      ...lead,
      imported_status: lead.status,
      status: sheetUnchanged ? before.status ?? lead.status : lead.status,
      last_contacted_at: contacted[contacted.length - 1] ?? null,
      snoozed_until: sheetUnchanged ? before.snoozed_until : null,
    };
  });
}

/**
 * Swaps the previous Sheet sync for new rows. Everything that can reject the new
 * Sheet is checked before the old list is deleted, and the old list is put back
 * if saving fails, so a sync never costs the user their call list.
 */
export async function replaceSheetSyncUpload(
  workspaceId: string,
  csvText: string,
  mapping: ColumnMapping,
  planLimit: number
): Promise<UploadResult> {
  const prepared = prepareLeads(csvText, mapping);

  const previous = (await fetchUploads(workspaceId)).filter((u) => isSheetSyncUploadName(u.file_name));
  const previousIds = previous.map((upload) => upload.id);
  // The rows about to be replaced free up their share of the plan limit.
  assertFitsPlan(
    prepared.leads.length,
    await getMonthlyLeadCount(workspaceId, previousIds),
    planLimit
  );

  const previousLeads: Lead[] = [];
  for (const id of previousIds) previousLeads.push(...(await fetchLeads(workspaceId, id)));
  prepared.leads = mergeOutreach(prepared.leads, previousLeads);
  const history = await fetchHistory(workspaceId, previousIds, prepared.leads);

  for (const id of previousIds) await deleteUpload(id);

  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
  try {
    return await scoreAndSave(
      workspaceId,
      `${SHEET_SYNC_FILE_PREFIX} ${stamp}.csv`,
      prepared,
      history
    );
  } catch (err) {
    const { error } = await supabase.from('uploads').insert(previous);
    if (!error) await insertLeadRows(previousLeads.map((lead) => ({ ...lead })));
    throw err;
  }
}

export async function fetchSheetCsvViaProxy(exportUrl: string): Promise<string> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) {
    throw new Error('Please sign in again to sync your Sheet.');
  }

  const base = import.meta.env.VITE_SUPABASE_URL;
  const res = await fetch(`${base}/functions/v1/fetch-sheet-csv`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
      Apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({ export_url: exportUrl }),
  });

  const body = (await res.json().catch(() => ({}))) as { csv_text?: string; error?: string };
  if (!res.ok) {
    throw new Error(body.error || `Sheet download failed (${res.status})`);
  }
  if (!body.csv_text?.trim()) {
    throw new Error('Sheet download returned no data.');
  }
  return body.csv_text;
}

export async function saveWorkspaceSheetConnection(
  workspaceId: string,
  args: {
    sheet_url: string;
    sheet_mapping: ColumnMapping;
    sheet_sync_enabled: boolean;
  }
): Promise<void> {
  const { error } = await supabase
    .from('workspaces')
    .update({
      sheet_url: args.sheet_url,
      sheet_mapping: args.sheet_mapping,
      sheet_sync_enabled: args.sheet_sync_enabled,
      sheet_last_error: null,
    })
    .eq('id', workspaceId);

  if (error) throw new Error(`Could not save Sheet connection: ${error.message}`);
}

export async function clearWorkspaceSheetConnection(workspaceId: string): Promise<void> {
  const { error } = await supabase
    .from('workspaces')
    .update({
      sheet_url: null,
      sheet_mapping: null,
      sheet_sync_enabled: false,
      sheet_last_error: null,
    })
    .eq('id', workspaceId);

  if (error) throw new Error(`Could not disconnect Sheet: ${error.message}`);
}

export async function markSheetSyncResult(
  workspaceId: string,
  result: { ok: true } | { ok: false; error: string }
): Promise<void> {
  const { error } = await supabase
    .from('workspaces')
    .update(
      result.ok
        ? { sheet_last_synced_at: new Date().toISOString(), sheet_last_error: null }
        : { sheet_last_error: result.error.slice(0, 500) }
    )
    .eq('id', workspaceId);

  if (error) {
    // Non-fatal for the caller — sync itself already finished or failed.
    console.error('Could not update sheet sync metadata', error.message);
  }
}

/**
 * Downloads the connected Sheet, replaces the previous sync upload, and re-scores.
 * Requires a saved column mapping on the workspace.
 */
export async function syncWorkspaceGoogleSheet(
  workspaceId: string,
  sheetUrl: string,
  mapping: ColumnMapping,
  planLimit: number
): Promise<UploadResult> {
  try {
    const csvText = await fetchSheetCsvViaProxy(toGoogleSheetCsvExportUrl(sheetUrl));
    const result = await replaceSheetSyncUpload(workspaceId, csvText, mapping, planLimit);
    await markSheetSyncResult(workspaceId, { ok: true });
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Sheet sync failed';
    await markSheetSyncResult(workspaceId, { ok: false, error: message });
    throw err;
  }
}

export function exportLeadsToCSV(leads: Lead[]): string {
  const headers = [
    'name',
    'phone',
    'city',
    'source',
    'order_value',
    'num_orders',
    'status',
    'score_0_100',
    'priority',
    'suggested_action',
    'score_reason',
    'conversion_probability',
  ];

  const escapeVal = (v: unknown): string => {
    let s = String(v ?? '');
    // Excel runs a cell that starts like a formula. Phone numbers such as +91…
    // also start with a sign, so those are left alone.
    if (/^[=@]|^[+-](?!\d)/.test(s)) s = `'${s}`;
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const rows = leads.map((l) =>
    [
      escapeVal(l.name),
      escapeVal(l.phone),
      escapeVal(l.city),
      escapeVal(l.source),
      escapeVal(l.order_value),
      escapeVal(l.num_orders),
      escapeVal(l.status),
      escapeVal(l.score_0_100),
      escapeVal(l.priority),
      escapeVal(l.suggested_action),
      escapeVal(l.score_reason),
      escapeVal(l.conversion_probability?.toFixed(4)),
    ].join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}

export function downloadCSV(csv: string, fileName: string) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Deliberately mirrors enforce_monthly_lead_limit: it counts `leads` rows from
 * date_trunc('month', now()), which is UTC. Building the boundary in local time
 * would shift it by the browser's offset — 5.5 hours in IST — so the quota
 * shown and the quota enforced would disagree around month end. Summing
 * uploads.row_count instead of counting rows had the same problem: it counts
 * what a file claimed rather than what was stored.
 */
export async function getMonthlyLeadCount(
  workspaceId: string,
  excludeUploadIds: string[] = []
): Promise<number> {
  const now = new Date();
  const startOfMonthUTC = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

  // head + exact: the count comes back without transferring any rows, and
  // idx_leads_workspace_created makes it an index scan.
  let query = supabase
    .from('leads')
    .select('*', { count: 'exact', head: true })
    .eq('workspace_id', workspaceId)
    .gte('created_at', startOfMonthUTC.toISOString());

  if (excludeUploadIds.length > 0) {
    query = query.not('upload_id', 'in', `(${excludeUploadIds.join(',')})`);
  }

  const { count, error } = await query;

  if (error) {
    throw new Error(`Could not check your monthly usage: ${error.message}`);
  }
  return count ?? 0;
}


