/**
 * Links tapped inside Instagram or Facebook open in the app's own browser, where
 * Google refuses to sign anyone in ("disallowed_useragent").
 */
export function isInAppBrowser(userAgent: string): boolean {
  return /Instagram|FBAN|FBAV|FB_IAB|LinkedInApp|Snapchat|\bLine\/|; wv\)/i.test(userAgent);
}
