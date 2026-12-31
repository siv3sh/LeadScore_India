import { StrictMode, type ReactNode } from 'react';
import { renderToPipeableStream } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { Writable } from 'node:stream';
import App from './App.tsx';
import ErrorBoundary from './components/ErrorBoundary.tsx';

export { TEXT_PAGES } from './lib/textPages';

/** Waits for the page's own code to load, so the HTML holds the page and not a spinner. */
export function render(path: string): Promise<string> {
  const Router = ({ children }: { children: ReactNode }) => <StaticRouter location={path}>{children}</StaticRouter>;
  return new Promise((resolve, reject) => {
    let html = '';
    const out = new Writable({
      write(chunk, _encoding, done) {
        html += chunk.toString();
        done();
      },
      final(done) {
        resolve(html);
        done();
      },
    });
    out.on('error', reject);
    const { pipe } = renderToPipeableStream(
      <StrictMode>
        <ErrorBoundary>
          <App Router={Router} />
        </ErrorBoundary>
      </StrictMode>,
      { onAllReady: () => pipe(out), onShellError: reject, onError: reject }
    );
  });
}
