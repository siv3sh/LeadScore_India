import { useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import { Select } from '@/components/Select';
import { Notice } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { Account } from '@/types';

/** Each place gets its own link, so Results can show which one brings buyers. */
const PLACES = [
  { source: 'ig', label: 'Instagram' },
  { source: 'fb', label: 'Facebook' },
  { source: 'whatsapp', label: 'WhatsApp status or group' },
  { source: 'google', label: 'Google Business page' },
  { source: 'website', label: 'My website' },
];

const linkFor = (code: string, source: string) => `${window.location.origin}/e/${code}?s=${source}`;

function qrFor(link: string) {
  const qr = qrcode(0, 'M');
  qr.addData(link);
  qr.make();
  return qr;
}

/** An A4 picture to print, drawn here so nothing is sent anywhere. */
async function downloadPoster(businessName: string, link: string) {
  await document.fonts.ready;
  const canvas = document.createElement('canvas');
  canvas.width = 1240;
  canvas.height = 1754;
  const ctx = canvas.getContext('2d')!;
  const font = (size: number, weight: number) => `${weight} ${size}px ${getComputedStyle(document.body).fontFamily}`;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 1240, 1754);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#111827';
  let size = 110;
  do ctx.font = font(size, 700); while (ctx.measureText(businessName).width > 1080 && (size -= 6) > 36);
  ctx.fillText(businessName, 620, 290, 1080);
  ctx.font = font(60, 500);
  ctx.fillText('Scan to send us your enquiry', 620, 420);
  const qr = qrFor(link);
  const cells = qr.getModuleCount();
  const cell = Math.floor(860 / cells);
  const left = Math.round((1240 - cell * cells) / 2);
  for (let row = 0; row < cells; row++)
    for (let col = 0; col < cells; col++) if (qr.isDark(row, col)) ctx.fillRect(left + col * cell, 540 + row * cell, cell, cell);
  ctx.font = font(44, 400);
  ctx.fillText('Open your phone camera and point it here', 620, 1540);
  const anchor = document.createElement('a');
  anchor.href = canvas.toDataURL('image/png');
  anchor.download = 'enquiry-poster.png';
  anchor.click();
}

export function FormLink({ account }: { account: Account }) {
  const { refresh } = useAuth();
  const [source, setSource] = useState(PLACES[0].source);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const code = account.formCode;
  const poster = code ? linkFor(code, 'walkin') : '';
  const qrSrc = useMemo(() => poster && qrFor(poster).createDataURL(4, 8), [poster]);

  async function turn(on: boolean) {
    setBusy(true);
    setError(null);
    try {
      await api('/form', { method: 'PUT', body: { on } });
      await refresh();
      setStopping(false);
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  }

  if (!code) {
    return (
      <>
        <p className="mb-4">Get a small form your customers can fill in. Each enquiry lands on your list, with what they asked for.</p>
        {error && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}
        <button onClick={() => void turn(true)} disabled={busy} className="btn-primary">Create my form</button>
      </>
    );
  }

  const link = linkFor(code, source);
  return (
    <div className="space-y-6">
      {error && <Notice tone="error">{error}</Notice>}
      <section>
        <h2 className="text-lg font-semibold">Share the link</h2>
        <label htmlFor="form-place" className="field-label mt-2">Where will you put it?</label>
        <Select
          id="form-place" value={source} onChange={(next) => { setSource(next); setCopied(false); }}
          options={PLACES.map((place) => ({ value: place.source, label: place.label }))}
        />
        <input aria-label="Form link" readOnly value={link} onFocus={(e) => e.target.select()} className="input-field mt-3" />
        <div className="mt-3 flex flex-wrap gap-3">
          <button
            className="btn-primary"
            onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true)).catch(() => setError('Copying is blocked here. Select the link and copy it.'))}
          >
            {copied ? 'Copied' : 'Copy link'}
          </button>
          <a href={link} target="_blank" rel="noopener noreferrer" className="btn-secondary">See the form</a>
        </div>
      </section>
      <section>
        <h2 className="text-lg font-semibold">Put it up in your shop</h2>
        <div className="mt-2 flex flex-wrap items-center gap-5">
          <img src={qrSrc} alt="QR code that opens your enquiry form" className="w-36 h-36 rounded-lg border border-line bg-white" />
          <div>
            <p>Customers scan it with their phone camera.</p>
            <button onClick={() => void downloadPoster(account.businessName, poster)} className="btn-secondary mt-3">Download A4 poster</button>
          </div>
        </div>
      </section>
      {stopping ? (
        <p>
          The link and any printed poster will stop working for good.{' '}
          <button onClick={() => void turn(false)} disabled={busy} className="min-h-11 px-2 font-semibold text-red-700 underline underline-offset-4">Stop the form</button>
          <button onClick={() => setStopping(false)} className="min-h-11 px-2 underline underline-offset-4">Keep it</button>
        </p>
      ) : (
        <button onClick={() => setStopping(true)} className="min-h-11 text-red-700 underline underline-offset-4">Stop using this form</button>
      )}
    </div>
  );
}
