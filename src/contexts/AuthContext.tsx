import { createContext, useCallback, useEffect, useState, type ReactNode } from 'react';
import { api, forgetEarly, onSignedOut } from '@/lib/api';
import { turnOffReminder } from '@/lib/reminder';
import { rememberUnanswered } from '@/lib/unanswered';
import type { Account } from '@/types';

interface AuthContextValue {
  account: Account | null;
  /** True only when someone was signed in before and that is being confirmed. */
  loading: boolean;
  /** The account could not be loaded, usually because the phone is offline. */
  failed: boolean;
  /** The session ran out by itself, rather than by signing out. */
  expired: boolean;
  /** They signed out or deleted the account just now. */
  left: boolean;
  setAccount: (account: Account | null) => void;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

const SIGNED_IN_KEY = 'leadscore.signedIn';

/** Only a hint: visitors see the home page at once instead of a loading screen. */
function wasSignedIn(): boolean {
  // The build writes the home page for visitors.
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(SIGNED_IN_KEY) === '1';
  } catch {
    return true;
  }
}

/** Unlike wasSignedIn, false when storage is blocked: a visitor must not be told they were signed out. */
function surelySignedIn(): boolean {
  try {
    return localStorage.getItem(SIGNED_IN_KEY) === '1';
  } catch {
    return false;
  }
}

function rememberSignedIn(signedIn: boolean) {
  try {
    if (signedIn) localStorage.setItem(SIGNED_IN_KEY, '1');
    else localStorage.removeItem(SIGNED_IN_KEY);
  } catch {
    // Storage is blocked; the hint is optional.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [account, setAccountState] = useState<Account | null>(null);
  const [loading, setLoading] = useState(wasSignedIn);
  const [failed, setFailed] = useState(false);

  const [ended, setEnded] = useState<'expired' | 'left' | null>(null);

  const change = useCallback((next: Account | null, how: 'expired' | 'left' | null) => {
    rememberSignedIn(next !== null);
    setEnded(next ? null : how);
    if (!next) forgetEarly();
    setAccountState(next);
  }, []);
  const setAccount = useCallback((next: Account | null) => change(next, 'left'), [change]);

  const refresh = useCallback(async () => {
    setFailed(false);
    try {
      const before = surelySignedIn();
      const found = await api<Account | null>('/me');
      change(found, before ? 'expired' : null);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [change]);

  useEffect(() => {
    void refresh();
    return onSignedOut(() => change(null, 'expired'));
  }, [refresh, change]);

  async function signOut() {
    // Someone else may use this phone next.
    await turnOffReminder().catch(() => undefined);
    await api('/auth/logout', { method: 'POST' });
    if (account) rememberUnanswered(account.email, null);
    setAccount(null);
  }

  return (
    <AuthContext.Provider value={{ account, loading, failed, expired: ended === 'expired', left: ended === 'left', setAccount, refresh, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}
