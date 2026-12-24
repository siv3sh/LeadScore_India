import { expect, it } from 'vitest';
import { toGoogleSheetCsvExportUrl as csvUrl } from './googleSheet';

const base = 'https://docs.google.com/spreadsheets/d';
it.each([
  [`${base}/ABC/edit?usp=sharing`, `${base}/ABC/export?format=csv`],
  [`${base}/ABC/edit?gid=55#gid=55`, `${base}/ABC/export?format=csv&gid=55`],
  ['https://docs.google.com/spreadsheets/u/1/d/ABC/edit', `${base}/ABC/export?format=csv`],
  ['docs.google.com/spreadsheets/d/ABC', `${base}/ABC/export?format=csv`],
  [`${base}/e/2PACX/pubhtml?gid=5`, `${base}/e/2PACX/pub?gid=5&output=csv`],
])('%s', (link, expected) => expect(csvUrl(link)).toBe(expected));
it.each(['', 'hello', 'https://google.com.evil.in/spreadsheets/d/A', 'https://docs.google.com/document/d/A', 'http://169.254.169.254/pub'])(
  'refuses %s', (link) => expect(() => csvUrl(link)).toThrow()
);
