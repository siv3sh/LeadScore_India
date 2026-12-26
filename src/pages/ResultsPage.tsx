import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { SourceCosts } from '@/components/SourceCosts';
import { Notice, Spinner } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { formatINR, formatSource, whatsappShareHref } from '@/lib/display';
import type { ResultsView } from '@/types';

/** Fewer finished enquiries than this says little about a source. */
const ENOUGH = 10;

export default function ResultsPage() {
  const [results, setResults] = useState<ResultsView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<ResultsView>('/results').then(setResults).catch((err) => setError(errorText(err)));
  }, []);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!results) return <Spinner />;

  const { contacted, sales, saleValue } = results;
  const sources = results.sources.map((s) => ({ ...s, rate: s.bought / s.total })).sort((a, b) => b.rate - a.rate);
  const nothingYet = contacted === 0 && sources.length === 0;
  const bestRate = Math.max(...sources.map((s) => s.rate), 0.01);
  const report =
    `Our month so far: ${contacted.toLocaleString('en-IN')} ${contacted === 1 ? 'person' : 'people'} contacted, ` +
    `${sales.toLocaleString('en-IN')} bought${saleValue > 0 ? `, worth ${formatINR(saleValue)}` : ''}.\n\nTracked with LeadScore: ${window.location.origin}`;
  return (
    <>
      <h1 className="text-2xl font-semibold">Results</h1>
      <p className="mt-4 text-3xl leading-snug font-medium">
        {contacted === 0
          ? 'You have not contacted anyone this month yet.'
          : `You contacted ${contacted.toLocaleString('en-IN')} ${contacted === 1 ? 'person' : 'people'} this month. ` +
            (sales === 0 ? 'No sales marked so far.' : `${sales.toLocaleString('en-IN')} bought${saleValue > 0 ? `, worth ${formatINR(saleValue)}` : ''}.`)}
      </p>
      {contacted === 0 && <Link to="/" className="btn-primary mt-5">Open today’s list</Link>}
      {contacted > 0 && (
        <a href={whatsappShareHref(report)} target="_blank" rel="noopener noreferrer" className="btn-secondary mt-5">
          Share on WhatsApp
        </a>
      )}

      {!nothingYet && <><section className="mt-10">
        <h2 className="text-xl font-semibold">Where your buyers come from</h2>
        {sources.length === 0 ? (
          <p className="mt-2 text-slate-700">Mark who bought and who did not, and this shows which sources are worth your money.</p>
        ) : (
          <>
            <p className="mt-1 text-slate-700">All finished enquiries, including past ones you added.</p>
            <ul className="mt-4 space-y-4">
              {sources.map(({ source, total, bought, junk, rate }) => (
                <li key={source}>
                  <div className="flex justify-between gap-4">
                    <span className="font-medium">{formatSource(source)}</span>
                    <span>
                      {bought.toLocaleString('en-IN')} of {total.toLocaleString('en-IN')} bought
                    </span>
                  </div>
                  <div className="mt-1 h-3 rounded-sm bg-slate-200" aria-hidden="true">
                    <div className="h-full rounded-sm bg-blue-600" style={{ width: `${(rate / bestRate) * 100}%` }} />
                  </div>
                  {junk > 0 && <p className="text-base text-slate-700">{junk.toLocaleString('en-IN')} fake or wrong {junk === 1 ? 'number' : 'numbers'}.</p>}
                  {total < ENOUGH && <p className="text-base text-slate-700">Too few to judge yet.</p>}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <SourceCosts /></>}
    </>
  );
}
