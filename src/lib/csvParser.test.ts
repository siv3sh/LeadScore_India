import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  countUnreadableDates,
  splitRepeatLeads,
  RESOLVED_STATUSES,
  SOURCES,
  generateSampleCSV,
  generateTemplateCSV,
  guessColumnMapping,
  mapRowsToLeadsWithHeaders,
  normalizeSource,
  normalizeStatus,
  parseCSV,
  summarizeStatuses,
  validateLeadsForScoring,
  type ColumnMapping,
  type RawLead,
} from './csvParser';
import { formatSource } from './display';
import { engineerFeatures } from './ml';
import { BASE_TIME, makeLead } from './testFixtures';

const TEMPLATE_HEADERS = [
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
];

describe('parseCSV', () => {
  it('lowercases and trims headers so mapping is case-insensitive', () => {
    const { headers } = parseCSV('  Name , PHONE ,Status\nA,1,won');
    expect(headers).toEqual(['name', 'phone', 'status']);
  });

  it('keeps commas inside quoted fields', () => {
    const { rows } = parseCSV('name,phone,status\n"Sharma, Aarav",9876543210,won');
    expect(rows[0]).toEqual(['Sharma, Aarav', '9876543210', 'won']);
  });

  it('unescapes doubled quotes', () => {
    const { rows } = parseCSV('name,note\nRiya,"She said ""yes"" twice"');
    expect(rows[0][1]).toBe('She said "yes" twice');
  });

  it('handles CRLF line endings from Excel exports', () => {
    const { headers, rows } = parseCSV('name,status\r\nRiya,won\r\nAarav,lost');
    expect(headers).toEqual(['name', 'status']);
    expect(rows).toHaveLength(2);
  });

  it('skips blank lines rather than emitting empty leads', () => {
    const { rows } = parseCSV('name,status\nRiya,won\n\n   \nAarav,lost\n');
    expect(rows).toHaveLength(2);
  });

  it('throws on an empty file', () => {
    expect(() => parseCSV('')).toThrow('CSV file is empty');
    expect(() => parseCSV('   \n  ')).toThrow('CSV file is empty');
  });

  // The downloaded template is headers-only; the upload step relies on this
  // producing zero rows rather than throwing.
  it('returns no rows for a header-only file', () => {
    const { headers, rows } = parseCSV('name,phone,status');
    expect(headers).toHaveLength(3);
    expect(rows).toHaveLength(0);
  });
});

describe('normalizeStatus', () => {
  // RESOLVED_STATUSES are underscored, so a CRM exporting "No Response" has to
  // normalise to a trainable outcome instead of looking like an open stage.
  it('maps every realistic spelling of no_response onto one value', () => {
    for (const spelling of [
      'No Response',
      'no-response',
      ' NO_RESPONSE ',
      'no response',
      'No-Response',
      'NO   RESPONSE',
      'no_response',
    ]) {
      expect(normalizeStatus(spelling)).toBe('no_response');
    }
  });

  it('collapses separators to underscores', () => {
    expect(normalizeStatus('Follow-Up')).toBe('follow_up');
    expect(normalizeStatus('follow   up')).toBe('follow_up');
    expect(normalizeStatus('Site - Visit')).toBe('site_visit');
  });

  it('lowercases and trims', () => {
    expect(normalizeStatus('  WON  ')).toBe('won');
    expect(normalizeStatus('Lost')).toBe('lost');
  });

  it('reads the words people really write for an outcome', () => {
    for (const word of ['Closed Won', 'Purchased', 'BOOKED', 'sold']) expect(normalizeStatus(word)).toBe('won');
    for (const word of ['Not Interested', 'Closed Lost']) expect(normalizeStatus(word)).toBe('lost');
    for (const word of ['RNR', 'Not reachable', 'no reply']) expect(normalizeStatus(word)).toBe('no_response');
  });

  it('treats a blank status as unknown', () => {
    expect(normalizeStatus('')).toBe('unknown');
    expect(normalizeStatus('   ')).toBe('unknown');
  });
});

