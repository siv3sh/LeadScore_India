import { api } from '@/lib/api';

export type ReminderState = 'on' | 'off' | 'blocked' | 'unsupported';

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function subscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/** For this device only: each phone or computer decides for itself. */
export async function reminderState(): Promise<ReminderState> {
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && (await subscription()) ? 'on' : 'off';
}

export async function turnOnReminder(): Promise<ReminderState> {
  // Asked first: browsers only allow the question straight after a tap.
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
  const { key } = await api<{ key: string }>('/push/key');
  await navigator.serviceWorker.register('/sw.js');
  const registration = await navigator.serviceWorker.ready;
  let device: PushSubscription;
  try {
    device = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  } catch {
    throw new Error('This browser would not turn on notifications. Try Chrome, and not a private window.');
  }
  await api('/push', { method: 'POST', body: { endpoint: device.endpoint } });
  return 'on';
}

export async function turnOffReminder(): Promise<void> {
  if (!supported()) return;
  const device = await subscription();
  if (!device) return;
  await api('/push', { method: 'DELETE', body: { endpoint: device.endpoint } });
  await device.unsubscribe();
}

/** iPhones only allow notifications for apps added to the home screen. */
export const isIPhone = () =>
  /iPhone|iPad/.test(navigator.userAgent) ||
  // iPads call themselves Macs, but no Mac has a touch screen.
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
