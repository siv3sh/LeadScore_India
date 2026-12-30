/** An error whose message can be shown as it is. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

const signedOutListeners = new Set<() => void>();

/** Runs when the server says the session has ended. Returns an unsubscribe. */
export function onSignedOut(listener: () => void): () => void {
  signedOutListeners.add(listener);
  return () => signedOutListeners.delete(listener);
}

const OFFLINE = 'You seem to be offline. Check your internet and try again.';

interface Options {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
}

async function send<T>(path: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, init);
  } catch {
    throw new ApiError(OFFLINE, 0);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    // A 401 from an /auth path means a wrong password, not an ended session.
    if (response.status === 401 && !path.startsWith('/auth/')) signedOutListeners.forEach((run) => run());
    // The host answers these itself, without our wording.
    const hostError =
      response.status === 413 ? 'That list is too big to send at once. Split it into smaller files.'
      : response.status === 504 ? 'That took too long. Check your list before trying again, as some of it may be saved.'
      : 'Something went wrong. Please try again.';
    throw new ApiError(data?.error ?? hostError, response.status);
  }
  return data as T;
}

const EARLY_MS = 10_000;
let early: { path: string; at: number; answer: Promise<unknown> } | null = null;

/** Asks before the page that needs it has loaded. The first api() call for the same path gets this answer. */
export function askEarly(path: string): void {
  const answer = send(path, {});
  // The page that takes it shows the error. Nobody may take it.
  answer.catch(() => undefined);
  early = { path, at: Date.now(), answer };
}

/** So one account's answer is never shown to the next. */
export function forgetEarly(): void {
  early = null;
}

export function api<T = unknown>(path: string, { method = 'GET', body }: Options = {}): Promise<T> {
  const asked = early;
  if (method === 'GET' && asked?.path === path) {
    early = null;
    if (Date.now() - asked.at < EARLY_MS) return asked.answer as Promise<T>;
  }
  return send(path, {
    method,
    // Lets an action finish when tapping Call or WhatsApp takes over the screen.
    keepalive: method !== 'GET',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong. Please try again.';
}

/** For whole lists: compressed where the browser can, so big files upload fast. */
export async function apiUpload<T>(path: string, body: unknown): Promise<T> {
  const json = new Blob([JSON.stringify(body)]);
  if (typeof CompressionStream === 'undefined') return send(path, { method: 'POST', body: json });
  const packed = await new Response(json.stream().pipeThrough(new CompressionStream('gzip'))).blob();
  return send(path, { method: 'POST', body: packed, headers: { 'X-Packed': 'gzip' } });
}