describe('guessColumnMapping', () => {
  it('maps every column of our own template', () => {
    const mapping = guessColumnMapping(TEMPLATE_HEADERS);
    expect(mapping).toEqual({
      lead_id: 'lead_id',
      name: 'name',
      phone: 'phone',
      city: 'city',
      source: 'source',
      created_at: 'created_at',
      last_contacted_at: 'last_contacted_at',
      order_value: 'order_value',
      num_orders: 'num_orders',
      status: 'status',
    });
  });

  it('recognises common CRM aliases', () => {
    const mapping = guessColumnMapping([
      'customer',
      'mobile',
      'channel',
      'town',
      'lead_date',
      'revenue',
      'purchases',
      'outcome',
    ]);
    expect(mapping.name).toBe('customer');
    expect(mapping.phone).toBe('mobile');
    expect(mapping.source).toBe('channel');
    expect(mapping.city).toBe('town');
    expect(mapping.created_at).toBe('lead_date');
    expect(mapping.order_value).toBe('revenue');
    expect(mapping.num_orders).toBe('purchases');
    expect(mapping.status).toBe('outcome');
  });

  it('falls back to the first two columns for name and phone', () => {
    const mapping = guessColumnMapping(['col_a', 'col_b', 'col_c']);
    expect(mapping.name).toBe('col_a');
    expect(mapping.phone).toBe('col_b');
  });

  it('leaves last_contacted_at unmapped when the file has no such column', () => {
    expect(guessColumnMapping(['name', 'phone', 'status']).last_contacted_at).toBeUndefined();
  });

});

describe('guessColumnMapping with decoy columns to the left', () => {
  it('prefers "lead source" over "lead origin"', () => {
    expect(guessColumnMapping(['name', 'phone', 'lead origin', 'lead source']).source).toBe(
      'lead source'
    );
  });

  it('does not take "updates" for a date column', () => {
    expect(guessColumnMapping(['name', 'phone', 'updates', 'created_at']).created_at).toBe(
      'created_at'
    );
  });

  it('does not find "id" inside other words', () => {
    expect(guessColumnMapping(['valid_email', 'paid', 'name', 'phone']).lead_id).toBeUndefined();
  });

  it('prefers "order_value" over "discount_amount"', () => {
    expect(
      guessColumnMapping(['name', 'phone', 'discount_amount', 'order_value']).order_value
    ).toBe('order_value');
  });
});

