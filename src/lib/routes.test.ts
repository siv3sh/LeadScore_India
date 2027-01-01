import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// Vercel answers 404 for any address missing from its own list, even when the app has a page there.
it('every page in the app is also in vercel.json', () => {
  const { rewrites } = JSON.parse(readFileSync('vercel.json', 'utf8')) as { rewrites: { source: string; destination: string }[] };
  // index.html holds the finished home page, which must not show at any other address.
  expect(rewrites.filter(({ destination }) => destination === '/index.html')).toEqual([]);
  const served = rewrites.map(({ source }) => new RegExp(`^${source.replace(/:\w+/g, '[^/]+')}$`));
  const app = readFileSync('src/App.tsx', 'utf8');
  const listed = /const PRIVATE = \[([^\]]+)\]/.exec(app)![1];
  const paths = [...app.matchAll(/path="(\/[^"]+)"/g), ...listed.matchAll(/'([^']+)'/g)].map(([, path]) => path.replace(/:\w+/g, 'abc12345'));
  expect(paths.length).toBeGreaterThan(20);
  expect(paths.filter((path) => !served.some((source) => source.test(path)))).toEqual([]);
  expect(served.some((source) => source.test('/no-such-page'))).toBe(false);
});
