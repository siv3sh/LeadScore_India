import { createClient } from 'npm:@supabase/supabase-js@2.57.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function isAllowedGoogleHost(hostname: string): boolean {
  return (
    hostname === 'docs.google.com' ||
    hostname === 'spreadsheets.google.com' ||
    // Where Google redirects a Sheet's CSV download.
    hostname.endsWith('.googleusercontent.com')
  );
}

/** Same ceiling as a file upload (MAX_UPLOAD_BYTES in src/lib/spreadsheet.ts). */
const MAX_SHEET_BYTES = 10 * 1024 * 1024;
const MAX_REDIRECTS = 4;

/** Follows redirects by hand so every hop is held to the Google-only rule. */
async function fetchFromGoogle(start: URL): Promise<Response> {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (url.protocol !== 'https:' || !isAllowedGoogleHost(url.hostname)) break;
    const response = await fetch(url, {
      redirect: 'manual',
      headers: { Accept: 'text/csv,text/plain,*/*' },
      signal: AbortSignal.timeout(20_000),
    });
    const location = response.headers.get('location');
    if (response.status < 300 || response.status >= 400 || !location) return response;
    await response.body?.cancel();
    url = new URL(location, url);
  }
  // Private Sheets redirect to accounts.google.com, which ends up here.
  return new Response(null, { status: 403 });
}

async function readLimited(response: Response): Promise<string | null> {
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_SHEET_BYTES) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!token) {
      return json({ error: 'Missing authorization header' }, 401);
    }

    const anon = createClient(SUPABASE_URL, ANON_KEY);
    const { data: userData, error: userError } = await anon.auth.getUser(token);
    if (userError || !userData.user) {
      return json({ error: 'Invalid or expired session' }, 401);
    }

    const body = await req.json();
    const exportUrl = typeof body?.export_url === 'string' ? body.export_url.trim() : '';
    if (!exportUrl) {
      return json({ error: 'Missing export_url' }, 400);
    }

    let parsed: URL;
    try {
      parsed = new URL(exportUrl);
    } catch {
      return json({ error: 'Invalid export_url' }, 400);
    }

    if (!isAllowedGoogleHost(parsed.hostname)) {
      return json({ error: 'Only Google Sheets URLs are allowed' }, 400);
    }

    if (!parsed.pathname.includes('/export') && !parsed.pathname.includes('/pub')) {
      return json({ error: 'URL must be a Sheets CSV export or published CSV link' }, 400);
    }

    const sheetRes = await fetchFromGoogle(parsed);

    if (!sheetRes.ok) {
      return json(
        {
          error:
            'Could not download the Sheet. Share it as “Anyone with the link can view”, then try again.',
          status: sheetRes.status,
        },
        502
      );
    }

    const csvText = await readLimited(sheetRes);
    if (csvText === null) {
      return json({ error: 'That Sheet is over 10 MB. Split it into smaller Sheets.' }, 413);
    }
    if (!csvText.trim()) {
      return json({ error: 'The Sheet downloaded empty.' }, 502);
    }

    // Google sometimes returns an HTML login/interstitial page instead of CSV.
    const head = csvText.slice(0, 200).toLowerCase();
    if (head.includes('<!doctype html') || head.includes('<html')) {
      return json(
        {
          error:
            'Google returned a login page instead of CSV. Set sharing to “Anyone with the link: Viewer”.',
        },
        502
      );
    }

    return json({ csv_text: csvText }, 200);
  } catch (err) {
    console.error('fetch-sheet-csv failed:', err instanceof Error ? err.message : err);
    return json({ error: 'Could not reach Google Sheets. Please try again.' }, 500);
  }
});