describe('a typical Indian enquiry sheet', () => {
  const csv = [
    'Customer Name,Paid,Mobile Number,Lead Source,Enquiry Date,Status',
    'Nimisha,No,9876543210,Instagram,15/08/2026,Converted',
    'Tony,No,9876543211,Walk-in,05/08/2026,Not Converted',
    'Hiba,No,9876543212,Facebook Ads,5-8-26 6:30 PM,No Answer',
  ].join('\n');

  function load(text: string) {
    const { headers, rows } = parseCSV(text);
    const mapping = guessColumnMapping(headers);
    return { headers, rows, mapping, leads: mapRowsToLeadsWithHeaders(headers, rows, mapping) };
  }

  function localDate(iso: string): string {
    const d = new Date(iso);
    return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()} ${d.getHours()}:${d.getMinutes()}`;
  }

  it('reads day-first dates, everyday source names and everyday outcomes', () => {
    const { leads } = load(csv);
    expect(leads.map((l) => localDate(l.created_at))).toEqual([
      '15/8/2026 0:0',
      '5/8/2026 0:0',
      '5/8/2026 18:30',
    ]);
    expect(leads.map((l) => l.source)).toEqual(['ig', 'walkin', 'fb']);
    expect(leads.map((l) => l.status)).toEqual(['won', 'lost', 'no_response']);
    expect(validateLeadsForScoring(leads).warnings).toEqual([]);
  });

  it('reads a column month-first only when a value proves it', () => {
    const { leads } = load('name,phone,date\nA,1,08/05/2026\nB,2,08/25/2026');
    expect(leads.map((l) => localDate(l.created_at))).toEqual(['5/8/2026 0:0', '25/8/2026 0:0']);
  });

  it('counts blank, impossible and unmapped dates', () => {
    const some = load('name,phone,date\nA,1,15/08/2026\nB,2,31/02/2026\nC,3,\nD,4,soon');
    expect(countUnreadableDates(some.headers, some.rows, some.mapping)).toBe(3);
    const none = load('name,phone\nA,1\nB,2');
    expect(countUnreadableDates(none.headers, none.rows, none.mapping)).toBe(2);
  });
});

describe('mapRowsToLeadsWithHeaders', () => {
  const mapping = guessColumnMapping(TEMPLATE_HEADERS);

  function mapOne(row: string[]): RawLead {
    return mapRowsToLeadsWithHeaders(TEMPLATE_HEADERS, [row], mapping)[0];
  }

  it('maps a well-formed row', () => {
    const result = mapOne([
      'L7',
      'Riya Das',
      '+91 98765 43210',
      'Kochi',
      'Referral',
      '2026-09-01',
      '2026-09-10',
      '1299.50',
      '2',
      'Won',
    ]);
    expect(result).toEqual({
      note: '',
      lead_id: 'L7',
      name: 'Riya Das',
      phone: '+91 98765 43210',
      city: 'Kochi',
      source: 'referral',
      created_at: '2026-09-01T00:00:00.000Z',
      last_contacted_at: '2026-09-10T00:00:00.000Z',
      order_value: 1299.5,
      num_orders: 2,
      status: 'won',
    });
  });

  // This is the crash that reached production: a Yes/No column mapped onto a
  // timestamptz field sent the literal string "No" to Postgres.
  it('leaves an unreadable date empty rather than calling it today', () => {
    const result = mapOne(['L1', 'Riya', '1', 'Kochi', 'fb', 'No', 'No', '0', '0', 'won']);
    expect(result.created_at).toBe('');
    expect(result.last_contacted_at).toBeNull();
  });

  // A 0/1 flag column would otherwise parse as the year 0 or 1.
  it('rejects short numeric values as dates', () => {
    expect(mapOne(['L1', 'R', '1', '', 'fb', '2026-09-01', '0', '0', '0', 'won'])
      .last_contacted_at).toBeNull();
    expect(mapOne(['L1', 'R', '1', '', 'fb', '2026-09-01', '1', '0', '0', 'won'])
      .last_contacted_at).toBeNull();
    expect(mapOne(['L1', 'R', '1', '', 'fb', '2026-09-01', '999', '0', '0', 'won'])
      .last_contacted_at).toBeNull();
  });

  it('strips currency formatting from order value', () => {
    expect(mapOne(['L1', 'R', '1', '', 'fb', '2026-09-01', '', '₹1,299.50', '0', 'won'])
      .order_value).toBe(1299.5);
  });

  it('defaults unparseable numbers to zero rather than NaN', () => {
    const result = mapOne(['L1', 'R', '1', '', 'fb', '2026-09-01', '', 'n/a', 'three', 'won']);
    expect(result.order_value).toBe(0);
    expect(result.num_orders).toBe(0);
  });

  it('fills in defaults for missing values', () => {
    const result = mapOne(['', '', '', '', '', '', '', '', '', '']);
    expect(result.lead_id).toBe('lead_1');
    expect(result.name).toBe('Unknown');
    expect(result.phone).toBe('');
    expect(result.city).toBe('');
    expect(result.source).toBe('other');
    expect(result.status).toBe('unknown');
  });

  it('survives a row with fewer cells than there are headers', () => {
    const result = mapOne(['L1', 'Riya']);
    expect(result.name).toBe('Riya');
    expect(result.source).toBe('other');
    expect(result.order_value).toBe(0);
  });

  it('numbers generated lead ids by row', () => {
    const leads = mapRowsToLeadsWithHeaders(
      TEMPLATE_HEADERS,
      [['', 'A'], ['', 'B'], ['', 'C']],
      mapping
    );
    expect(leads.map((l) => l.lead_id)).toEqual(['lead_1', 'lead_2', 'lead_3']);
  });
});

describe('summarizeStatuses', () => {
  const headers = ['name', 'status'];
  const rows = [
    ['A', 'Won'],
    ['B', 'won'],
    ['C', 'No Response'],
    ['D', 'Follow Up'],
    ['E', 'Follow Up'],
    ['F', 'Follow Up'],
    ['G', ''],
  ];

  it('splits settled outcomes from open stages', () => {
    const summary = summarizeStatuses(headers, rows, 'status');
    expect(summary.trainable).toEqual([
      { value: 'won', count: 2 },
      { value: 'no_response', count: 1 },
    ]);
    expect(summary.open).toEqual([
      { value: 'follow_up', count: 3 },
      { value: 'unknown', count: 1 },
    ]);
    expect(summary.wonCount).toBe(2);
  });

  it('reports nothing when the status column is unmapped or missing', () => {
    const empty = { trainable: [], open: [], wonCount: 0 };
    expect(summarizeStatuses(headers, rows, undefined)).toEqual(empty);
    expect(summarizeStatuses(headers, rows, 'nonexistent')).toEqual(empty);
  });
});

describe('validateLeadsForScoring', () => {
  it('accepts a file with a genuine mix of outcomes', () => {
    const result = validateLeadsForScoring([
      makeLead({ status: 'won' }),
      makeLead({ status: 'lost' }),
      makeLead({ status: 'no_response' }),
    ]);
    expect(result.warnings).toEqual([]);
  });

  it('does not warn when every source is one the model encodes', () => {
    const result = validateLeadsForScoring([
      makeLead({ status: 'won', source: 'fb' }),
      makeLead({ status: 'lost', source: 'ig' }),
      makeLead({ status: 'lost', source: 'google' }),
      makeLead({ status: 'no_response', source: 'referral' }),
      makeLead({ status: 'lost', source: 'walkin' }),
      makeLead({ status: 'lost', source: 'other' }),
    ]);
    expect(result.warnings.join(' ')).not.toMatch(/source/i);
  });

  // Real CRM exports mix "fb" with "Facebook" / "Website Referral". Previously we
  // only warned when EVERY source was unrecognised, so this common case was silent.
  it('warns with the count of unrecognised sources even when some rows are valid', () => {
    const leads = [
      makeLead({ status: 'won', source: 'fb' }),
      makeLead({ status: 'lost', source: 'facebook' }),
      makeLead({ status: 'lost', source: 'referral' }),
      makeLead({ status: 'lost', source: 'website referral' }),
    ];
    const result = validateLeadsForScoring(leads);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('2 of 4 leads (50%)');
    expect(result.warnings[0]).toContain('facebook');
    expect(result.warnings[0]).toContain('website referral');
  });

  it('still warns when every source is unrecognised', () => {
    const result = validateLeadsForScoring([
      makeLead({ status: 'won', source: 'pamphlet' }),
      makeLead({ status: 'lost', source: 'pamphlet' }),
    ]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('2 of 2 leads (100%)');
    expect(result.warnings[0]).toContain('pamphlet');
  });

  it('counts unrecognised sources per row, not per distinct value', () => {
    const result = validateLeadsForScoring([
      makeLead({ status: 'won', source: 'fb' }),
      makeLead({ status: 'lost', source: 'facebook' }),
      makeLead({ status: 'lost', source: 'facebook' }),
      makeLead({ status: 'lost', source: 'referral' }),
    ]);
    expect(result.warnings[0]).toContain('2 of 4 leads (50%)');
    expect(result.warnings[0].match(/facebook/g)).toHaveLength(1);
  });

  const oneHot = (source: string) => SOURCES.map((s) => (s === source ? 1 : 0));

  it('one-hot encodes unrecognised sources as all zeros without changing valid rows', () => {
    const fb = makeLead({ source: 'fb' });
    const facebook = makeLead({ source: 'facebook' });
    const referral = makeLead({ source: 'referral' });
    const website = makeLead({ source: 'website referral' });

    expect(engineerFeatures(fb, BASE_TIME).slice(6)).toEqual(oneHot('fb'));
    expect(engineerFeatures(referral, BASE_TIME).slice(6)).toEqual(oneHot('referral'));
    expect(engineerFeatures(facebook, BASE_TIME).slice(6)).toEqual(oneHot(''));
    expect(engineerFeatures(website, BASE_TIME).slice(6)).toEqual(oneHot(''));
  });
});

describe('generateTemplateCSV', () => {
  it('is the header row on its own, with no example data to delete', () => {
    const csv = generateTemplateCSV();
    expect(csv.split('\n')).toHaveLength(1);
    expect(csv).toBe(TEMPLATE_HEADERS.join(','));
  });
});

describe('generateSampleCSV', () => {
  const csv = generateSampleCSV();

  it('uses the same columns as the template', () => {
    expect(parseCSV(csv).headers).toEqual(TEMPLATE_HEADERS);
  });

  it('carries 50 demo leads with no ragged rows', () => {
    const { rows } = parseCSV(csv);
    expect(rows).toHaveLength(50);
    for (const row of rows) {
      expect(row).toHaveLength(TEMPLATE_HEADERS.length);
    }
  });

  it('only uses source and status values the scorer understands', () => {
    const { headers, rows } = parseCSV(csv);
    const leads = mapRowsToLeadsWithHeaders(headers, rows, guessColumnMapping(headers));
    for (const l of leads) {
      expect(SOURCES).toContain(l.source);
      expect([...RESOLVED_STATUSES, 'unknown']).toContain(l.status);
    }
  });

  it('round-trips into leads with valid timestamps', () => {
    const { headers, rows } = parseCSV(csv);
    const leads = mapRowsToLeadsWithHeaders(headers, rows, guessColumnMapping(headers));
    expect(leads).toHaveLength(50);
    for (const l of leads) {
      expect(Number.isNaN(new Date(l.created_at).getTime())).toBe(false);
      expect(Number.isFinite(l.order_value)).toBe(true);
    }
  });
});

describe('column constants', () => {
  // ml.ts keeps its own copy of the resolved-status set; a change here without a
  // matching change there silently drops rows from training.
  it('lists the settled outcomes the scorer trains on', () => {
    expect(RESOLVED_STATUSES).toEqual(['won', 'lost', 'no_response', 'junk']);
  });

  it('lists the sources the model one-hot encodes', () => {
    expect(SOURCES).toEqual([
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
    ]);
  });
});

describe('ColumnMapping shape', () => {
  it('requires the columns the scorer cannot work without', () => {
    const mapping: ColumnMapping = {
      name: 'name',
      phone: 'phone',
      source: 'source',
      created_at: 'created_at',
      order_value: 'order_value',
      num_orders: 'num_orders',
      status: 'status',
    };
    expect(Object.keys(mapping)).toHaveLength(7);
  });
});

describe('parseCSV with awkward cells', () => {
  it('keeps a line break inside a quoted note in one lead', () => {
    const { rows } = parseCSV('name,note,phone\n"Riya","call after 6\nnot Sunday",98\nTony,,99');
    expect(rows).toEqual([
      ['Riya', 'call after 6\nnot Sunday', '98'],
      ['Tony', '', '99'],
    ]);
  });

  it('does not lose the leads after a quote that is never closed', () => {
    const { rows } = parseCSV('name,phone\n"Riya,98\nTony,99');
    expect(rows).toHaveLength(2);
    expect(rows[1]).toEqual(['Tony', '99']);
  });
});

describe('splitRepeatLeads', () => {
  it('keeps the newest enquiry per number and never merges missing numbers', () => {
    const lead = (lead_id: string, phone: string, day: string) =>
      makeLead({ lead_id, phone, created_at: `2026-09-${day}T00:00:00.000Z` });
    const { leads, repeats } = splitRepeatLeads([
      lead('new', '+91 98765 43210', '10'),
      lead('old', '09876543210', '01'),
      lead('blank1', '', '01'),
      lead('blank2', '', '01'),
    ]);
    expect(leads.map((l) => l.lead_id)).toEqual(['new', 'blank1', 'blank2']);
    expect(repeats.map((l) => l.lead_id)).toEqual(['old']);
  });
});

describe('lists without column names', () => {
  it('keeps the first person and finds the phone column by its contents', () => {
    const { headers, rows } = parseCSV('Anjali,Kochi,+91 98470 00001\nBiju,Thrissur,9895000002');
    expect(rows).toHaveLength(2);
    const mapping = guessColumnMapping(headers, rows);
    expect(mapRowsToLeadsWithHeaders(headers, rows, mapping)[0]).toMatchObject({ name: 'Anjali', phone: '+91 98470 00001' });
  });

  it('reads results from a Remarks column', () => {
    expect(guessColumnMapping(['name', 'mobile', 'remarks']).status).toBe('remarks');
  });

  it('finds the phone column when its name is unfamiliar', () => {
    const { headers, rows } = parseCSV('Party,Place,Cell\nAnjali,Kochi,9847000001');
    expect(guessColumnMapping(headers, rows)).toMatchObject({ name: 'party', phone: 'cell' });
  });
});

describe('lists downloaded from ads', () => {
  const read = (csv: string) => {
    const { headers, rows } = parseCSV(csv);
    return mapRowsToLeadsWithHeaders(headers, rows, guessColumnMapping(headers, rows))[0];
  };

  it('reads a Meta lead form, not the advert, as the customer', () => {
    const header = 'id\tcreated_time\tad_id\tad_name\tadset_name\tcampaign_name\tform_name\tplatform\twhat_are_you_looking_for?\tfull_name\tphone_number\tlead_status';
    const row = 'l:123\t2026-12-20T10:15:30+05:30\tag:1202100000\tSofa ad\tKochi\tDiwali\tSofa form\tig\t3 seater\tAsha Nair\tp:+919847000001\tCREATED';
    expect(read(`${header}\n${row}`)).toMatchObject({
      name: 'Asha Nair', phone: '+919847000001', source: 'ig', status: 'new', note: '3 seater', created_at: '2026-12-20T04:45:30.000Z',
    });
  });

  it('reads a Google Ads lead form', () => {
    const lead = read('Lead Submit Time,Campaign ID,Campaign Name,Ad Group ID,Full Name,User Phone\n2026-12-20 10:15:30,123456789012,Diwali,998,Asha Nair,+919847000001');
    expect(lead).toMatchObject({ name: 'Asha Nair', phone: '+919847000001' });
    expect(lead.created_at).toContain('2026-12-20');
  });
});

describe('headings written by hand', () => {
  it('are understood', () => {
    expect(guessColumnMapping(['Sl No', 'Customer', 'Mobile No.', 'Place', 'Lead from', 'Dt of enquiry', 'Remarks'])).toMatchObject({
      name: 'Customer', phone: 'Mobile No.', city: 'Place', source: 'Lead from', created_at: 'Dt of enquiry', note: 'Remarks',
    });
  });
  it('do not claim other columns', () => {
    expect(guessColumnMapping(['Name', 'Phone', 'Order placed', 'City', 'Place']).city).toBe('City');
    expect(guessColumnMapping(['Name', 'Phone', 'Order placed']).city).toBeUndefined();
  });
});

describe('dates written without a year', () => {
  afterEach(() => vi.useRealTimers());
  const read = (...dates: string[]) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 30, 12) });
    const { headers, rows } = parseCSV(['name,phone,date', ...dates.map((date) => `A,98,"${date}"`)].join('\n'));
    return mapRowsToLeadsWithHeaders(headers, rows, guessColumnMapping(headers, rows)).map(({ created_at }) =>
      created_at && new Date(created_at).toLocaleDateString('en-GB'));
  };
  it('mean the latest such day, as Excel and Google Sheets show them', () => {
    expect(read('5-Aug', '5 Aug', '12 Dec', 'Aug 5', '5th August', 'Wed, 5 Aug 10:30 am', '5/8', '30-Dec')).toEqual([
      '05/08/2026', '05/08/2026', '12/12/2026', '05/08/2026', '05/08/2026', '05/08/2026', '05/08/2026', '30/12/2026',
    ]);
    expect(read('31-Dec', '29 Feb', 'Aug-26')).toEqual(['31/12/2025', '29/02/2024', '01/08/2026']);
  });
  it('are not found in other text', () => {
    expect(read('Shop 12', 'Shop 2012', '31 Feb', 'Mayur 5', '40-Aug', 'call 5')).toEqual(['', '', '', '', '', '']);
  });
  it('do not change dates that have one', () => {
    expect(read('2026-08-05', '2026-08-05T10:00:00+0530', '2026-08-05 10:15:30', '5 Aug 2026', 'Aug 5, 2026', '5-Aug-26', '05/08/26', 'Wed Aug 05 2026 10:00:00 GMT+0530'))
      .toEqual(Array(8).fill('05/08/2026'));
  });
});

describe('words every object has', () => {
  it('are kept as an ordinary source', () => {
    for (const word of ['constructor!', 'Constructor.', 'to string']) expect(typeof normalizeSource(word)).toBe('string');
    expect(typeof formatSource('constructor')).toBe('string');
  });
});

it('reads our own export back as it was', () => {
  const { headers, rows } = parseCSV('name,phone,status,sale amount,note\n\'-Asha,98,bought,499.5,"Blue sofa\nCall after 6"');
  const [lead] = mapRowsToLeadsWithHeaders(headers, rows, guessColumnMapping(headers, rows));
  expect(lead).toMatchObject({ name: '-Asha', order_value: 499.5, note: 'Blue sofa\nCall after 6' });
});
