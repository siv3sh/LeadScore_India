import { beforeEach, describe, expect, it, vi } from 'vitest';
import { guessColumnMapping, parseCSV } from './csvParser';
import { CSV_HEADER, csvWithStatuses } from './testFixtures';

/**
 * The Supabase client is replaced wholesale so these tests can assert on *when*
 * the write layer is reached, not just on what it is given. vi.hoisted is needed
 * because vi.mock is hoisted above the module body, so the spy has to exist
 * before this file's own declarations run.
 */
const { fromMock } = vi.hoisted(() => ({ fromMock: vi.fn() }));

vi.mock('@/lib/supabase', () => ({ supabase: { from: fromMock } }));

const { fetchLeads, processCSVUpload, replaceSheetSyncUpload } = await import('./api');

const MAPPING = guessColumnMapping(parseCSV(CSV_HEADER).headers);
const UPLOAD_ID = 'up_1';

interface Behaviour {
  /** Result of `from('uploads').insert(...).select().single()`. */
  uploadInsert?: { data: unknown; error: { message: string } | null };
  /** Error returned by `from('leads').insert(batch)`. */
  leadsInsertError?: { message: string } | null;
}

function installSupabaseMock(behaviour: Behaviour = {}) {
  const calls = {
    uploadsInsert: vi.fn(),
    uploadsDelete: vi.fn(),
    leadsInsert: vi.fn(),
  };

  fromMock.mockImplementation((table: string) => {
    if (table === 'uploads') {
      return {
        insert: (payload: unknown) => {
          calls.uploadsInsert(payload);
          return {
            select: () => ({
              single: async () =>
                behaviour.uploadInsert ?? { data: { id: UPLOAD_ID }, error: null },
            }),
          };
        },
        delete: () => ({
          eq: async (column: string, value: unknown) => {
            calls.uploadsDelete({ [column]: value });
            return { error: null };
          },
        }),
      };
    }

    if (table === 'leads') {
      return {
        insert: async (batch: unknown[]) => {
          calls.leadsInsert(batch);
          return { error: behaviour.leadsInsertError ?? null };
        },
      };
    }

    // Surfaces mock drift rather than returning undefined and failing obscurely.
    throw new Error(`Unexpected table in test: ${table}`);
  });

  return calls;
}

beforeEach(() => {
  fromMock.mockReset();
});

describe('processCSVUpload rejects before touching the database', () => {
  // The upload row is what getMonthlyLeadCount and the enforce_monthly_lead_limit
  // trigger both count against the plan. Creating one for a file that cannot be
  // scored charges the customer's quota for nothing, which is the bug this guards.
  it('never writes anything for a headers-only file', async () => {
    const calls = installSupabaseMock();

    await expect(
      processCSVUpload('ws_1', 'template.csv', csvWithStatuses([]), MAPPING)
    ).rejects.toThrow('No leads found in the CSV file.');

    expect(fromMock).not.toHaveBeenCalled();
    expect(calls.uploadsInsert).not.toHaveBeenCalled();
  });

  // Positive control. Without this, the test above would still pass if the
  // mock were wired up wrongly and the write layer were unreachable in every case.
  it('does reach the write layer for a file it can score', async () => {
    const calls = installSupabaseMock();

    const result = await processCSVUpload(
      'ws_1',
      'good.csv',
      csvWithStatuses(['won', 'lost', 'won', 'no_response', 'lost']),
      MAPPING
    );

    expect(calls.uploadsInsert).toHaveBeenCalledTimes(1);
    expect(calls.leadsInsert).toHaveBeenCalledTimes(1);
    expect(result.leadCount).toBe(5);
    expect(calls.uploadsInsert.mock.calls[0][0]).toMatchObject({
      workspace_id: 'ws_1',
      file_name: 'good.csv',
      row_count: 5,
      status: 'completed',
    });
  });
});

describe('processCSVUpload write failures', () => {
  it('does not attempt to save leads when the upload row cannot be created', async () => {
    const calls = installSupabaseMock({
      uploadInsert: { data: null, error: { message: 'permission denied' } },
    });

    await expect(
      processCSVUpload('ws_1', 'good.csv', csvWithStatuses(['won', 'lost']), MAPPING)
    ).rejects.toThrow('Failed to create upload record.');

    expect(calls.leadsInsert).not.toHaveBeenCalled();
  });

  // Otherwise the upload row survives as 'completed' carrying a row_count that
  // keeps being charged against the monthly limit for leads that were never saved.
  it('deletes the upload row when saving leads fails', async () => {
    const calls = installSupabaseMock({ leadsInsertError: { message: 'boom' } });

    await expect(
      processCSVUpload('ws_1', 'good.csv', csvWithStatuses(['won', 'lost']), MAPPING)
    ).rejects.toThrow('Failed to save leads: boom');

    expect(calls.uploadsDelete).toHaveBeenCalledWith({ id: UPLOAD_ID });
  });
});

