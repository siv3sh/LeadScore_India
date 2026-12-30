import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { DEFAULT_DESCRIPTION, DEFAULT_TITLE, ROUTE_SEO, SITE_URL } from './src/lib/seo';

// The API compares Origin with Host, so the browser's Host has to reach it.
const proxy = { '/api': { target: 'http://localhost:8787', changeOrigin: false } };

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** WhatsApp and search engines read the HTML without running the app, so each public page gets its own title and link. */
function pageHtml() {
  let out = '';
  return {
    name: 'page-html',
    apply: 'build' as const,
    configResolved(config: { root: string; build: { outDir: string } }) {
      out = `${config.root}/${config.build.outDir}`;
    },
    closeBundle() {
      const home = readFileSync(`${out}/index.html`, 'utf8');
      for (const text of [DEFAULT_TITLE, DEFAULT_DESCRIPTION, `<link rel="canonical" href="${SITE_URL}/" />`]) {
        if (!home.includes(text)) throw new Error(`index.html and src/lib/seo.ts disagree. Missing: ${text}`);
      }
      for (const [path, { title, description, robots }] of Object.entries(ROUTE_SEO)) {
        if (path === '/' || robots) continue;
        const html = home
          .replaceAll(`<title>${DEFAULT_TITLE}`, () => `<title>${escape(title)}`)
          .replaceAll(`content="${DEFAULT_TITLE}"`, () => `content="${escape(title)}"`)
          .replaceAll(`content="${DEFAULT_DESCRIPTION}"`, () => `content="${escape(description)}"`)
          .replace(/(<link rel="canonical" href="[^"]*)\/"/, `$1${path}"`)
          .replace(/\s*<link rel="alternate"[^>]*>/g, '')
          .replace('<meta property="og:type"', `<meta property="og:url" content="${SITE_URL}${path}" />\n    <meta property="og:type"`);
        mkdirSync(`${out}${path}`, { recursive: true });
        writeFileSync(`${out}${path}/index.html`, html);
      }
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), pageHtml()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: { proxy },
  preview: { proxy },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
});
