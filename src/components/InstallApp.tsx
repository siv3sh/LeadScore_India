import { useState } from 'react';
import { Smartphone } from 'lucide-react';
import { Sheet } from '@/components/ui';
import { askToInstall, useInstallWay, type InstallWay } from '@/lib/install';

const STEPS: Record<Exclude<InstallWay, 'installed' | 'ask'>, string[]> = {
  iphone: [
    'Tap the Share button, a square with an arrow pointing up. If you do not see it, tap the three dots first.',
    'Scroll down and tap “Add to Home Screen”.',
    'Tap “Add”, then open LeadScore from your home screen and sign in once.',
  ],
  menu: [
    'Open your browser’s menu, usually three dots at the top or bottom.',
    'Tap “Install app” or “Add to Home screen”.',
    'If you see neither, open leadscore.nuential.com in Chrome and try there.',
  ],
  'other-app': [
    'You are inside another app, which cannot add LeadScore.',
    'Open leadscore.nuential.com in Chrome, or in Safari on an iPhone.',
    'Tap “Get the app” there.',
  ],
};

/** Puts LeadScore on the home screen, with no app store. Shows nothing once it is there. */
export function InstallButton({ className = 'btn-secondary' }: { className?: string }) {
  const way = useInstallWay();
  const [steps, setSteps] = useState<string[] | null>(null);
  if (way === 'installed') return null;
  return (
    <>
      <button
        type="button" className={className}
        onClick={() => (way === 'ask' ? void askToInstall() : setSteps(STEPS[way]))}
      >
        <Smartphone className="h-5 w-5" aria-hidden="true" />
        Get the app
      </button>
      {steps && (
        <Sheet title="Add LeadScore to your phone" onClose={() => setSteps(null)}>
          <ol className="list-decimal space-y-3 pl-6 text-lg">
            {steps.map((step) => <li key={step}>{step}</li>)}
          </ol>
        </Sheet>
      )}
    </>
  );
}

export function InstallSettings() {
  return useInstallWay() === 'installed' ? (
    <p>LeadScore is on this device. Open it from your home screen or apps.</p>
  ) : (
    <>
      <p>Opens from your home screen like any other app. Nothing to download from an app store.</p>
      <div className="mt-3"><InstallButton className="btn-primary" /></div>
    </>
  );
}