describe('processCSVUpload batching', () => {
  it('splits large files into batches of 500', async () => {
    const calls = installSupabaseMock();
    const statuses = Array.from({ length: 1001 }, (_, i) => (i % 3 === 0 ? 'won' : 'lost'));

    const result = await processCSVUpload('ws_1', 'big.csv', csvWithStatuses(statuses), MAPPING);

    expect(result.leadCount).toBe(1001);
    expect(calls.leadsInsert).toHaveBeenCalledTimes(3);
    expect(calls.leadsInsert.mock.calls.map(([batch]) => batch.length)).toEqual([500, 500, 1]);
  });
});

describe('processCSVUpload with no converted leads', () => {
  it('still saves a ranked list and says what it is based on', async () => {
    const calls = installSupabaseMock();
    const result = await processCSVUpload(
      'ws_1',
      'open-enquiries.csv',
      csvWithStatuses(['new', 'lost', 'new']),
      MAPPING
    );
    expect(calls.leadsInsert).toHaveBeenCalledTimes(1);
    expect(result.metrics.trainSize).toBe(0);
    expect(result.warnings.join(' ')).toContain('lead source and age');
  });
});

describe('fetchLeads', () => {
  it('reads past the 1,000-row response limit', async () => {
    const stored = Array.from({ length: 2300 }, (_, i) => ({ id: String(i) }));
    const query = {
      select: () => query,
      eq: () => query,
      order: () => query,
      range: async (from: number, to: number) => ({ data: stored.slice(from, to + 1), error: null }),
    };
    fromMock.mockReturnValue(query);
    expect(await fetchLeads('ws_1', UPLOAD_ID)).toEqual(stored);
  });
});

describe('replaceSheetSyncUpload', () => {
  /** One earlier sync ("old") plus a manual upload; `usedByOthers` excludes "old". */
  function installSyncMock(usedByOthers: number) {
    const events: string[] = [];
    const excluded = vi.fn();
    fromMock.mockImplementation((table: string) => {
      if (table === 'uploads') {
        return {
          select: () => ({
            eq: async () => ({
              data: [
                { id: 'old', file_name: 'google-sheet-sync 2026-09-01.csv' },
                { id: 'manual', file_name: 'leads.csv' },
              ],
              error: null,
            }),
          }),
          delete: () => ({
            eq: async (_column: string, id: string) => {
              events.push(`delete ${id}`);
              return { error: null };
            },
          }),
          insert: () => ({
            select: () => ({
              single: async () => {
                events.push('insert');
                return { data: { id: UPLOAD_ID }, error: null };
              },
            }),
          }),
        };
      }
      const count = {
        eq: () => count,
        gte: () => count,
        not: async (...args: unknown[]) => {
          excluded(...args);
          return { count: usedByOthers, error: null };
        },
      };
      return { select: () => count, insert: async () => ({ error: null }) };
    });
    return { events, excluded };
  }

  it('keeps the current list when the new Sheet does not fit the plan', async () => {
    const { events } = installSyncMock(99);
    await expect(
      replaceSheetSyncUpload('ws_1', csvWithStatuses(['won', 'lost']), MAPPING, 100)
    ).rejects.toThrow('exceed your plan limit');
    expect(events).toEqual([]);
  });

  it('keeps the current list when the new Sheet is empty', async () => {
    const { events } = installSyncMock(0);
    await expect(
      replaceSheetSyncUpload('ws_1', csvWithStatuses([]), MAPPING, 100)
    ).rejects.toThrow('no lead rows yet');
    expect(events).toEqual([]);
  });

  it('replaces only the earlier sync, without counting it against the plan', async () => {
    const { events, excluded } = installSyncMock(98);
    await replaceSheetSyncUpload('ws_1', csvWithStatuses(['won', 'lost']), MAPPING, 100);
    expect(excluded).toHaveBeenCalledWith('upload_id', 'in', '(old)');
    expect(events).toEqual(['delete old', 'insert']);
  });
});
