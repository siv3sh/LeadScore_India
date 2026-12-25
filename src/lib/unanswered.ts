import type { LeadView } from '@/types';

/** Someone just called or messaged, and how it went is not known yet. */
export interface Contacted {
  lead: LeadView;
  via: 'whatsapp' | 'call';
  /** False once Undo has been used, when there is no earlier state to go back to. */
  canCancel: boolean;
}

const KEY = 'leadscore.unanswered';
const KEEP_MS = 3 * 60 * 60 * 1000;

/** Phones often close the browser while WhatsApp or a call is open. This survives that. */
export function rememberUnanswered(email: string, contacted: Contacted | null) {
  try {
    if (contacted) localStorage.setItem(KEY, JSON.stringify({ email, at: Date.now(), contacted }));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage is blocked; they can still answer from People.
  }
}

export function loadUnanswered(email: string | undefined): Contacted | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return saved?.email === email && Date.now() - saved.at < KEEP_MS ? saved.contacted : null;
  } catch {
    return null;
  }
}
