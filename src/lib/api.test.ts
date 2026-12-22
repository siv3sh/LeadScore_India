import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Lead } from '@/types';
import { guessColumnMapping, parseCSV } from './csvParser';
import { CSV_HEADER, csvWithStatuses } from './testFixtures';

type Row = Record<string, unknown>;

/** An in-memory stand-in for the two tables, so tests assert on what is stored. */
const db = vi.hoisted(() => ({
  tables: { uploads: [], leads: [] } as Record<string, Row[]>,
  /** Message to fail the next N lead inserts with. */
  failLeadInserts: { count: 0, message: '' },
  /** Whether the columns from the hardening migration exist. */
  migrated: true,
  writes: [] as string[],
  nextId: 1,
}));

vi.mock('@/lib/supabase', () => {
  function from(table: string) {
    const filters: ((row: Row) => boolean)[] = [];
    let action: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select';
    let payload: Row[] = [];
    let countOnly = false;
    let window: [number, number] = [0, 999];

    function run(): { data: Row[] | null; count?: number; error: { message: string; code?: string } | null } {
      const rows = db.tables[table];
      const matches = rows.filter((row) => filters.every((keep) => keep(row)));
      if (action !== 'select') db.writes.push(`${action} ${table}`);
      if (!db.migrated && payload.some((row) => 'score_reason' in row || 'imported_status' in row)) {
        return { data: null, error: { code: 'PGRST204', message: 'column not found' } };
      }
      switch (action) {
        case 'select':
          return countOnly
            ? { data: null, count: matches.length, error: null }
            : { data: matches.slice(window[0], Math.min(window[1], window[0] + 999) + 1), error: null };
        case 'insert': {
          if (table === 'leads' && db.failLeadInserts.count > 0) {
            db.failLeadInserts.count--;
            return { data: null, error: { message: db.failLeadInserts.message } };
          }
          const created = payload.map((row) => ({
            id: `id_${db.nextId++}`,
            created_at: new Date().toISOString(),
            ...row,
          }));
          rows.push(...created);
          return { data: created, error: null };
        }
        case 'upsert':
          for (const row of payload) Object.assign(rows.find((r) => r.id === row.id)!, row);
          return { data: null, error: null };
        case 'update':
          for (const row of matches) Object.assign(row, payload[0]);
          return { data: null, error: null };
        case 'delete':
          db.tables[table] = rows.filter((row) => !matches.includes(row));
          if (table === 'uploads') {
            const ids = matches.map((row) => row.id);
            db.tables.leads = db.tables.leads.filter((row) => !ids.includes(row.upload_id));
          }
          return { data: null, error: null };
      }
    }

    const write = (kind: typeof action) => (rows: Row | Row[] = []) => {
      action = kind;
      payload = [rows].flat();
      return query;
    };
    const query = {
      select: (_columns?: string, options?: { head?: boolean }) => {
        countOnly = Boolean(options?.head);
        return query;
      },
      insert: write('insert'),
      upsert: write('upsert'),
      update: write('update'),
      delete: write('delete'),
      eq: (column: string, value: unknown) => (filters.push((r) => r[column] === value), query),
      in: (column: string, values: unknown[]) => (filters.push((r) => values.includes(r[column])), query),
      gte: (column: string, value: string) => (filters.push((r) => String(r[column]) >= value), query),
      not: (column: string, _operator: string, list: string) => {
        const values = list.slice(1, -1).split(',');
        filters.push((r) => !values.includes(String(r[column])));
        return query;
      },
      order: () => query,
      range: (start: number, end: number) => ((window = [start, end]), query),
      single: async () => {
        const { data, error } = run();
        return { data: data?.[0] ?? null, error };
      },
      then: (resolve: (value: ReturnType<typeof run>) => unknown) => resolve(run()),
    };
    return query;
  }
  return { supabase: { from } };
});

const {
  exportLeadsToCSV,
  fetchLeads,
  getMonthlyLeadCount,
  mergeOutreach,
  processCSVUpload,
  replaceSheetSyncUpload,
  rerankUpload,
} = await import('./api');

const MAPPING = guessColumnMapping(parseCSV(CSV_HEADER).headers);
const upload = (statuses: string[], limit = 1000) =>
  processCSVUpload('ws_1', 'leads.csv', csvWithStatuses(statuses), MAPPING, limit);
const syncSheet = (csv: string, limit = 1000) => replaceSheetSyncUpload('ws_1', csv, MAPPING, limit);

