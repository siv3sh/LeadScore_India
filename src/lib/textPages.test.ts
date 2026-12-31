import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { ROUTE_SEO, SITE_URL } from './seo';
import { TEXT_PAGES } from './textPages';

it('every text page has its own title and is in the sitemap', () => {
  const sitemap = readFileSync('public/sitemap.xml', 'utf8');
  expect(TEXT_PAGES.filter((path) => !ROUTE_SEO[path] || !sitemap.includes(`<loc>${SITE_URL}${path}</loc>`))).toEqual([]);
});
