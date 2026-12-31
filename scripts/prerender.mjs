// Writes the text of the guides and legal pages into their HTML, so search engines
// can read them without running the app.
import { readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const { render, TEXT_PAGES } = await import(`${root}dist-ssr/entry-server.js`);
const EMPTY = '<div id="root"></div>';

for (const path of TEXT_PAGES) {
  const file = `${root}dist${path}/index.html`;
  const page = await readFile(file, 'utf8');
  if (!page.includes(EMPTY)) throw new Error(`${file} has no empty root to fill`);
  const html = await render(path);
  if (!html.includes('<h1')) throw new Error(`${path} came out without its heading`);
  // Inline scripts are blocked by the security headers in vercel.json.
  if (html.includes('<script')) throw new Error(`${path} came out with an inline script`);
  await writeFile(file, page.replace(EMPTY, () => `<div id="root">${html}</div>`));
  console.log(`Wrote ${path} (${Math.round(html.length / 1024)} kB of text and markup)`);
}

await rm(`${root}dist-ssr`, { recursive: true, force: true });