function sheet(rows: [phone: string, source: string, status: string][]): string {
  return [
    CSV_HEADER,
    ...rows.map(([phone, source, status], i) =>
      [`S${i}`, `Person ${i}`, phone, '', source, '2026-09-10', '', 0, 0, status].join(',')
    ),
  ].join('\n');
}

beforeEach(() => {
  db.tables = { uploads: [], leads: [] };
  db.failLeadInserts = { count: 0, message: '' };
  db.writes = [];
  db.migrated = true;
});

describe('processCSVUpload', () => {
  it('stores the upload and every lead', async () => {
    const result = await upload(['won', 'lost', 'won', 'no_response', 'lost']);
    expect(result.leadCount).toBe(5);
    expect(db.tables.uploads).toMatchObject([
      { workspace_id: 'ws_1', file_name: 'leads.csv', row_count: 5, status: 'completed' },
    ]);
    expect(db.tables.leads).toHaveLength(5);
  });

  it('writes nothing for a headers-only file', async () => {
    await expect(upload([])).rejects.toThrow('No leads found');
    expect(db.writes).toEqual([]);
  });

  it('writes nothing when the file does not fit the plan', async () => {
    await expect(upload(['won', 'lost', 'new'], 2)).rejects.toThrow('exceed your plan limit');
    expect(db.writes).toEqual([]);
  });

  it('removes the upload when saving leads fails', async () => {
    db.failLeadInserts = { count: 1, message: 'boom' };
    await expect(upload(['won', 'lost'])).rejects.toThrow('Failed to save leads: boom');
    expect(db.tables.uploads).toEqual([]);
  });

  it('saves large files in batches of 500', async () => {
    await upload(Array.from({ length: 1001 }, (_, i) => (i % 3 === 0 ? 'won' : 'lost')), 5000);
    expect(db.writes.filter((w) => w === 'insert leads')).toHaveLength(3);
    expect(await fetchLeads('ws_1')).toHaveLength(1001);
  });

  it('ranks a file with no results, without claiming a prediction', async () => {
    const result = await upload(['new', 'lost', 'new']);
    expect(result.predictive).toBe(false);
    expect(result.warnings.join(' ')).toContain('lead source and age');
    expect(db.tables.uploads[0].model_auc).toBeNull();
  });

  it('counts a repeat enquiry once and says so', async () => {
    const csv = sheet([
      ['+91 98765 43210', 'fb', 'lost'],
      ['09876543210', 'referral', 'new'],
      ['9876500000', 'fb', 'new'],
    ]);
    const result = await processCSVUpload('ws_1', 'a.csv', csv, MAPPING, 2);
    expect(db.tables.leads.map((l) => l.status)).toEqual(['new', 'new']);
    expect(result.warnings.join(' ')).toContain('1 repeat enquiry was merged');
  });
});

describe('learning from earlier uploads', () => {
  it('ranks fresh leads by what converted before', async () => {
    // The opposite of the built-in rule: here Facebook works and referrals do not.
    const past = Array.from({ length: 60 }, (_, i): [string, string, string] => [
      String(9000000000 + i),
      i % 2 ? 'fb' : 'referral',
      i % 2 && i % 10 !== 1 ? 'won' : 'lost',
    ]);
    await processCSVUpload('ws_1', 'past.csv', sheet(past), MAPPING, 1000);
    const result = await processCSVUpload(
      'ws_1',
      'fresh.csv',
      sheet([
        ['8000000001', 'referral', 'new'],
        ['8000000002', 'fb', 'new'],
      ]),
      MAPPING,
      1000
    );

    const [referral, facebook] = db.tables.leads.slice(-2);
    expect(result.predictive).toBe(true);
    expect(Number(facebook.score_0_100)).toBeGreaterThan(Number(referral.score_0_100));
    expect(facebook.priority).toBe('high');
    expect(facebook.score_reason).toContain('24 of 30 past Facebook leads converted');
  });
});

describe('rerankUpload', () => {
  it('learns from results marked in the app and changes only the ranking', async () => {
    await upload(Array.from({ length: 40 }, () => 'new'));
    for (const lead of db.tables.leads.slice(0, 30)) {
      lead.status = lead.source === 'fb' ? 'won' : 'lost';
      lead.last_contacted_at = '2026-09-20T00:00:00.000Z';
    }
    const before = db.tables.leads.map((l) => ({ ...l }));

    const result = await rerankUpload('ws_1', String(db.tables.uploads[0].id));

    expect(result.predictive).toBe(true);
    const open = db.tables.leads.slice(30);
    const best = open.reduce((a, b) => (Number(a.score_0_100) >= Number(b.score_0_100) ? a : b));
    expect(best.source).toBe('fb');
    db.tables.leads.forEach((lead, i) => {
      expect(lead).toMatchObject({
        name: before[i].name,
        status: before[i].status,
        last_contacted_at: before[i].last_contacted_at,
      });
    });
  });
});

