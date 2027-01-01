import { useSyncExternalStore } from 'react';
import { isInAppBrowser } from '@/lib/inAppBrowser';
import { isIPhone } from '@/lib/reminder';

/** Chrome's own install question. Not in TypeScript's types because Safari and Firefox lack it. */
interface InstallPrompt extends Event {
  prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallWay =
  /** Already open from the home screen, or just added. */
  | 'installed'
  /** One tap: the browser asks, and adds it. */
  | 'ask'
  /** The person has to add it from a menu. */
  | 'iphone'
  | 'menu'
  /** Instagram and Facebook's own browsers cannot add anything. */
  | 'other-app';

let prompt: InstallPrompt | null = null;
let added = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

// The browser offers this once, soon after the page opens, so it is caught before any button is on screen.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    // Stops the browser's own banner, since our button does the asking.
    event.preventDefault();
    prompt = event as InstallPrompt;
    changed();
  });
  window.addEventListener('appinstalled', () => {
    prompt = null;
    added = true;
    changed();
  });
}

function installWay(): InstallWay {
  const opened = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  if (added || opened) return 'installed';
  if (prompt) return 'ask';
  if (isInAppBrowser(navigator.userAgent)) return 'other-app';
  return isIPhone() ? 'iphone' : 'menu';
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useInstallWay = () => useSyncExternalStore(subscribe, installWay, () => 'menu' as const);

export async function askToInstall(): Promise<void> {
  const asking = prompt;
  // The browser allows each question to be asked only once.
  prompt = null;
  await asking?.prompt();
  changed();
}
