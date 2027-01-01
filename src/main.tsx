import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import App from './App.tsx';
import ErrorBoundary from './components/ErrorBoundary.tsx';
import './lib/install.ts';
import { isTextPage } from './lib/textPages.ts';
import './index.css';

const root = document.getElementById('root')!;
const app = (
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);

// Text pages and the home page arrive already written (scripts/prerender.mjs). Every other page starts empty.
if (root.firstElementChild && isTextPage(window.location.pathname)) {
  hydrateRoot(root, app);
} else {
  // public/start.js hid the home page from someone who has an account, and now the app takes over.
  const { classList } = document.documentElement;
  if (classList.contains('returning')) root.replaceChildren();
  classList.remove('returning');
  // The home page is drawn afresh, not hydrated: it shows today's dates, which the build cannot know.
  createRoot(root).render(app);
}