describe('replaceSheetSyncUpload', () => {
  const FIRST = sheet([
    ['9000000001', 'fb', 'new'],
    ['9000000002', 'fb', 'new'],
    ['9000000003', 'fb', 'new'],
  ]);

  it('keeps calls, results and snoozes made in the app', async () => {
    await syncSheet(FIRST);
    const [called, snoozed] = db.tables.leads;
    Object.assign(called, { status: 'won', last_contacted_at: '2026-09-20T00:00:00.000Z' });
    Object.assign(snoozed, { snoozed_until: '2099-01-01T00:00:00.000Z' });

    // Twice, because the second sync has to survive the first one's bookkeeping.
    await syncSheet(FIRST);
    await syncSheet(FIRST);

    expect(db.tables.uploads).toHaveLength(1);
    expect(db.tables.leads).toMatchObject([
      { status: 'won', last_contacted_at: '2026-09-20T00:00:00.000Z' },
      { status: 'new', snoozed_until: '2099-01-01T00:00:00.000Z' },
      { status: 'new', snoozed_until: null },
    ]);
  });

  it('lets a status edited in the Sheet win', async () => {
    await syncSheet(FIRST);
    db.tables.leads[0].status = 'contacted';
    await syncSheet(FIRST.replace(/new$/m, 'lost'));
    expect(db.tables.leads[0].status).toBe('lost');
  });

  it('replaces only the earlier sync, without counting it against the plan', async () => {
    await upload(['won', 'lost']);
    await syncSheet(FIRST, 5);
    await syncSheet(FIRST, 5);
    expect(await getMonthlyLeadCount('ws_1')).toBe(5);
  });

  it.each([
    ['does not fit the plan', FIRST, 2, 'exceed your plan limit'],
    ['is empty', CSV_HEADER, 1000, 'No leads found'],
  ])('leaves the current list alone when the new Sheet %s', async (_name, csv, limit, message) => {
    await syncSheet(FIRST);
    db.writes = [];
    await expect(syncSheet(csv, limit)).rejects.toThrow(message);
    expect(db.writes).toEqual([]);
  });

  it('puts the old list back when saving the new one fails', async () => {
    await syncSheet(FIRST);
    db.tables.leads[0].status = 'won';
    const before = db.tables.leads.map((l) => [l.id, l.status]);
    db.failLeadInserts = { count: 1, message: 'offline' };

    await expect(syncSheet(FIRST)).rejects.toThrow('offline');
    expect(db.tables.leads.map((l) => [l.id, l.status])).toEqual(before);
    expect(db.tables.uploads).toHaveLength(1);
  });

  it('trusts the Sheet for untouched leads synced before statuses were tracked', () => {
    const [incoming] = [{ phone: '9000000001', status: 'lost', last_contacted_at: null }] as never[];
    const old = { phone: '9000000001', status: 'new', imported_status: null } as Lead;
    expect(mergeOutreach([incoming], [old])[0].status).toBe('lost');
  });
});

describe('exportLeadsToCSV', () => {
  it('stops a name running as an Excel formula, but leaves phone numbers alone', () => {
    const csv = exportLeadsToCSV([{ name: '=HYPERLINK("x")', phone: '+919876543210' } as Lead]);
    expect(csv).toContain(`"'=HYPERLINK(""x"")",+919876543210`);
  });
});

describe('before the hardening migration has been run', () => {
  it('still imports, re-ranks and syncs', async () => {
    db.migrated = false;
    await syncSheet(csvWithStatuses(['won', 'lost', 'new']));
    Object.assign(db.tables.leads[2], {
      status: 'won',
      last_contacted_at: '2026-09-20T00:00:00.000Z',
    });
    await rerankUpload('ws_1', String(db.tables.uploads[0].id));
    await syncSheet(csvWithStatuses(['won', 'lost', 'new']));
    expect(db.tables.leads.map((l) => l.status)).toEqual(['won', 'lost', 'won']);
  });
});
