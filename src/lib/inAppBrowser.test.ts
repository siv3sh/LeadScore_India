import { expect, it } from 'vitest';
import { isInAppBrowser } from './inAppBrowser';

it('spots the browsers inside other apps, and not real ones', () => {
  const android = 'Mozilla/5.0 (Linux; Android 14; SM-A146B) AppleWebKit/537.36 (KHTML, like Gecko)';
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
  expect(isInAppBrowser(`${iphone} Mobile/15E148 Instagram 330.0.0.0`)).toBe(true);
  expect(isInAppBrowser(`${iphone} Mobile/15E148 [FBAN/FBIOS;FBAV/460.0]`)).toBe(true);
  expect(isInAppBrowser('Mozilla/5.0 (Linux; Android 14; SM-A146B; wv) AppleWebKit/537.36 Version/4.0 Chrome/125 Mobile Safari/537.36')).toBe(true);
  expect(isInAppBrowser(`${android} Chrome/125.0.0.0 Mobile Safari/537.36`)).toBe(false);
  expect(isInAppBrowser(`${iphone} Version/17.5 Mobile/15E148 Safari/604.1`)).toBe(false);
});
